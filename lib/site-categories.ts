/**
 * The store of the site categories, and the answer of PUT /api/lookup/categories (design: docs/superpowers/specs/2026-12-05-site-categories-design.md).
 * SQLite, in the same file as the marks and the directory: a category is small, set by hand (or by the one-off seed) and the owner's own. The bulk change
 * of a whole list is in lib/site-directory.ts, which owns the list's filters. The parts a page can import are in lib/site-categories-input.ts.
 */
import { dbGet, dbRun, dbTransaction } from '@/lib/sqlite'
import { isMarkableHost } from '@/lib/site-marks-input'
import { isSiteCategory, type SiteCategory } from '@/lib/site-categories-input'

export type CategorySource = 'manual' | 'seed'

/** The category stored for a site, null when it has none (or one that is no longer in the list). */
export function getSiteCategory(host: string): SiteCategory | null {
  const row = dbGet(`SELECT category FROM site_categories WHERE host = ?`, [host]) as { category: string } | undefined
  return row && isSiteCategory(row.category) ? row.category : null
}

/**
 * Sets or clears one site's category. A change that leaves it as it was writes nothing, so the row keeps the name and the time of whoever last really
 * changed it. A person's change is always `manual`.
 */
export function setSiteCategory(host: string, category: SiteCategory | null, by: string | null): SiteCategory | null {
  return dbTransaction(() => {
    if (category === null) {
      dbRun(`DELETE FROM site_categories WHERE host = ?`, [host])
      return null
    }
    const stored = dbGet(`SELECT category, source FROM site_categories WHERE host = ?`, [host]) as { category: string; source: string } | undefined
    if (stored && stored.category === category && stored.source === 'manual') return category
    dbRun(
      `INSERT INTO site_categories (host, category, source, updated_by, updated_at) VALUES (?, ?, 'manual', ?, datetime('now'))
       ON CONFLICT(host) DO UPDATE SET category = excluded.category, source = 'manual', updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      [host, category, by],
    )
    return category
  })
}

export interface SeedResult {
  /** Sites given a category. */
  added: number
  /** Sites that already had one (a person's or an earlier seed's): left as they are. */
  kept: number
  /** Entries whose host is not in the directory, or whose category is not in the list: not stored. */
  skipped: number
}

/** What `seedSiteCategories` would do with `map`, counted without writing anything. */
export function previewSiteCategorySeed(map: Record<string, unknown>): SeedResult {
  const result: SeedResult = { added: 0, kept: 0, skipped: 0 }
  for (const [host, category] of Object.entries(map)) {
    if (!isSiteCategory(category) || dbGet(`SELECT 1 AS there FROM site_directory WHERE host = ?`, [host]) === undefined) result.skipped++
    else if (dbGet(`SELECT 1 AS there FROM site_categories WHERE host = ?`, [host]) !== undefined) result.kept++
    else result.added++
  }
  return result
}

/**
 * Gives the sites of `map` (host -> category) a category if they are in the directory and have none. Never replaces a stored category, so running it
 * again, or after a person sorted some sites by hand, changes nothing that was already decided.
 */
export function seedSiteCategories(map: Record<string, unknown>): SeedResult {
  const result: SeedResult = { added: 0, kept: 0, skipped: 0 }
  dbTransaction(() => {
    for (const [host, category] of Object.entries(map)) {
      if (!isSiteCategory(category) || dbGet(`SELECT 1 AS there FROM site_directory WHERE host = ?`, [host]) === undefined) {
        result.skipped++
        continue
      }
      const inserted = dbRun(`INSERT OR IGNORE INTO site_categories (host, category, source, updated_by) VALUES (?, ?, 'seed', NULL)`, [host, category]).changes
      if (inserted > 0) result.added++
      else result.kept++
    }
  })
  return result
}

export interface CategoriesReply {
  status: number
  json: Record<string, unknown>
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const refused = (error: string): CategoriesReply => ({ status: 400, json: { success: false, error } })

/** PUT /api/lookup/categories: `{ host, category }` sets one site's category, or clears it with `category: null`; `by` is who is asking. */
export function answerCategoryChange(rawBody: unknown, by: string | null): CategoriesReply {
  if (!isObject(rawBody)) return refused('Body must be a JSON object')
  const host = typeof rawBody.host === 'string' ? rawBody.host : ''
  if (!isMarkableHost(host)) return refused('"host" must be a site as the counts name it, for example corp.example (no scheme, path, port or www.)')
  const category = rawBody.category
  if (category !== null && !isSiteCategory(category)) return refused('"category" must be one of the categories, or null to clear it')
  try {
    return { status: 200, json: { success: true, host, category: setSiteCategory(host, category, by) } }
  } catch (error) {
    console.error('site category change error:', error)
    return { status: 500, json: { success: false, error: 'Saving the category failed' } }
  }
}
