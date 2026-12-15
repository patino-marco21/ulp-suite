/**
 * The Site Directory in the parts the page (a client component), its routes and its store share (design:
 * docs/superpowers/specs/2026-11-21-site-directory-design.md). The SQLite side is lib/site-directory.ts, which a page cannot import.
 *
 * The directory keeps every site that was counted, under the host the counts name (the key the marks use), with the numbers of its last all-time
 * count and, once asked for, how its logins split into e-mail, phone, user name and other.
 */
import type { SiteCount, SiteSort, SiteSortKey } from '@/lib/site-counts-input'
import { MARK_FILTERS, type MarkFilter, type SiteMark } from '@/lib/site-marks-input'
import { isCategoryFilter, isRowsFilter, type CategoryCounts, type CategoryFilter, type RowsCounts, type RowsFilter, type SiteCategory } from '@/lib/site-categories-input'
import { tagsFromParam, tagsToParam, type SiteTag, type TagCounts, type TagFilterItem, type TagGroupCounts } from '@/lib/site-tags-input'

/** Sites in one page of the list: the page asks for no more and the server never sends more. */
export const DIRECTORY_PAGE_SIZE = 200

/** How many paths the list of a site shows. */
export const PATHS_SHOWN = 10

/** The paths with the most rows of a site, as worked out when its row was opened. Every number is a count of rows. */
export interface SitePaths {
  /** The paths with the most rows, most first, each `host/path` (the query string and the scheme left off). */
  items: Array<{ path: string; count: number }>
  /** Rows that have a path (the ones the list ranks). */
  with_path: number
  /** Rows whose url is the host alone. */
  no_path: number
  /** Rows left out of the list because their url carries what is not an address. */
  left_out: number
  /** SQLite UTC text, "YYYY-MM-DD HH:MM:SS". */
  at: string
}

/**
 * How many of a site's rows sit on what looks like a logged-in value page (balance, portfolio, holdings, wallet, funds...), worked out alongside the
 * paths. No balance column exists anywhere in the data, so this is a rough signal for the "Holds value" tag group, never a count of real balances; a
 * site with none is not shown as zero, it is left off (see valuePagesHint and the chip in PathsSection).
 */
export interface SiteValuePages {
  count: number
  /** SQLite UTC text, "YYYY-MM-DD HH:MM:SS". */
  at: string
}

/** The chip's title, so the number is never read as a confirmed balance. */
export const VALUE_PAGES_HINT = 'Rows whose address looks like a logged-in balance, portfolio, holdings or wallet page (login, sign-up and checkout paths excluded). A rough signal from the address alone, not a confirmed balance.'

export interface BreakdownCounts {
  email: number
  phone: number
  username: number
  other: number
}

export interface Breakdown extends BreakdownCounts {
  /** SQLite UTC text, "YYYY-MM-DD HH:MM:SS". */
  at: string
}

/** One site as the list sends it. The numbers are those of the last all-time count; null where nothing was counted. */
export interface DirectorySite {
  host: string
  first_added_at: string
  last_counted_at: string | null
  times_counted: number
  count: number | null
  host_count: number | null
  subdomain_count: number | null
  subdomains: number | null
  top_subdomains: Array<{ domain: string; count: number }>
  counted_at: string | null
  /** Why the last count of this site gave no number (too broad), for as long as the table has not changed. */
  count_error: string | null
  breakdown: Breakdown | null
  paths: SitePaths | null
  value_pages: SiteValuePages | null
  mark: SiteMark | null
  /** The category the site was sorted into; null when it has none ("not sorted yet"). */
  category: SiteCategory | null
  /** Its tags, in the list's order (lib/site-tags-input.ts); none for a site with no tag. */
  tags: SiteTag[]
}

export interface DirectoryListing {
  sites: DirectorySite[]
  /** The offset of the next page, null at the end. */
  next_offset: number | null
  /** The sites matching every filter; null after the first page, which carries it. */
  total: number | null
  /**
   * The number each chip shows; null after the first page. A chip's number is what the list would hold if that chip were chosen, with every OTHER filter
   * (search, rows, mark, category) left as it is: so choosing a chip never lands on a different number than the chip promised.
   */
  marks: Record<MarkFilter, number> | null
  categories: CategoryCounts | null
  rows_counts: RowsCounts | null
  /** How many sites of the list have each tag; null after the first page. A tag chosen as well narrows the list to the sites that have all of them. */
  tag_counts: TagCounts | null
  /** How many sites of the list have at least one tag of each group (what a group heading of the Tags menu shows); null after the first page. */
  tag_group_counts: TagGroupCounts | null
  /** When the refresh last finished in this process (ISO), null if it has not. The page offers a reload when it moves. */
  refreshed_at: string | null
}

export interface DirectoryStatus {
  total: number
  out_of_date: number
  state: 'current' | 'waiting' | 'refreshing'
  refreshed_at: string | null
}

export interface DirectoryQuery {
  sort: SiteSort | null
  q: string
  mark: MarkFilter
  /** The sites with rows, with none, or all. A request that does not say gets all, as before; the page asks for the sites with rows. */
  rows: RowsFilter
  category: CategoryFilter
  /** What the sites must ALL satisfy: each a tag they have, or a group of which they have at least one tag (none: no tag filter). */
  tags: readonly TagFilterItem[]
  /** One exact host (the page re-reads a single row with it). */
  host: string | null
  offset: number
  limit: number
}

const SORT_KEYS: readonly SiteSortKey[] = ['count', 'host_count', 'subdomain_count', 'subdomains', 'mark']
const MAX_SEARCH_LENGTH = 253

/** The list query a request asks for. Whatever it does not know falls back to the default, so a stale bookmark still shows a list. */
export function directoryQueryFromParams(sp: URLSearchParams): DirectoryQuery {
  const key = sp.get('sort')
  const sort: SiteSort | null = SORT_KEYS.includes(key as SiteSortKey)
    ? { key: key as SiteSortKey, direction: sp.get('dir') === 'asc' ? 'asc' : 'desc' }
    : null
  const mark = sp.get('mark') ?? 'all'
  const rows = sp.get('rows')
  const category = sp.get('category')
  const asked = Math.floor(Number(sp.get('limit')))
  const host = (sp.get('host') ?? '').trim()
  return {
    sort,
    q: (sp.get('q') ?? '').trim().slice(0, MAX_SEARCH_LENGTH),
    mark: (MARK_FILTERS as readonly string[]).includes(mark) ? (mark as MarkFilter) : 'all',
    rows: isRowsFilter(rows) ? rows : 'all',
    category: isCategoryFilter(category) ? category : 'all',
    tags: tagsFromParam(sp.get('tags')),
    host: host === '' ? null : host,
    offset: Math.max(0, Math.floor(Number(sp.get('offset'))) || 0),
    limit: asked > 0 ? Math.min(asked, DIRECTORY_PAGE_SIZE) : DIRECTORY_PAGE_SIZE,
  }
}

/** The query string of a list request: what directoryQueryFromParams reads. Empty fields are left out. */
export function directoryParams(query: {
  sort: SiteSort | null
  q: string
  mark: MarkFilter
  rows?: RowsFilter
  category?: CategoryFilter
  tags?: readonly TagFilterItem[]
  host?: string
  offset?: number
  limit?: number
}): URLSearchParams {
  const ps = new URLSearchParams()
  if (query.sort) {
    ps.set('sort', query.sort.key)
    ps.set('dir', query.sort.direction)
  }
  if (query.q) ps.set('q', query.q)
  if (query.mark !== 'all') ps.set('mark', query.mark)
  if (query.rows && query.rows !== 'all') ps.set('rows', query.rows)
  if (query.category && query.category !== 'all') ps.set('category', query.category)
  if (query.tags && query.tags.length > 0) ps.set('tags', tagsToParam(query.tags))
  if (query.host) ps.set('host', query.host)
  if (query.offset) ps.set('offset', String(query.offset))
  if (query.limit) ps.set('limit', String(query.limit))
  return ps
}

/** Every way the list can be sorted, as the Sort menu lists them: the value is what the menu holds, `null` is the default order (most rows first). */
export const SORT_CHOICES: ReadonlyArray<{ value: string; label: string; sort: SiteSort | null }> = [
  { value: 'default', label: 'Most rows', sort: null },
  { value: 'count:asc', label: 'Fewest rows', sort: { key: 'count', direction: 'asc' } },
  { value: 'host_count:desc', label: 'Most on the site itself', sort: { key: 'host_count', direction: 'desc' } },
  { value: 'host_count:asc', label: 'Fewest on the site itself', sort: { key: 'host_count', direction: 'asc' } },
  { value: 'subdomain_count:desc', label: 'Most on subdomains', sort: { key: 'subdomain_count', direction: 'desc' } },
  { value: 'subdomain_count:asc', label: 'Fewest on subdomains', sort: { key: 'subdomain_count', direction: 'asc' } },
  { value: 'subdomains:desc', label: 'Most subdomains', sort: { key: 'subdomains', direction: 'desc' } },
  { value: 'subdomains:asc', label: 'Fewest subdomains', sort: { key: 'subdomains', direction: 'asc' } },
  { value: 'mark:desc', label: 'Mark: to look at first', sort: { key: 'mark', direction: 'desc' } },
  { value: 'mark:asc', label: 'Mark: skipped first', sort: { key: 'mark', direction: 'asc' } },
]

/** The Sort menu's value for the sort the list has now; a sort that is not one of the choices (a click on "Rows" twice is one: it is the default's opposite) is "default". */
export function sortChoiceValue(sort: SiteSort | null): string {
  if (sort === null) return 'default'
  const value = `${sort.key}:${sort.direction}`
  return SORT_CHOICES.some(c => c.value === value) ? value : 'default'
}

/** The sort a Sort menu value stands for (the default order for a value it does not know). */
export function sortOfChoice(value: string): SiteSort | null {
  return SORT_CHOICES.find(c => c.value === value)?.sort ?? null
}

export const BREAKDOWN_PARTS = [
  { key: 'email', label: 'E-mail' },
  { key: 'phone', label: 'Phone' },
  { key: 'username', label: 'User name' },
  { key: 'other', label: 'Other' },
] as const

export const breakdownTotal = (b: BreakdownCounts): number => b.email + b.phone + b.username + b.other

/** A share as text: one decimal, no trailing zero, and "<0.1%" for a part too small to round to a tenth. */
export function formatShare(percent: number): string {
  if (percent <= 0) return '0%'
  if (percent < 0.1) return '<0.1%'
  return `${Math.round(percent * 10) / 10}%`
}

export interface BreakdownShare {
  key: (typeof BREAKDOWN_PARTS)[number]['key']
  label: string
  count: number
  percent: number
  text: string
}

export function breakdownShares(b: BreakdownCounts): BreakdownShare[] {
  const total = breakdownTotal(b)
  return BREAKDOWN_PARTS.map(({ key, label }) => {
    const percent = total === 0 ? 0 : (b[key] / total) * 100
    return { key, label, count: b[key], percent, text: formatShare(percent) }
  })
}

/** A stored site as the Site Counts row shows a count, so the one row component serves both pages. */
export function directoryResult(site: DirectorySite): SiteCount {
  return {
    host: site.host,
    found: (site.count ?? 0) > 0,
    count: site.count,
    host_count: site.host_count,
    subdomain_count: site.subdomain_count,
    subdomains: site.subdomains,
    top_subdomains: site.top_subdomains,
    ...(site.count_error ? { error: site.count_error } : {}),
  }
}

/** Opening a row works the split out when there is none, unless the site is known to have no rows. */
export function needsBreakdown(site: DirectorySite): boolean {
  return site.breakdown === null && site.count !== 0
}

/** Opening a row works the paths out when there are none, unless the site is known to have no rows. */
export function needsPaths(site: DirectorySite): boolean {
  return site.paths === null && site.count !== 0
}

/** The rows of the site the paths were read over. */
export const pathsTotal = (p: SitePaths): number => p.with_path + p.no_path + p.left_out

/** A sentence when the paths were read over another number of rows than the site has now; null when they agree or either is unknown. */
export function pathsNote(site: DirectorySite): string | null {
  if (!site.paths || site.count === null) return null
  const was = pathsTotal(site.paths)
  return was === site.count ? null : `Read over ${was.toLocaleString('en-US')} rows; the site has ${site.count.toLocaleString('en-US')} now.`
}

/** A sentence when the split was made over another number of rows than the site has now; null when they agree or either is unknown. */
export function breakdownNote(site: DirectorySite): string | null {
  if (!site.breakdown || site.count === null) return null
  const was = breakdownTotal(site.breakdown)
  return was === site.count ? null : `Worked out over ${was.toLocaleString('en-US')} rows; the site has ${site.count.toLocaleString('en-US')} now.`
}

/** The line above the list. */
export function statusLine(status: DirectoryStatus): string {
  const sites = (n: number) => `${n.toLocaleString('en-US')} site${n === 1 ? '' : 's'}`
  if (status.state === 'refreshing') return `refreshing: ${sites(status.out_of_date)} ${status.out_of_date === 1 ? 'is' : 'are'} older than the last import`
  if (status.state === 'waiting') return `waiting for imports to settle: ${sites(status.out_of_date)} will be recounted`
  return `${sites(status.total)} · numbers current`
}
