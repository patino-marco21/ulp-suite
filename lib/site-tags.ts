/**
 * The store of the site tags, and the answer of PUT /api/lookup/tags (design: docs/superpowers/specs/2026-12-14-site-tags-design.md). SQLite, in the same
 * file as the marks, the categories and the directory: a tag is small, put by hand (or by the one-off seed) and the owner's own. The change of a whole list
 * is in lib/site-tags-bulk.ts, which owns the list's filters. The parts a page can import are in lib/site-tags-input.ts.
 */
import { dbGet, dbQuery, dbRun, dbTransaction } from '@/lib/sqlite'
import { isMarkableHost } from '@/lib/site-marks-input'
import { isSiteTag, orderedTags, type SiteTag } from '@/lib/site-tags-input'

export type TagSource = 'manual' | 'seed'

/** The tags of one site, in the list's order. */
export function getSiteTags(host: string): SiteTag[] {
  const rows = dbQuery(`SELECT tag FROM site_tags WHERE host = ?`, [host]) as Array<{ tag: string }>
  return orderedTags(rows.map(r => r.tag))
}

/** The tags of several sites at once (a page of the list): a site with none has no entry. A stored tag that is no longer in the list is left out. */
export function tagsForHosts(hosts: string[]): Map<string, SiteTag[]> {
  const found = new Map<string, string[]>()
  if (hosts.length === 0) return new Map()
  for (let i = 0; i < hosts.length; i += 500) {
    const part = hosts.slice(i, i + 500)
    const rows = dbQuery(`SELECT host, tag FROM site_tags WHERE host IN (${part.map(() => '?').join(',')})`, part) as Array<{ host: string; tag: string }>
    for (const { host, tag } of rows) found.set(host, [...(found.get(host) ?? []), tag])
  }
  const out = new Map<string, SiteTag[]>()
  for (const [host, tags] of found) {
    const known = orderedTags(tags)
    if (known.length > 0) out.set(host, known)
  }
  return out
}

/**
 * Adds and takes off tags of one site, in one transaction, and returns the tags it has after. A tag that is already there (or already gone) writes nothing,
 * so the row keeps the name and the time of whoever last really changed it. A person's change is always `manual`: a tag the seed put there and a person
 * took off is not put back by anything but another seed run, which says so (see seedSiteTags).
 */
export function changeSiteTags(host: string, add: SiteTag[], remove: SiteTag[], by: string | null): SiteTag[] {
  return dbTransaction(() => {
    for (const tag of add) {
      dbRun(`INSERT INTO site_tags (host, tag, source, updated_by, updated_at) VALUES (?, ?, 'manual', ?, datetime('now')) ON CONFLICT(host, tag) DO NOTHING`, [host, tag, by])
    }
    for (const tag of remove) dbRun(`DELETE FROM site_tags WHERE host = ? AND tag = ?`, [host, tag])
    return getSiteTags(host)
  })
}

export interface TagSeedResult {
  /** Tags put on sites. */
  added: number
  /** Tags the site already had: left as they are. */
  kept: number
  /** Entries whose site is not in the directory, or whose tag is not in the list: not stored. */
  skipped: number
}

const isHostTags = (value: unknown): value is unknown[] => Array.isArray(value)

/** What `seedSiteTags` would do with `map`, counted without writing anything. */
export function previewSiteTagSeed(map: Record<string, unknown>): TagSeedResult {
  const result: TagSeedResult = { added: 0, kept: 0, skipped: 0 }
  for (const [host, tags] of Object.entries(map)) {
    const there = dbGet(`SELECT 1 AS there FROM site_directory WHERE host = ?`, [host]) !== undefined
    for (const tag of isHostTags(tags) ? tags : []) {
      if (!there || !isSiteTag(tag)) result.skipped++
      else if (dbGet(`SELECT 1 AS there FROM site_tags WHERE host = ? AND tag = ?`, [host, tag]) !== undefined) result.kept++
      else result.added++
    }
  }
  return result
}

/**
 * Puts the tags of `map` (host -> tag ids) on the sites that are in the directory. It never touches a tag that is there, so running it again changes
 * nothing that exists; it does put back a tag a person took off, which is why it is a one-off with a preview, not something the app runs.
 */
export function seedSiteTags(map: Record<string, unknown>): TagSeedResult {
  const result: TagSeedResult = { added: 0, kept: 0, skipped: 0 }
  dbTransaction(() => {
    for (const [host, tags] of Object.entries(map)) {
      const there = dbGet(`SELECT 1 AS there FROM site_directory WHERE host = ?`, [host]) !== undefined
      for (const tag of isHostTags(tags) ? tags : []) {
        if (!there || !isSiteTag(tag)) {
          result.skipped++
          continue
        }
        const inserted = dbRun(`INSERT OR IGNORE INTO site_tags (host, tag, source, updated_by) VALUES (?, ?, 'seed', NULL)`, [host, tag]).changes
        if (inserted > 0) result.added++
        else result.kept++
      }
    }
  })
  return result
}

export interface TagsReply {
  status: number
  json: Record<string, unknown>
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const refused = (error: string): TagsReply => ({ status: 400, json: { success: false, error } })

/** The tags of a body's `add` or `remove`: a list of tag ids (missing means none), or an error sentence. */
export function tagListOf(raw: unknown, name: string): { ok: true; tags: SiteTag[] } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, tags: [] }
  if (!Array.isArray(raw) || !raw.every(isSiteTag)) return { ok: false, error: `"${name}" must be a list of tags` }
  return { ok: true, tags: orderedTags(raw) }
}

/** PUT /api/lookup/tags: `{ host, add?, remove? }` adds and takes off tags of one site; `by` is who is asking. The answer carries the tags the site has after. */
export function answerTagChange(rawBody: unknown, by: string | null): TagsReply {
  if (!isObject(rawBody)) return refused('Body must be a JSON object')
  const host = typeof rawBody.host === 'string' ? rawBody.host : ''
  if (!isMarkableHost(host)) return refused('"host" must be a site as the counts name it, for example corp.example (no scheme, path, port or www.)')
  const add = tagListOf(rawBody.add, 'add')
  if (!add.ok) return refused(add.error)
  const remove = tagListOf(rawBody.remove, 'remove')
  if (!remove.ok) return refused(remove.error)
  if (add.tags.length === 0 && remove.tags.length === 0) return refused('Say which tags to add or take off')
  if (add.tags.some(tag => remove.tags.includes(tag))) return refused('A tag cannot be added and taken off in one request')
  try {
    const exists = dbGet(`SELECT 1 AS there FROM site_directory WHERE host = ?`, [host]) !== undefined
    if (!exists) return { status: 404, json: { success: false, error: 'That site is not in the directory' } }
    return { status: 200, json: { success: true, host, tags: changeSiteTags(host, add.tags, remove.tags, by) } }
  } catch (error) {
    console.error('site tag change error:', error)
    return { status: 500, json: { success: false, error: 'Saving the tags failed' } }
  }
}
