/**
 * The paths with the most rows of a site (design: docs/superpowers/specs/2026-12-05-site-paths-design.md). The credentials table stores each row's full `url`
 * and no path column, so the path is cut out of the url at query time, for the same rows as the site's count: the host and every subdomain, found by the
 * reversed-domain key (lib/site-counts.ts explains why a suffix match needs it). It is worked out when a directory row is opened, like the split by login type
 * (lib/site-directory-breakdown.ts), and shares its limit of two heavy reads at once.
 *
 * What a row is: its url without the scheme, a leading `www.`, the query string, the fragment and a trailing slash, lower-cased: `host/path`. A row whose url has
 * no path (just the host, which is most rows of many sites) is counted apart ("no path"), and so is a row whose url carries what is not an address (a doubled
 * slash, `/:` or `/*` after the host, a user name before the host: the stored tails of passwords and of lines that were not split), which are left out of the
 * list and never shown. The numbers were measured on the live table (spec, "Measured").
 *
 * `answerPaths` also works out the value pages count (lib/site-directory-value-pages.ts) right after: it is a different query over the same rows, so it
 * rides the same button and the same cache instead of a route, a loading state and a cache column all of its own.
 */
import { executeQuery } from '@/lib/clickhouse'
import { isDomainRevProjectionReady } from '@/lib/credentials-projections'
import { isTooBroad } from '@/lib/site-counts'
import { heavyQueryLimiter } from '@/lib/site-directory-breakdown'
import { getSite, siteExists, storePaths, storeValuePages } from '@/lib/site-directory'
import { valuePagesFor } from '@/lib/site-directory-value-pages'
import { isMarkableHost } from '@/lib/site-marks-input'
import { PATHS_SHOWN, type SitePaths } from '@/lib/site-directory-input'

export const PATHS_QUERY_SECONDS = 20
const PATHS_MEMORY_BYTES = 3_000_000_000

const TOO_BROAD_MESSAGE = 'too broad to read the paths in the time allowed'
const UNAVAILABLE_MESSAGE = 'The paths cannot be read right now (the index that finds subdomains is being rebuilt). Try again in a few minutes.'

export class PathsError extends Error {
  constructor(message: string, readonly kind: 'too_broad' | 'unavailable') {
    super(message)
    this.name = 'PathsError'
  }
}

/** The two keys that stand for rows with no path and for rows left out. Neither has a `/`, which every real path key has, so a path can never be mistaken for one. */
export const NO_PATH_KEY = 'nopath'
export const LEFT_OUT_KEY = 'junk'

/**
 * One read of the site's rows. The inner query makes `host/path` of each url, the next one names the rows with no path and the rows to leave out, and the
 * group is ordered so that those two keys (when there are any) come first and then the paths, most rows first. `total` is the number of rows of the whole
 * site, from the window over every group, so what is left for "rows with a path" is total minus the two.
 */
export function pathsSql(host: string): { sql: string; params: Record<string, string> } {
  const filter = `reverse(domain) = reverse({host:String}) OR startsWith(reverse(domain), reverse(concat('.', {host:String})))`
  const urlKey = `lower(replaceRegexpOne(replaceRegexpOne(url, '^(?i:[a-z][a-z0-9+.-]*://)?(?i:www\\\\.)?([^/?#]*)([^?#]*).*$', '\\\\1\\\\2'), '(.)/+$', '\\\\1'))`
  return {
    sql: `SELECT k, count() AS n, sum(count()) OVER () AS total
FROM (
  SELECT multiIf(position(u, '/') = 0, '${NO_PATH_KEY}', match(u, '/[:*]|//|^[^/]*@'), '${LEFT_OUT_KEY}', u) AS k
  FROM (
    SELECT ${urlKey} AS u
    FROM ulp.credentials
    PREWHERE ${filter}
  )
)
GROUP BY k
ORDER BY k IN ('${NO_PATH_KEY}', '${LEFT_OUT_KEY}') DESC, n DESC
LIMIT ${PATHS_SHOWN + 2}
SETTINGS max_execution_time = ${PATHS_QUERY_SECONDS}, timeout_overflow_mode = 'throw', http_wait_end_of_query = 1, max_projection_rows_to_use_projection_index = 200000000, max_memory_usage = ${PATHS_MEMORY_BYTES}`,
    params: { host },
  }
}

/** The answer of `pathsSql` as what is stored. 64-bit integers come back from ClickHouse's JSON as strings. */
export function parsePaths(rows: unknown[]): Omit<SitePaths, 'at'> {
  let total = 0
  let none = 0
  let leftOut = 0
  const items: Array<{ path: string; count: number }> = []
  for (const raw of rows as Array<{ k: string; n: string | number; total: string | number }>) {
    total = Number(raw.total)
    const count = Number(raw.n)
    if (raw.k === NO_PATH_KEY) none = count
    else if (raw.k === LEFT_OUT_KEY) leftOut = count
    else if (items.length < PATHS_SHOWN) items.push({ path: raw.k, count })
  }
  return { items, with_path: Math.max(0, total - none - leftOut), no_path: none, left_out: leftOut }
}

/** The paths of one site. Throws PathsError('unavailable') without the reversed-domain key on every part, PathsError('too_broad') past the time limit or the memory cap. */
export function pathsFor(host: string): Promise<Omit<SitePaths, 'at'>> {
  return heavyQueryLimiter(async () => {
    if (!(await isDomainRevProjectionReady(sql => executeQuery(sql)))) throw new PathsError(UNAVAILABLE_MESSAGE, 'unavailable')
    const { sql, params } = pathsSql(host)
    try {
      return parsePaths(await executeQuery(sql, params))
    } catch (err) {
      if (isTooBroad(err)) throw new PathsError(TOO_BROAD_MESSAGE, 'too_broad')
      throw err
    }
  })
}

export interface PathsReply {
  status: number
  json: Record<string, unknown>
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** POST /api/lookup/directory/paths: `{ host }` of a site that is in the directory; answers with the site as the list sends it. */
export async function answerPaths(rawBody: unknown): Promise<PathsReply> {
  const host = isObject(rawBody) && typeof rawBody.host === 'string' ? rawBody.host : ''
  if (!isMarkableHost(host)) {
    return { status: 400, json: { success: false, error: '"host" must be a site as the counts name it, for example corp.example (no scheme, path, port or www.)' } }
  }
  if (!siteExists(host)) return { status: 404, json: { success: false, error: 'That site is not in the directory' } }
  try {
    storePaths(host, await pathsFor(host))
    // Best-effort, after the paths: a site worth reading the paths of is worth a value pages count, but its own failure (too broad, index rebuilding)
    // must not turn a paths read that worked into a failed one. It is simply left as it was (null until the next successful read).
    try {
      storeValuePages(host, await valuePagesFor(host))
    } catch (err) {
      console.error('site directory value pages error:', err)
    }
    return { status: 200, json: { success: true, site: getSite(host) } }
  } catch (error) {
    if (error instanceof PathsError) {
      return { status: error.kind === 'too_broad' ? 504 : 503, json: { success: false, error: error.message } }
    }
    console.error('site directory paths error:', error)
    return { status: 500, json: { success: false, error: 'Reading the paths failed' } }
  }
}
