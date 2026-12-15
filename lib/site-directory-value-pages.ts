/**
 * How many of a site's rows sit on what looks like a logged-in value page (design: docs/superpowers/specs/2026-12-14-site-tags-design.md, "Holds value").
 * The credentials table has no balance or amount column anywhere, so this is a rough signal from the address alone: a path like
 * `/balance`, `/portfolio`, `/holdings`, `/wallet`, `/funds` or `/account/overview`, with a login, sign-up, checkout or other auth-flow path excluded
 * (those paths that happened to carry one of the same words, e.g. a wallet app's "/wallet/sign-up"). It is worked out over the same rows as the site's
 * count and its paths (the host and every subdomain, found by the reversed-domain key: lib/site-counts.ts explains why a suffix match needs it),
 * alongside the paths (lib/site-directory-paths.ts calls it after them), so it shares their trigger, their cache and their heavy-query limit, and needs
 * no button or loading state of its own.
 */
import { executeQuery } from '@/lib/clickhouse'
import { isDomainRevProjectionReady } from '@/lib/credentials-projections'
import { isTooBroad } from '@/lib/site-counts'
import { heavyQueryLimiter } from '@/lib/site-directory-breakdown'

export const VALUE_PAGES_QUERY_SECONDS = 20
const VALUE_PAGES_MEMORY_BYTES = 3_000_000_000

/** A path that reads as a logged-in balance, portfolio, holdings or wallet page. Measured on the live table: lib/site-directory-value-pages.ts header. */
export const VALUE_PAGE_PATTERN = '/(balances?|portfolio|holdings?|assets|wallets?|my-?wallet|my-?assets|funds|positions|account/(balance|overview|assets))(/|$)'
/** Excluded even when it matches the pattern above: a sign-up or login flow for a wallet or balance product is not a page that shows a balance. */
export const AUTH_PATH_PATTERN = '(log-?in|sign-?in|sign-?up|register|auth|checkout|password|reset|forgot|verify|confirm|activate|recover|captcha|oauth|sso|2fa)'

const TOO_BROAD_MESSAGE = 'too broad to count the value pages in the time allowed'
const UNAVAILABLE_MESSAGE = 'The value pages cannot be counted right now (the index that finds subdomains is being rebuilt).'

export class ValuePagesError extends Error {
  constructor(message: string, readonly kind: 'too_broad' | 'unavailable') {
    super(message)
    this.name = 'ValuePagesError'
  }
}

/** The path of a url, scheme and query string and fragment left off, lower-cased: what the two patterns above are matched against. */
export function valuePagesSql(host: string): { sql: string; params: Record<string, string> } {
  const filter = `reverse(domain) = reverse({host:String}) OR startsWith(reverse(domain), reverse(concat('.', {host:String})))`
  const path = `extract(lower(url), '^(?:[a-z][a-z0-9+.-]*://)?[^/?#]+(/[^?#]*)')`
  return {
    sql: `SELECT countIf(match(${path}, '${VALUE_PAGE_PATTERN}') AND NOT match(${path}, '${AUTH_PATH_PATTERN}')) AS n
FROM ulp.credentials
PREWHERE ${filter}
SETTINGS max_execution_time = ${VALUE_PAGES_QUERY_SECONDS}, timeout_overflow_mode = 'throw', http_wait_end_of_query = 1, max_projection_rows_to_use_projection_index = 200000000, max_memory_usage = ${VALUE_PAGES_MEMORY_BYTES}`,
    params: { host },
  }
}

/** The answer of `valuePagesSql`. 64-bit integers come back from ClickHouse's JSON as strings; no row at all (a site with no rows) is zero. */
export function parseValuePagesCount(rows: unknown[]): number {
  const [row] = rows as Array<{ n: string | number }>
  return row ? Number(row.n) : 0
}

/** The value pages count of one site. Throws ValuePagesError the same way pathsFor does (lib/site-directory-paths.ts): callers treat it the same, best-effort. */
export function valuePagesFor(host: string): Promise<number> {
  return heavyQueryLimiter(async () => {
    if (!(await isDomainRevProjectionReady(sql => executeQuery(sql)))) throw new ValuePagesError(UNAVAILABLE_MESSAGE, 'unavailable')
    const { sql, params } = valuePagesSql(host)
    try {
      return parseValuePagesCount(await executeQuery(sql, params))
    } catch (err) {
      if (isTooBroad(err)) throw new ValuePagesError(TOO_BROAD_MESSAGE, 'too_broad')
      throw err
    }
  })
}
