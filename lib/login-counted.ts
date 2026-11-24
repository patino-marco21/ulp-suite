/**
 * The counted group of the Linked Logins overview (design: docs/superpowers/specs/2026-11-24-linked-logins-page-design.md): what the table holds for one
 * login or one password, counted and never inferred. Measured on the live table (.scratch/linked-logins-page/measurement-counted.md):
 *   - ONE scan per login, grouped by (domain, password), with the association's own-rows settings AND a SQL LIMIT. The LIMIT is required: with the
 *     group cap alone a common handle returned 53,127 groups. Three separate queries (rows, sites, passwords) cost three scans.
 *   - a login under 500 groups is counted exactly (equal to a plain count on every probe, 0.3 to 2 s); 500 or more is `capped`, the association's own
 *     too-common rule, and its numbers are lower bounds. A count "to 100,000" needs a second scan (0.2 s for one handle, 14 s for another), so it is not made.
 *   - a password summary scans at most 100,000 matching rows, as the password lookup does (0.3 to 1 s, a very popular password included).
 * The imported window does not apply: everything here is all-time.
 */

import { addressEquals } from '@/lib/address-lookup'
import { SET, capped, tokenClause, type QueryRunner } from '@/lib/login-association'

type Row = Record<string, unknown>
type Query = { sql: string; params: Record<string, unknown> }

export const COUNTED_LIMITS = {
  /** Groups one login's scan may return; reaching it marks the login capped (the association's `maxGroups`). */
  maxGroups: 500,
  topSites: 20,
  topPasswords: 20,
  domainsPerPassword: 3,
  /** Matching rows a password summary reads at most (the password lookup's `scanCap`). */
  passwordScanCap: 100_000,
  passwordTopSites: 10,
} as const

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v))
// ClickHouse sends UInt64 as strings in JSON.
const num = (v: unknown) => Number(v) || 0

export interface CountedSite {
  domain: string
  rows: number
  loginTypes: string[]
  passwords: number
  firstAt: string
  lastAt: string
}

export interface CountedPassword {
  password: string
  sites: number
  rows: number
  domains: string[]
}

export interface CountedLogin {
  login: string
  /** 500 or more (site, password) groups: every number is a lower bound. */
  capped: boolean
  rows: number
  sites: number
  passwords: number
  firstAt: string | null
  lastAt: string | null
  topSites: CountedSite[]
  passwordList: CountedPassword[]
}

export function buildCountedLoginSql(login: string): Query {
  const tc = tokenClause(login)
  return {
    sql: `/* counted:login */ SELECT domain, password, count() AS rows, min(imported_at) AS first_at, max(imported_at) AS last_at, any(login_type) AS login_type
      FROM ulp.credentials WHERE ${tc.sql} AND ${addressEquals('n')}
      GROUP BY domain, password LIMIT ${COUNTED_LIMITS.maxGroups} ${capped(COUNTED_LIMITS.maxGroups)}`,
    params: { n: login, ...tc.params },
  }
}

export function summarizeCountedLogin(login: string, rows: Row[]): CountedLogin {
  const sites = new Map<string, { rows: number; types: Set<string>; passwords: Set<string>; first: string; last: string }>()
  const passwords = new Map<string, { rows: number; domains: Set<string> }>()
  let total = 0
  let first: string | null = null
  let last: string | null = null

  for (const r of rows) {
    const domain = str(r.domain)
    const password = str(r.password)
    const n = num(r.rows)
    const f = str(r.first_at)
    const l = str(r.last_at)
    const type = str(r.login_type)
    total += n
    if (f && (first === null || f < first)) first = f
    if (l && (last === null || l > last)) last = l

    const s = sites.get(domain) ?? { rows: 0, types: new Set<string>(), passwords: new Set<string>(), first: f, last: l }
    s.rows += n
    if (type) s.types.add(type)
    if (password) s.passwords.add(password)
    if (f && (!s.first || f < s.first)) s.first = f
    if (l && l > s.last) s.last = l
    sites.set(domain, s)

    if (password) {
      const p = passwords.get(password) ?? { rows: 0, domains: new Set<string>() }
      p.rows += n
      p.domains.add(domain)
      passwords.set(password, p)
    }
  }

  const topSites: CountedSite[] = [...sites.entries()]
    .map(([domain, s]) => ({ domain, rows: s.rows, loginTypes: [...s.types].sort(), passwords: s.passwords.size, firstAt: s.first, lastAt: s.last }))
    .sort((a, b) => b.rows - a.rows || a.domain.localeCompare(b.domain))
    .slice(0, COUNTED_LIMITS.topSites)
  const passwordList: CountedPassword[] = [...passwords.entries()]
    .map(([password, p]) => ({ password, sites: p.domains.size, rows: p.rows, domains: [...p.domains].sort().slice(0, COUNTED_LIMITS.domainsPerPassword) }))
    .sort((a, b) => b.sites - a.sites || b.rows - a.rows || a.password.localeCompare(b.password))
    .slice(0, COUNTED_LIMITS.topPasswords)

  return {
    login,
    capped: rows.length >= COUNTED_LIMITS.maxGroups,
    rows: total,
    sites: sites.size,
    passwords: passwords.size,
    firstAt: first,
    lastAt: last,
    topSites,
    passwordList,
  }
}

export async function countLogin(login: string, run: QueryRunner): Promise<CountedLogin> {
  const { sql, params } = buildCountedLoginSql(login)
  return summarizeCountedLogin(login, await run(sql, params))
}

// ── A password ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface CountedPasswordSummary {
  /** The scan stopped at 100,000 matching rows: every number is a lower bound. */
  capped: boolean
  rows: number
  logins: number
  sites: number
  firstAt: string | null
  lastAt: string | null
  topSites: Array<{ domain: string; rows: number; logins: number }>
}

export function buildPasswordSummarySql(password: string): { summary: Query; top: Query } {
  const inner = `SELECT lower(email) AS login, domain, imported_at FROM ulp.credentials WHERE password = {p:String} LIMIT {scan:UInt32}`
  const params = { p: password, scan: COUNTED_LIMITS.passwordScanCap }
  return {
    summary: {
      sql: `/* counted:password */ SELECT count() AS rows, uniqExact(login) AS logins, uniqExact(domain) AS sites, min(imported_at) AS first_at, max(imported_at) AS last_at
        FROM (${inner}) ${SET}`,
      params,
    },
    top: {
      sql: `/* counted:password-top */ SELECT domain, count() AS rows, uniqExact(login) AS logins FROM (${inner})
        GROUP BY domain ORDER BY rows DESC, domain ASC LIMIT {top:UInt32} ${SET}`,
      params: { ...params, top: COUNTED_LIMITS.passwordTopSites },
    },
  }
}

export async function countPassword(password: string, run: QueryRunner): Promise<CountedPasswordSummary> {
  const { summary, top } = buildPasswordSummarySql(password)
  const [totals, sites] = await Promise.all([run(summary.sql, summary.params), run(top.sql, top.params)])
  const t = totals[0] ?? {}
  const rows = num(t.rows)
  return {
    capped: rows >= COUNTED_LIMITS.passwordScanCap,
    rows,
    logins: num(t.logins),
    sites: num(t.sites),
    firstAt: str(t.first_at) || null,
    lastAt: str(t.last_at) || null,
    topSites: sites.map(r => ({ domain: str(r.domain), rows: num(r.rows), logins: num(r.logins) })),
  }
}
