/**
 * The store of the Site Directory (design: docs/superpowers/specs/2026-11-21-site-directory-design.md). SQLite, in the same file as the users, the
 * monitors and the marks. Every Site Counts request records its sites here (lib/site-counts.ts), and the refresh tick (lib/site-directory-cron.ts)
 * recounts the ones the table has outgrown. The parts a page can import are in lib/site-directory-input.ts.
 *
 * Rules that hold everywhere below: a number that was not counted is never stored as a zero and never replaces a stored number; a count with an
 * imported window writes no numbers (so "rows" always means all time); a site is "out of date" when it has no fingerprint of its own or the one it has
 * is not the table's present one (lib/search-dictionary.ts: readLiveState).
 */
import { dbGet, dbQuery, dbRun, dbTransaction } from '@/lib/sqlite'
import { OUT_OF_TIME, type SiteCount, type SiteSort } from '@/lib/site-counts-input'
import type { MarkFilter, SiteMarkStatus } from '@/lib/site-marks-input'
import {
  SITE_CATEGORIES, SITE_CATEGORY_IDS, emptyCategoryCounts, filterCategories, isSiteCategory,
  type CategoryCounts, type RowsCounts, type SiteCategory,
} from '@/lib/site-categories-input'
import { directoryQueryFromParams, type BreakdownCounts, type DirectoryListing, type DirectoryQuery, type DirectorySite, type SitePaths } from '@/lib/site-directory-input'
import { refreshState } from '@/lib/site-directory-state'
import { SITE_TAG_GROUPS, emptyTagCounts, emptyTagGroupCounts, groupOfFilter, isGroupFilter, isSiteTag, tagsOfGroup, type TagCounts, type TagGroupCounts } from '@/lib/site-tags-input'
import { tagsForHosts } from '@/lib/site-tags'

const SEED_FLAG = 'site_directory_seeded'

/**
 * Adds the sites that carry a mark, once: no search history exists, and a marked site has certainly been looked at. They have no numbers; the first
 * refresh counts them. The flag keeps a site the person removed from coming back at the next start.
 */
export function seedFromMarks(): number {
  if (dbGet(`SELECT 1 AS done FROM app_settings WHERE key_name = ?`, [SEED_FLAG])) return 0
  return dbTransaction(() => {
    const added = dbRun(`INSERT OR IGNORE INTO site_directory (host, first_added_at) SELECT host, updated_at FROM site_marks`).changes
    dbRun(`INSERT OR REPLACE INTO app_settings (key_name, value) VALUES (?, '1')`, [SEED_FLAG])
    return added
  })
}

/** One site's answer into its row: see the rules above. `fingerprint` null = the table could not be read: stored, but the site stays out of date. */
function storeCount(host: string, result: SiteCount, fingerprint: string | null): void {
  if (result.error === OUT_OF_TIME) return // the request never reached it: the next refresh counts it
  if (result.error !== undefined) {
    // too broad: keep the numbers, remember why, and do not try again until the table changes
    dbRun(`UPDATE site_directory SET count_error = ?, counted_fp = ? WHERE host = ?`, [result.error, fingerprint, host])
    return
  }
  if (result.count === null) return
  const hostOnly = result.subdomain_count === null
  if (hostOnly) {
    const stored = dbGet(`SELECT subdomain_count FROM site_directory WHERE host = ?`, [host]) as { subdomain_count: number | null } | undefined
    if (stored && stored.subdomain_count !== null) return // never replace a complete count with a host-only one
  }
  dbRun(
    `UPDATE site_directory SET row_count = ?, host_count = ?, subdomain_count = ?, subdomains = ?, top_subdomains = ?, counted_at = datetime('now'),
       counted_fp = ?, count_error = NULL WHERE host = ?`,
    [
      result.count, result.host_count, result.subdomain_count, result.subdomains, JSON.stringify(result.top_subdomains),
      hostOnly ? null : fingerprint, // a host-only count is out of date at once: the refresh gets the subdomains when the index is back
      host,
    ],
  )
}

export interface RecordInput {
  /** The answer of a count, keyed by what was pasted. */
  results: Record<string, SiteCount>
  /** The count had an imported window: it adds sites but writes no numbers. */
  windowed: boolean
  /** The fingerprint of the live table read BEFORE the counting; null when it could not be read. */
  fingerprint: string | null
}

/** Records the sites of one Site Counts request: each distinct host once, however many spellings were pasted. */
export function recordSites({ results, windowed, fingerprint }: RecordInput): void {
  const byHost = new Map<string, SiteCount>()
  for (const result of Object.values(results)) if (result.host !== '' && !byHost.has(result.host)) byHost.set(result.host, result)
  if (byHost.size === 0) return
  dbTransaction(() => {
    for (const [host, result] of byHost) {
      dbRun(
        `INSERT INTO site_directory (host, times_counted, last_counted_at) VALUES (?, 1, datetime('now'))
         ON CONFLICT(host) DO UPDATE SET times_counted = times_counted + 1, last_counted_at = datetime('now')`,
        [host],
      )
      if (!windowed) storeCount(host, result, fingerprint)
    }
  })
}

/** The refresh's write: the answers of a recount, keyed by the host that was counted. Adds no site and no request. */
export function storeCounts(results: Record<string, SiteCount>, fingerprint: string): void {
  dbTransaction(() => {
    for (const [host, result] of Object.entries(results)) storeCount(host, result, fingerprint)
  })
}

export function removeSite(host: string): boolean {
  return dbRun(`DELETE FROM site_directory WHERE host = ?`, [host]).changes > 0
}

/** The most hosts one request may name: a page can hold more than the 200 it loads at a time, and this is as many as the marks' read takes. */
export const MAX_HOSTS_PER_REQUEST = 2000

/** Takes these sites out of the directory; returns how many were there. Their marks and categories stay (see the design: sorting a site is work worth keeping). */
export function removeSites(hosts: string[]): number {
  const unique = Array.from(new Set(hosts))
  if (unique.length === 0) return 0
  return dbRun(`DELETE FROM site_directory WHERE host IN (${unique.map(() => '?').join(',')})`, unique).changes
}

export function siteExists(host: string): boolean {
  return dbGet(`SELECT 1 AS there FROM site_directory WHERE host = ?`, [host]) !== undefined
}

export function directoryTotal(): number {
  return (dbGet(`SELECT count(*) AS n FROM site_directory`) as { n: number }).n
}

// ── Out of date ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

const COUNT_OUT_OF_DATE = `(counted_fp IS NULL OR counted_fp <> ?)`
const SPLIT_OUT_OF_DATE = `(bd_at IS NOT NULL AND (bd_fp IS NULL OR bd_fp <> ?))`
/** The biggest sites first (the ones looked at most), the ones never counted last. */
const BIGGEST_FIRST = `(row_count IS NULL), row_count DESC, host`

export function outOfDateHosts(fingerprint: string, limit: number): string[] {
  const rows = dbQuery(`SELECT host FROM site_directory WHERE ${COUNT_OUT_OF_DATE} ORDER BY ${BIGGEST_FIRST} LIMIT ?`, [fingerprint, limit]) as Array<{ host: string }>
  return rows.map(r => r.host)
}

/** Sites with a stored split that was made against another state of the table. A site with no split is never listed: the split stays on demand. */
export function breakdownTargets(fingerprint: string, limit: number): string[] {
  const rows = dbQuery(`SELECT host FROM site_directory WHERE ${SPLIT_OUT_OF_DATE} ORDER BY ${BIGGEST_FIRST} LIMIT ?`, [fingerprint, limit]) as Array<{ host: string }>
  return rows.map(r => r.host)
}

/** Sites whose count or split is out of date. */
export function staleCount(fingerprint: string): number {
  return (dbGet(`SELECT count(*) AS n FROM site_directory WHERE ${COUNT_OUT_OF_DATE} OR ${SPLIT_OUT_OF_DATE}`, [fingerprint, fingerprint]) as { n: number }).n
}

// ── The split ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Stores the paths of a site, replacing the ones it had. */
export function storePaths(host: string, paths: Omit<SitePaths, 'at'>): boolean {
  return dbRun(
    `UPDATE site_directory SET paths = ?, paths_with = ?, paths_none = ?, paths_junk = ?, paths_at = datetime('now') WHERE host = ?`,
    [JSON.stringify(paths.items), paths.with_path, paths.no_path, paths.left_out, host],
  ).changes > 0
}

/** Stores the count of a site's rows that sit on a value page (lib/site-directory-value-pages.ts), replacing the one it had. */
export function storeValuePages(host: string, count: number): boolean {
  return dbRun(`UPDATE site_directory SET value_pages = ?, value_pages_at = datetime('now') WHERE host = ?`, [count, host]).changes > 0
}

export function storeBreakdown(host: string, counts: BreakdownCounts, fingerprint: string | null): boolean {
  return dbRun(
    `UPDATE site_directory SET bd_email = ?, bd_phone = ?, bd_username = ?, bd_other = ?, bd_at = datetime('now'), bd_fp = ? WHERE host = ?`,
    [counts.email, counts.phone, counts.username, counts.other, fingerprint, host],
  ).changes > 0
}

/** A split that could not be refreshed keeps its numbers and is not tried again until the table changes. */
export function touchBreakdown(host: string, fingerprint: string): void {
  dbRun(`UPDATE site_directory SET bd_fp = ? WHERE host = ? AND bd_at IS NOT NULL`, [fingerprint, host])
}

// ── Reading ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Row {
  host: string
  first_added_at: string
  last_counted_at: string | null
  times_counted: number
  row_count: number | null
  host_count: number | null
  subdomain_count: number | null
  subdomains: number | null
  top_subdomains: string | null
  counted_at: string | null
  count_error: string | null
  bd_email: number | null
  bd_phone: number | null
  bd_username: number | null
  bd_other: number | null
  bd_at: string | null
  paths: string | null
  paths_with: number | null
  paths_none: number | null
  paths_junk: number | null
  paths_at: string | null
  value_pages: number | null
  value_pages_at: string | null
  mark_status: string | null
  mark_note: string | null
  mark_by: string | null
  mark_at: string | null
  category: string | null
}

export const COLUMNS = `d.host, d.first_added_at, d.last_counted_at, d.times_counted, d.row_count, d.host_count, d.subdomain_count, d.subdomains, d.top_subdomains,
  d.counted_at, d.count_error, d.bd_email, d.bd_phone, d.bd_username, d.bd_other, d.bd_at,
  d.paths, d.paths_with, d.paths_none, d.paths_junk, d.paths_at, d.value_pages, d.value_pages_at,
  m.status AS mark_status, m.note AS mark_note, m.updated_by AS mark_by, m.updated_at AS mark_at, c.category AS category`
export const FROM = `FROM site_directory d LEFT JOIN site_marks m ON m.host = d.host LEFT JOIN site_categories c ON c.host = d.host`

function parsePathItems(json: string | null): Array<{ path: string; count: number }> {
  if (!json) return []
  try {
    const value: unknown = JSON.parse(json)
    if (!Array.isArray(value)) return []
    return value.filter((v): v is { path: string; count: number } => typeof v?.path === 'string' && typeof v?.count === 'number')
  } catch {
    return []
  }
}

function parseTop(json: string | null): Array<{ domain: string; count: number }> {
  if (!json) return []
  try {
    const value: unknown = JSON.parse(json)
    if (!Array.isArray(value)) return []
    return value.filter((v): v is { domain: string; count: number } => typeof v?.domain === 'string' && typeof v?.count === 'number')
  } catch {
    return []
  }
}

export function toSite(r: Row): DirectorySite {
  return {
    host: r.host,
    first_added_at: r.first_added_at,
    last_counted_at: r.last_counted_at,
    times_counted: r.times_counted,
    count: r.row_count,
    host_count: r.host_count,
    subdomain_count: r.subdomain_count,
    subdomains: r.subdomains,
    top_subdomains: parseTop(r.top_subdomains),
    counted_at: r.counted_at,
    count_error: r.count_error,
    breakdown: r.bd_at === null
      ? null
      : { email: r.bd_email ?? 0, phone: r.bd_phone ?? 0, username: r.bd_username ?? 0, other: r.bd_other ?? 0, at: r.bd_at },
    paths: r.paths_at === null
      ? null
      : { items: parsePathItems(r.paths), with_path: r.paths_with ?? 0, no_path: r.paths_none ?? 0, left_out: r.paths_junk ?? 0, at: r.paths_at },
    value_pages: r.value_pages_at === null ? null : { count: r.value_pages ?? 0, at: r.value_pages_at },
    mark: r.mark_status !== null || r.mark_note !== null
      ? { status: r.mark_status as SiteMarkStatus | null, note: r.mark_note, updated_by: r.mark_by, updated_at: r.mark_at }
      : null,
    category: isSiteCategory(r.category) ? r.category : null,
    tags: [],
  }
}

/** Gives each site of a page its tags, read for the whole page in one query (a join would repeat every site once for each tag it has). */
function withTags(sites: DirectorySite[]): DirectorySite[] {
  const tags = tagsForHosts(sites.map(s => s.host))
  for (const site of sites) site.tags = tags.get(site.host) ?? []
  return sites
}

export function getSite(host: string): DirectorySite | null {
  const [row] = dbQuery(`SELECT ${COLUMNS} ${FROM} WHERE d.host = ?`, [host]) as Row[]
  return row ? withTags([toSite(row)])[0] : null
}

// ── The list ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const NUMBER_COLUMN = {
  count: 'd.row_count',
  host_count: 'd.host_count',
  subdomain_count: 'd.subdomain_count',
  subdomains: 'd.subdomains',
} as const

/** The Mark column's order (markRank in lib/site-marks-input.ts): To look at, then No mark, then Done, then Skip. */
const MARK_RANK_SQL = `CASE m.status WHEN 'todo' THEN 3 WHEN 'done' THEN 1 WHEN 'skip' THEN 0 ELSE 2 END`

/** The page's default order among equals (orderSiteRows: sites with rows first, the most rows first), and the host so that a page boundary never moves. */
const TIE_BREAK = `CASE WHEN d.row_count > 0 THEN 0 ELSE 1 END, COALESCE(d.row_count, 0) DESC, d.host`

/**
 * The ORDER BY of a list. No sort is the page's explicit sort by rows, biggest first: the sites with rows, then the sites with none, then the sites with no
 * number at all. A number column puts a site with no number last whichever way, never as a zero; __tests__/site-directory-order.test.ts holds this to
 * orderSiteRows.
 */
function orderBy(sort: SiteSort | null): string {
  if (sort === null) return `(d.row_count IS NULL), d.row_count DESC, d.host`
  const direction = sort.direction === 'desc' ? 'DESC' : 'ASC'
  if (sort.key === 'mark') return `${MARK_RANK_SQL} ${direction}, ${TIE_BREAK}`
  const column = NUMBER_COLUMN[sort.key]
  return `(${column} IS NULL), ${column} ${direction}, ${TIE_BREAK}`
}

const escapeLike = (text: string) => text.replace(/[\\%_]/g, char => `\\${char}`)

type Facet = 'search' | 'rows' | 'mark' | 'category' | 'tags'

interface Condition {
  facet: Facet
  sql: string
  params: unknown[]
}

const ALL_CATEGORY_IDS_SQL = SITE_CATEGORY_IDS.map(() => '?').join(',')

/** What a query narrows the list by, one condition per filter that is not "all", tagged with the filter it belongs to. */
export function conditionsOf(query: Pick<DirectoryQuery, 'host' | 'q' | 'rows' | 'mark' | 'category' | 'tags'>): Condition[] {
  const conditions: Condition[] = []
  if (query.host !== null) conditions.push({ facet: 'search', sql: 'd.host = ?', params: [query.host] })
  if (query.q !== '') conditions.push({ facet: 'search', sql: `d.host LIKE ? ESCAPE '\\'`, params: [`%${escapeLike(query.q.toLowerCase())}%`] })
  if (query.rows === 'with') conditions.push({ facet: 'rows', sql: 'd.row_count > 0', params: [] })
  else if (query.rows === 'none') conditions.push({ facet: 'rows', sql: 'd.row_count = 0', params: [] })
  if (query.mark === 'none') conditions.push({ facet: 'mark', sql: 'm.status IS NULL', params: [] })
  else if (query.mark !== 'all') conditions.push({ facet: 'mark', sql: 'm.status = ?', params: [query.mark] })
  if (query.category === 'none') {
    // a stored value that is no longer in the list reads as no category
    conditions.push({ facet: 'category', sql: `(c.category IS NULL OR c.category NOT IN (${ALL_CATEGORY_IDS_SQL}))`, params: [...SITE_CATEGORY_IDS] })
  } else {
    const wanted = filterCategories(query.category)
    if (wanted) conditions.push({ facet: 'category', sql: `c.category IN (${wanted.map(() => '?').join(',')})`, params: wanted })
  }
  // every choice must hold: one EXISTS each, so a site with two of three chosen tags is not in the list. A group holds when the site has at least one tag of it.
  for (const item of query.tags) {
    if (isGroupFilter(item)) {
      const ids = tagsOfGroup(groupOfFilter(item))
      conditions.push({ facet: 'tags', sql: `EXISTS (SELECT 1 FROM site_tags t WHERE t.host = d.host AND t.tag IN (${ids.map(() => '?').join(',')}))`, params: ids })
    } else {
      conditions.push({ facet: 'tags', sql: `EXISTS (SELECT 1 FROM site_tags t WHERE t.host = d.host AND t.tag = ?)`, params: [item] })
    }
  }
  return conditions
}

/** The WHERE of the conditions, leaving out the filter named in `without` (what a chip of that filter counts against). */
export function whereOf(conditions: Condition[], without?: Facet): { sql: string; params: unknown[] } {
  const kept = conditions.filter(c => c.facet !== without)
  return { sql: kept.length > 0 ? `WHERE ${kept.map(c => c.sql).join(' AND ')}` : '', params: kept.flatMap(c => c.params) }
}

const countsBy = (rows: Array<{ s: string; n: number }>): Map<string, number> => new Map(rows.map(r => [r.s, r.n]))

/** The number each category chip shows, from the rows grouped by stored category ('none' for no category or one no longer in the list). */
function categoryCountsOf(rows: Array<{ s: string; n: number }>): CategoryCounts {
  const counts = emptyCategoryCounts()
  for (const { s, n } of rows) {
    counts.all += n
    if (isSiteCategory(s)) {
      counts[s] += n
      counts[SITE_CATEGORIES.find(c => c.id === s)!.group === 'crypto' ? 'group:crypto' : 'group:not_crypto'] += n
    } else {
      counts.none += n
    }
  }
  return counts
}

/**
 * One page of the directory: sorted, searched and narrowed by rows, mark and category in SQLite, `limit` sites from `offset`. The first page also carries
 * the total of what matches and the number each chip shows: a chip counts the sites that match every OTHER filter, so choosing it gives the number it
 * showed. LIMIT/OFFSET, not a keyset cursor: the whole directory sorts in milliseconds (171 ms at offset 99,800 of 100,000 sites), and the page ignores a
 * host it already shows, so a site added between two pages cannot appear twice.
 */
export function listSites(query: DirectoryQuery): DirectoryListing {
  seedFromMarks()
  const conditions = conditionsOf(query)
  const where = whereOf(conditions)

  const rows = dbQuery(
    `SELECT ${COLUMNS} ${FROM} ${where.sql} ORDER BY ${orderBy(query.sort)} LIMIT ? OFFSET ?`,
    [...where.params, query.limit + 1, query.offset],
  ) as Row[]
  const sites = withTags(rows.slice(0, query.limit).map(toSite))

  let total: number | null = null
  let marks: Record<MarkFilter, number> | null = null
  let categories: CategoryCounts | null = null
  let rowsCounts: RowsCounts | null = null
  let tagCounts: TagCounts | null = null
  let tagGroupCounts: TagGroupCounts | null = null
  if (query.offset === 0) {
    const forMarks = whereOf(conditions, 'mark')
    const markRows = dbQuery(`SELECT COALESCE(m.status, 'none') AS s, count(*) AS n ${FROM} ${forMarks.sql} GROUP BY s`, forMarks.params) as Array<{ s: string; n: number }>
    marks = { all: 0, done: 0, skip: 0, todo: 0, none: 0 }
    for (const chip of markRows) {
      if (chip.s in marks) marks[chip.s as MarkFilter] = chip.n
      marks.all += chip.n
    }

    const forCategories = whereOf(conditions, 'category')
    categories = categoryCountsOf(dbQuery(`SELECT COALESCE(c.category, 'none') AS s, count(*) AS n ${FROM} ${forCategories.sql} GROUP BY s`, forCategories.params) as Array<{ s: string; n: number }>)

    const forRows = whereOf(conditions, 'rows')
    const byRows = countsBy(dbQuery(
      `SELECT CASE WHEN d.row_count > 0 THEN 'with' WHEN d.row_count = 0 THEN 'none' ELSE 'unknown' END AS s, count(*) AS n ${FROM} ${forRows.sql} GROUP BY s`,
      forRows.params,
    ) as Array<{ s: string; n: number }>)
    rowsCounts = { with: byRows.get('with') ?? 0, none: byRows.get('none') ?? 0, all: 0 }
    rowsCounts.all = rowsCounts.with + rowsCounts.none + (byRows.get('unknown') ?? 0)

    // A tag's number is how many sites of the list have it: the list already holds the tags chosen, so choosing one more gives exactly the number it showed
    // (and a chosen tag shows the list's own total).
    tagCounts = emptyTagCounts()
    const byTag = dbQuery(
      `SELECT t.tag AS s, count(*) AS n FROM site_tags t WHERE t.host IN (SELECT d.host ${FROM} ${where.sql}) GROUP BY t.tag`,
      where.params,
    ) as Array<{ s: string; n: number }>
    for (const { s, n } of byTag) if (isSiteTag(s)) tagCounts[s] = n
    // a group heading's number is how many sites of the list have at least one tag of it: a site with two tags of a group counts once. A tag can be a
    // member of more than one group (a derived group like "Holds value" shares tags with "Wealthy-holder use"), so membership is asked of every group,
    // not read off the tag's own single stored `group`.
    tagGroupCounts = emptyTagGroupCounts()
    const hostsOfGroup = new Map(SITE_TAG_GROUPS.map(g => [g.id, new Set<string>()]))
    const pairs = dbQuery(`SELECT t.host AS h, t.tag AS s FROM site_tags t WHERE t.host IN (SELECT d.host ${FROM} ${where.sql})`, where.params) as Array<{ h: string; s: string }>
    for (const { h, s } of pairs) {
      if (!isSiteTag(s)) continue
      for (const group of SITE_TAG_GROUPS) if (tagsOfGroup(group.id).includes(s)) hostsOfGroup.get(group.id)!.add(h)
    }
    for (const [group, hosts] of hostsOfGroup) tagGroupCounts[group] = hosts.size

    total = (dbGet(`SELECT count(*) AS n ${FROM} ${where.sql}`, where.params) as { n: number }).n
  }
  return {
    sites, next_offset: rows.length > query.limit ? query.offset + query.limit : null, total, marks, categories, rows_counts: rowsCounts, tag_counts: tagCounts, tag_group_counts: tagGroupCounts,
    refreshed_at: refreshState.lastRefreshedAt,
  }
}

/**
 * Sets (or, with null, clears) the category of every site a query matches, in one transaction, and returns how many sites that was. The sites are the
 * ones the query's filters match, so the page's "set a category for these" is exactly the list it shows.
 */
export function setCategoryForQuery(query: DirectoryQuery, category: SiteCategory | null, by: string | null, expect: number): { changed: number } | { mismatch: number } {
  const where = whereOf(conditionsOf(query))
  return dbTransaction(() => {
    const matched = (dbGet(`SELECT count(*) AS n ${FROM} ${where.sql}`, where.params) as { n: number }).n
    if (matched !== expect) return { mismatch: matched }
    if (matched === 0) return { changed: 0 }
    if (category === null) {
      dbRun(`DELETE FROM site_categories WHERE host IN (SELECT d.host ${FROM} ${where.sql})`, where.params)
    } else {
      // a WHERE is always there (even if it says nothing): SQLite reads "INSERT ... SELECT ... ON CONFLICT" without one as ambiguous
      dbRun(
        `INSERT INTO site_categories (host, category, source, updated_by, updated_at)
         SELECT d.host, ?, 'manual', ?, datetime('now') ${FROM} ${where.sql || 'WHERE 1'}
         ON CONFLICT(host) DO UPDATE SET category = excluded.category, source = 'manual', updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        [category, by, ...where.params],
      )
    }
    return { changed: matched }
  })
}

/** Puts these sites, the ones that are in the directory, in a category (null takes it off); returns how many sites that was. */
export function setCategoryForHosts(hosts: string[], category: SiteCategory | null, by: string | null): number {
  const unique = Array.from(new Set(hosts))
  if (unique.length === 0) return 0
  const inList = unique.map(() => '?').join(',')
  return dbTransaction(() => {
    const present = (dbGet(`SELECT count(*) AS n FROM site_directory WHERE host IN (${inList})`, unique) as { n: number }).n
    if (category === null) {
      dbRun(`DELETE FROM site_categories WHERE host IN (SELECT host FROM site_directory WHERE host IN (${inList}))`, unique)
    } else {
      dbRun(
        `INSERT INTO site_categories (host, category, source, updated_by, updated_at)
         SELECT host, ?, 'manual', ?, datetime('now') FROM site_directory WHERE host IN (${inList})
         ON CONFLICT(host) DO UPDATE SET category = excluded.category, source = 'manual', updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        [category, by, ...unique],
      )
    }
    return present
  })
}

/** Takes every site a query matches out of the directory, in one transaction; like setCategoryForQuery it changes nothing unless `expect` sites match. */
export function removeSitesForQuery(query: DirectoryQuery, expect: number): { removed: number } | { mismatch: number } {
  const where = whereOf(conditionsOf(query))
  return dbTransaction(() => {
    const matched = (dbGet(`SELECT count(*) AS n ${FROM} ${where.sql}`, where.params) as { n: number }).n
    if (matched !== expect) return { mismatch: matched }
    if (matched === 0) return { removed: 0 }
    dbRun(`DELETE FROM site_directory WHERE host IN (SELECT d.host ${FROM} ${where.sql})`, where.params)
    return { removed: matched }
  })
}

// ── The answers of the routes ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface DirectoryReply {
  status: number
  json: Record<string, unknown>
}

/** GET /api/lookup/directory: one page of the list. */
export function answerDirectoryList(sp: URLSearchParams): DirectoryReply {
  try {
    return { status: 200, json: { success: true, ...listSites(directoryQueryFromParams(sp)) } }
  } catch (error) {
    console.error('site directory list error:', error)
    return { status: 500, json: { success: false, error: 'Reading the directory failed' } }
  }
}

export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * POST /api/lookup/categories puts several sites in a category (null takes it off): `{ category, hosts }` the sites named, or `{ category, query, expect }`
 * every site the list holds when it is narrowed that way. `expect` is the number of sites the person was shown and agreed to: a list that changed since answers
 * 409 and changes nothing. A query must narrow the list (a search, a mark, a category or the rows filter), so one stray request cannot sort the whole directory.
 */
export function answerCategoryBulk(rawBody: unknown, by: string | null): DirectoryReply {
  const refused = (error: string, status = 400): DirectoryReply => ({ status, json: { success: false, error } })
  if (!isObject(rawBody)) return refused('Body must be a JSON object')
  const category = rawBody.category
  if (category !== null && !isSiteCategory(category)) return refused('"category" must be one of the categories, or null to take it off')
  try {
    if (rawBody.hosts !== undefined) {
      const checked = hostsOf(rawBody.hosts)
      if (!checked.ok) return refused(checked.error)
      return { status: 200, json: { success: true, changed: setCategoryForHosts(checked.hosts, category, by), category } }
    }
    const expect = rawBody.expect
    if (typeof expect !== 'number' || !Number.isInteger(expect) || expect < 0) return refused('"expect" must be the number of sites the person was shown')
    const query = queryOf(rawBody.query)
    if (isWholeDirectory(query)) return refused('Narrow the list by a search, a mark, a category, a tag or the rows filter first')
    const outcome = setCategoryForQuery(query, category, by, expect)
    if ('mismatch' in outcome) {
      return refused(`The list changed: ${outcome.mismatch.toLocaleString('en-US')} sites match now, not ${expect.toLocaleString('en-US')}. Nothing was changed.`, 409)
    }
    return { status: 200, json: { success: true, changed: outcome.changed, category } }
  } catch (error) {
    console.error('site category bulk error:', error)
    return { status: 500, json: { success: false, error: 'Saving the categories failed' } }
  }
}

/** The list a request names in `query` ({ q, rows, mark, category, tags }), read the way the list's own parameters are. `tags` is a list of tag ids or the comma-separated text. */
export function queryOf(raw: unknown): DirectoryQuery {
  const asked = isObject(raw) ? raw : {}
  const params = new URLSearchParams()
  for (const key of ['q', 'rows', 'mark', 'category']) {
    const value = asked[key]
    if (typeof value === 'string') params.set(key, value)
  }
  const tags = asked.tags
  if (typeof tags === 'string') params.set('tags', tags)
  else if (Array.isArray(tags) && tags.every((t): t is string => typeof t === 'string')) params.set('tags', tags.join(','))
  return directoryQueryFromParams(params)
}

/** A list that is the whole directory: no search, no mark, no category, no tag and no rows filter. A change to "everything" is never asked for by one request. */
export const isWholeDirectory = (query: DirectoryQuery) =>
  query.q === '' && query.mark === 'all' && query.category === 'all' && query.rows === 'all' && query.tags.length === 0

/** The hosts of a body's `hosts`: at most MAX_HOSTS_PER_REQUEST texts, or an error sentence. */
export function hostsOf(raw: unknown): { ok: true; hosts: string[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: '"hosts" must be a list of sites' }
  if (raw.length > MAX_HOSTS_PER_REQUEST) return { ok: false, error: `Too many sites (${raw.length}). Maximum is ${MAX_HOSTS_PER_REQUEST} per request.` }
  if (!raw.every((host): host is string => typeof host === 'string' && host !== '')) return { ok: false, error: '"hosts" must be a list of text' }
  return { ok: true, hosts: raw }
}

/**
 * DELETE /api/lookup/directory takes sites out of the directory (one comes back, with its history reset, if it is counted again): `{ host }` one site,
 * `{ hosts }` several, or `{ query, expect }` every site the list holds when it is narrowed that way, if exactly `expect` sites match (else 409 and nothing
 * is removed). The whole directory is never one request: the query must narrow the list, by the rows filter or by anything else.
 */
export function answerDirectoryRemove(rawBody: unknown): DirectoryReply {
  const refused = (error: string, status = 400): DirectoryReply => ({ status, json: { success: false, error } })
  if (!isObject(rawBody)) return refused('Body must be a JSON object')
  try {
    if (rawBody.query !== undefined) {
      const expect = rawBody.expect
      if (typeof expect !== 'number' || !Number.isInteger(expect) || expect < 0) return refused('"expect" must be the number of sites the person was shown')
      const query = queryOf(rawBody.query)
      if (isWholeDirectory(query)) return refused('Narrow the list first: a search, a mark, a category, a tag or the rows filter')
      const outcome = removeSitesForQuery(query, expect)
      if ('mismatch' in outcome) {
        return refused(`The list changed: ${outcome.mismatch.toLocaleString('en-US')} sites match now, not ${expect.toLocaleString('en-US')}. Nothing was removed.`, 409)
      }
      return { status: 200, json: { success: true, removed: outcome.removed } }
    }
    if (rawBody.hosts !== undefined) {
      const checked = hostsOf(rawBody.hosts)
      if (!checked.ok) return refused(checked.error)
      return { status: 200, json: { success: true, removed: removeSites(checked.hosts) } }
    }
    const host = typeof rawBody.host === 'string' ? rawBody.host : ''
    if (host === '') return refused('Send the host to remove in "host", a list in "hosts", or a "query" with "expect"')
    return removeSite(host)
      ? { status: 200, json: { success: true, host, removed: 1 } }
      : { status: 404, json: { success: false, error: 'That site is not in the directory' } }
  } catch (error) {
    console.error('site directory remove error:', error)
    return { status: 500, json: { success: false, error: 'Removing the sites failed' } }
  }
}
