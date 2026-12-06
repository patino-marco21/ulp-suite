/**
 * What a person pastes into the site counts, and what comes back, in the parts the page (a client component) and the routes share (design:
 * docs/superpowers/specs/2026-10-26-site-counts-design.md). The SQL and the counting are in lib/site-counts.ts, which talks to ClickHouse and so
 * cannot be imported by a page.
 *
 * A count is for a SITE: the host an entry stands for and every subdomain of it. The entry is cleaned with the same cut the lookups use
 * (domainEntry, lib/batch-input.ts: a URL, a `www.` host, `host:port`, quotes and padding all become the bare host the table stores), and the
 * path of an entry is dropped: `domain` holds hosts, and a page of a site is not a column.
 */
import { domainEntry } from '@/lib/batch-input'
import { csvCell } from '@/lib/csv-safe'

/** Sites one request may carry (the API). Counting is by 20 at a time inside it: see lib/site-counts.ts. */
export const SITE_COUNTS_MAX_PER_REQUEST = 100

/** Sites per request the page sends: it cuts a longer list into requests so it can show progress, and one slow site delays only its own request. */
export const SITE_COUNTS_REQUEST_SIZE = 20

/** Sites the page takes in one list (a hundred requests of 20 at about a second each in the worst case). */
export const SITE_COUNTS_MAX_PER_LIST = 2000

/** The longest name a host can have (RFC 1035); a longer entry is text that is not a site. */
const MAX_HOST_LENGTH = 253

export const NOT_A_SITE = 'not a site address'

/**
 * Why a site has no number when the time limit stopped its count. The directory tells the two apart: a site too broad for the limit is not tried again
 * until the table changes, a site the request never reached is tried at the next refresh.
 */
export const TOO_BROAD = 'too broad to count in the time allowed'
export const OUT_OF_TIME = 'not counted: the time limit for one request was reached, send this site again'

export interface SiteEntry {
  /** The string as pasted: the key of the answer. */
  original: string
  /** The host that is counted ('' when the entry is not a site address). */
  host: string
  error?: string
}

/**
 * The count for one entry. `count` is the rows under the site: on the host itself (with its `www.` spelling, which a few thousand older rows keep)
 * plus on subdomains. A number is null when it was not counted: `error` says why for the whole entry, and the subdomain numbers alone are null when
 * only the host could be counted (the answer then says `subdomains_counted: false`).
 */
export interface SiteCount {
  host: string
  found: boolean
  count: number | null
  host_count: number | null
  subdomain_count: number | null
  /** How many different subdomains of the site the rows are under. */
  subdomains: number | null
  /** The subdomains with the most rows, most first. */
  top_subdomains: Array<{ domain: string; count: number }>
  /** What was counted, when it is not what was pasted: a URL's host, the site under a `*.` wildcard. */
  searched_as?: string
  error?: string
}

/**
 * The host to count for a pasted entry. A leading `*.` or `.` (how a site and its subdomains are written in a cookie or a certificate) and a `www.`
 * are not part of the site. Text with no host, a name with no dot (`localhost`, a top-level name: it would count every site under it) or one longer
 * than a host can be is not a site address.
 */
export function siteEntry(original: string): SiteEntry {
  const host = domainEntry(original).host.replace(/^(\*?\.)+/, '').replace(/^www\./, '')
  if (host === '' || !host.includes('.') || host.length > MAX_HOST_LENGTH) return { original, host: '', error: NOT_A_SITE }
  return { original, host }
}

export interface SitePlan {
  /** One per pasted entry, in order. */
  entries: SiteEntry[]
  /** The distinct hosts to count, in the order they first appear. */
  hosts: string[]
}

export function planSites(entries: string[]): SitePlan {
  const planned = entries.map(siteEntry)
  return { entries: planned, hosts: Array.from(new Set(planned.filter(e => e.host !== '').map(e => e.host))) }
}

/** `items` cut into runs of at most `size`, in order (a size below one is one item per run). */
export function splitRequests<T>(items: T[], size: number): T[][] {
  const step = Math.max(1, Math.floor(size))
  const runs: T[][] = []
  for (let i = 0; i < items.length; i += step) runs.push(items.slice(i, i + step))
  return runs
}

/** What a person can sort the Site Counts table by: its number columns, and the Mark column (whose rank the page supplies: see orderSiteRows). */
export type SiteSortKey = 'count' | 'host_count' | 'subdomain_count' | 'subdomains' | 'mark'

export interface SiteSort {
  key: SiteSortKey
  direction: 'desc' | 'asc'
}

/**
 * The sort after a click on a column header: the first click sorts that column biggest first (these are counts), a second one reverses it and a third
 * goes back to the default order (null); a click on another column starts that one over. The Credentials table cycles its headers the same way.
 */
export function nextSiteSort(current: SiteSort | null, key: SiteSortKey): SiteSort | null {
  if (current === null || current.key !== key) return { key, direction: 'desc' }
  return current.direction === 'desc' ? { key, direction: 'asc' } : null
}

/**
 * The rows in the order the table shows them. With no sort: what needs attention first (not counted), then the most rows, then the sites with none.
 * With one: by that number, biggest or smallest first. A site with no number for the column (not counted, or only its host counted) goes last whichever
 * way, never as a zero; sites that tie keep the default order, so equal numbers still list the biggest sites first. The list given is not changed.
 * The Mark column has no number in the counts: `markRankOf` gives each row's rank (markRank in lib/site-marks-input.ts), null for a row that cannot show a
 * mark, which goes last like a site with no number. Without it every row ties on the Mark column.
 */
export function orderSiteRows<T extends { result: SiteCount }>(rows: T[], sort: SiteSort | null, markRankOf?: (row: T) => number | null): T[] {
  const rank = (r: SiteCount) => (r.error ? 0 : r.count && r.count > 0 ? 1 : 2)
  const byDefault = (a: T, b: T) => rank(a.result) - rank(b.result) || (b.result.count ?? 0) - (a.result.count ?? 0)
  if (sort === null) return [...rows].sort(byDefault)
  const { key, direction } = sort
  const sign = direction === 'desc' ? -1 : 1
  const valueOf = (row: T): number | null => (key === 'mark' ? (markRankOf?.(row) ?? null) : row.result[key])
  return [...rows].sort((a, b) => {
    const x = valueOf(a)
    const y = valueOf(b)
    if (x === null || y === null) return x === y ? byDefault(a, b) : x === null ? 1 : -1
    return sign * (x - y) || byDefault(a, b)
  })
}

/**
 * The table's rows with the pasted lines that count to one host made one: `github.com/a` and `github.com/b` are both counted as `github.com`, so they
 * have the same numbers and are one site. The merged row is named by the host and lists its lines (`lines`, in the order pasted); a host pasted once
 * keeps its own line as its name and reads as before. An entry that is not a site has no host and stays alone. If the lines of a host were counted in
 * different requests and one failed, the row takes the one that has a number. The rows given are not changed; the first row of a host is the one kept.
 */
export function mergeSiteRows<T extends { site: string; result: SiteCount }>(rows: T[]): Array<T & { lines: string[] }> {
  const byHost = new Map<string, T & { lines: string[] }>()
  const merged: Array<T & { lines: string[] }> = []
  for (const row of rows) {
    const host = row.result.host
    const known = host === '' ? undefined : byHost.get(host)
    if (known === undefined) {
      const first = { ...row, lines: [row.site] }
      merged.push(first)
      if (host !== '') byHost.set(host, first)
      continue
    }
    known.lines.push(row.site)
    if (known.result.count === null && row.result.count !== null) known.result = row.result
  }
  for (const row of merged) if (row.lines.length > 1) row.site = row.result.host
  return merged
}

const CSV_HEADER = 'site,counted_as,rows,on_host,on_subdomains,subdomains,top_subdomains,note,pasted'

/** A number as a cell: empty when it was not counted, so a blank is never read as a zero. */
const numberCell = (n: number | null) => (n === null ? '' : String(n))

/**
 * The counts as a file: one line per site in the order given, the top subdomains in one cell. A site that stands for several pasted lines
 * (`mergeSiteRows`) lists them in the last cell; a site pasted once leaves it empty, its line is the first cell.
 */
export function siteCountsCsv(rows: Array<{ site: string; result: SiteCount; lines?: string[] }>): string {
  const lines = rows.map(({ site, result, lines: pasted }) => [
    csvCell(site),
    csvCell(result.host),
    numberCell(result.count),
    numberCell(result.host_count),
    numberCell(result.subdomain_count),
    numberCell(result.subdomains),
    csvCell(result.top_subdomains.map(s => `${s.domain} (${s.count})`).join('; ')),
    csvCell(result.error ?? ''),
    csvCell(pasted && pasted.length > 1 ? pasted.join('; ') : ''),
  ].join(','))
  return [CSV_HEADER, ...lines].join('\n')
}
