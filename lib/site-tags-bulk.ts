/**
 * The change of tags on many sites at once (POST /api/lookup/tags), for the Site Directory's selection bar (design:
 * docs/superpowers/specs/2026-12-14-site-tags-design.md). Either the sites named, or every site the list holds when it is narrowed (a search, a mark, a
 * category, a tag or the rows filter): the list's own filters decide which, in lib/site-directory.ts, so "tag these" is exactly the list the person sees.
 */
import { dbGet, dbRun, dbTransaction } from '@/lib/sqlite'
import { FROM, MAX_HOSTS_PER_REQUEST, conditionsOf, hostsOf, isObject, isWholeDirectory, queryOf, whereOf, type DirectoryReply } from '@/lib/site-directory'
import type { DirectoryQuery } from '@/lib/site-directory-input'
import { tagListOf } from '@/lib/site-tags'
import type { SiteTag } from '@/lib/site-tags-input'

/** Adds `add` and takes off `remove` on these sites, the ones that are in the directory; returns how many sites that was. */
export function changeTagsForHosts(hosts: string[], add: SiteTag[], remove: SiteTag[], by: string | null): number {
  const unique = Array.from(new Set(hosts)).slice(0, MAX_HOSTS_PER_REQUEST)
  if (unique.length === 0) return 0
  const inList = unique.map(() => '?').join(',')
  return dbTransaction(() => {
    const present = (dbGet(`SELECT count(*) AS n FROM site_directory WHERE host IN (${inList})`, unique) as { n: number }).n
    for (const tag of add) {
      dbRun(
        `INSERT INTO site_tags (host, tag, source, updated_by, updated_at)
         SELECT host, ?, 'manual', ?, datetime('now') FROM site_directory WHERE host IN (${inList})
         ON CONFLICT(host, tag) DO NOTHING`,
        [tag, by, ...unique],
      )
    }
    for (const tag of remove) dbRun(`DELETE FROM site_tags WHERE tag = ? AND host IN (SELECT host FROM site_directory WHERE host IN (${inList}))`, [tag, ...unique])
    return present
  })
}

/**
 * Adds and takes off tags on every site a query matches, in one transaction, and returns how many sites that was. Like the category change it changes nothing
 * unless exactly `expect` sites match: the number the person was shown and agreed to.
 */
export function changeTagsForQuery(query: DirectoryQuery, add: SiteTag[], remove: SiteTag[], by: string | null, expect: number): { changed: number } | { mismatch: number } {
  const where = whereOf(conditionsOf(query))
  return dbTransaction(() => {
    const matched = (dbGet(`SELECT count(*) AS n ${FROM} ${where.sql}`, where.params) as { n: number }).n
    if (matched !== expect) return { mismatch: matched }
    if (matched === 0) return { changed: 0 }
    for (const tag of add) {
      // a WHERE is always there (even if it says nothing): SQLite reads "INSERT ... SELECT ... ON CONFLICT" without one as ambiguous
      dbRun(
        `INSERT INTO site_tags (host, tag, source, updated_by, updated_at)
         SELECT d.host, ?, 'manual', ?, datetime('now') ${FROM} ${where.sql || 'WHERE 1'}
         ON CONFLICT(host, tag) DO NOTHING`,
        [tag, by, ...where.params],
      )
    }
    for (const tag of remove) dbRun(`DELETE FROM site_tags WHERE tag = ? AND host IN (SELECT d.host ${FROM} ${where.sql})`, [tag, ...where.params])
    return { changed: matched }
  })
}

/**
 * POST /api/lookup/tags adds and takes off tags on several sites: `{ add?, remove?, hosts }` the sites named, or `{ add?, remove?, query, expect }` every
 * site the list holds when it is narrowed that way. `expect` is the number of sites the person was shown and agreed to: a list that changed since answers 409
 * and changes nothing. A query must narrow the list, so one stray request cannot tag the whole directory.
 */
export function answerTagBulk(rawBody: unknown, by: string | null): DirectoryReply {
  const refused = (error: string, status = 400): DirectoryReply => ({ status, json: { success: false, error } })
  if (!isObject(rawBody)) return refused('Body must be a JSON object')
  const add = tagListOf(rawBody.add, 'add')
  if (!add.ok) return refused(add.error)
  const remove = tagListOf(rawBody.remove, 'remove')
  if (!remove.ok) return refused(remove.error)
  if (add.tags.length === 0 && remove.tags.length === 0) return refused('Say which tags to add or take off')
  if (add.tags.some(tag => remove.tags.includes(tag))) return refused('A tag cannot be added and taken off in one request')
  try {
    if (rawBody.hosts !== undefined) {
      const checked = hostsOf(rawBody.hosts)
      if (!checked.ok) return refused(checked.error)
      return { status: 200, json: { success: true, changed: changeTagsForHosts(checked.hosts, add.tags, remove.tags, by), add: add.tags, remove: remove.tags } }
    }
    const expect = rawBody.expect
    if (typeof expect !== 'number' || !Number.isInteger(expect) || expect < 0) return refused('"expect" must be the number of sites the person was shown')
    const query = queryOf(rawBody.query)
    if (isWholeDirectory(query)) return refused('Narrow the list by a search, a mark, a category, a tag or the rows filter first')
    const outcome = changeTagsForQuery(query, add.tags, remove.tags, by, expect)
    if ('mismatch' in outcome) {
      return refused(`The list changed: ${outcome.mismatch.toLocaleString('en-US')} sites match now, not ${expect.toLocaleString('en-US')}. Nothing was changed.`, 409)
    }
    return { status: 200, json: { success: true, changed: outcome.changed, add: add.tags, remove: remove.tags } }
  } catch (error) {
    console.error('site tag bulk error:', error)
    return { status: 500, json: { success: false, error: 'Saving the tags failed' } }
  }
}
