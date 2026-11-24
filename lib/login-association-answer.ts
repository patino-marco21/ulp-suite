/**
 * The bodies of the login association and password lookups, checked and answered (design:
 * docs/superpowers/specs/2026-11-24-linked-logins-page-design.md). POST /api/v1/lookup/associate and /password sign a caller in with an API key,
 * POST /api/lookup/associate and /password with the session; what they say is written once here, as lib/site-counts.ts does for the site counts.
 * The SQL and the confidence rules are in lib/login-association.ts.
 */

import { executeQuery } from '@/lib/clickhouse'
import {
  ASSOCIATE_LIMITS, associateLogin, lookupPassword, parseAssociateItem, parsePasswordLookup,
  type AssociateItem, type AssociateResult, type QueryRunner,
} from '@/lib/login-association'
import { importedRangeEchoIfSet, parseImportedRange } from '@/lib/imported-range'
import { countLogin, countPassword } from '@/lib/login-counted'

export interface AnswerReply {
  status: number
  json: Record<string, unknown>
}

/** What a route answers when `request.json()` throws. */
export const INVALID_JSON: AnswerReply = { status: 400, json: { success: false, error: 'The request body must be valid JSON' } }

/** Logins of one request looked up at the same time. */
const CONCURRENCY = 3

const defaultRun: QueryRunner = (sql, params) => executeQuery(sql, params)

async function mapPool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      for (;;) {
        const i = next++
        if (i >= items.length) return
        out[i] = await fn(items[i])
      }
    }),
  )
  return out
}

const toJson = (r: AssociateResult) => ({
  login: r.login,
  want: r.want,
  anchored: r.anchored,
  too_common: r.tooCommon,
  login_sites: r.loginSites,
  candidates_total: r.candidatesTotal,
  candidates: r.candidates,
  errors: r.errors,
})

/**
 * Body: { login, site?, password?, want? } or { items: [...] } (up to 10 logins), and once at the top of either form imported_after / imported_before.
 * Answer: { success, count, results: [{ login, want, anchored, too_common, login_sites, candidates_total, candidates, errors }], imported_after?, imported_before? }.
 */
export async function answerAssociate(body: unknown, run: QueryRunner = defaultRun): Promise<AnswerReply> {
  const top: Record<string, unknown> = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {}
  const window = parseImportedRange({ imported_after: top.imported_after, imported_before: top.imported_before })
  if (!window.ok) return { status: 400, json: { success: false, error: window.error } }

  const raw: unknown[] = Array.isArray(top.items) ? top.items : [body]
  if (raw.length === 0) return { status: 400, json: { success: false, error: 'items must not be empty' } }
  if (raw.length > ASSOCIATE_LIMITS.maxItems) {
    return { status: 400, json: { success: false, error: `At most ${ASSOCIATE_LIMITS.maxItems} logins per request` } }
  }
  const items: AssociateItem[] = []
  for (const [i, r] of raw.entries()) {
    const parsed = parseAssociateItem(r)
    if (!parsed.ok) return { status: 400, json: { success: false, error: `item ${i + 1}: ${parsed.error}` } }
    items.push(parsed.item)
  }

  const results = await mapPool(items, CONCURRENCY, item => associateLogin(item, run, { range: window.range }))

  // Every login failed because ClickHouse could not be reached: say so instead of returning a list of empty answers.
  if (results.every(r => r.candidates.length === 0 && r.errors.length > 0 && r.errors.every(e => e.endsWith('connection failed')))) {
    return { status: 503, json: { success: false, error: 'ClickHouse is not reachable' } }
  }

  return { status: 200, json: { success: true, count: results.length, results: results.map(toJson), ...importedRangeEchoIfSet(window.range) } }
}

/**
 * Body: { password, type?, limit?, domain?, imported_after?, imported_before? }.
 * Answer: { success, count, has_more, partial, results: [{ login, login_type, sites, domains, rows }], imported_after?, imported_before? }.
 */
export async function answerPasswordLookup(body: unknown, run: QueryRunner = defaultRun): Promise<AnswerReply> {
  const parsed = parsePasswordLookup(body)
  if (!parsed.ok) return { status: 400, json: { success: false, error: parsed.error } }

  try {
    const out = await lookupPassword(parsed.lookup, run)
    return {
      status: 200,
      json: {
        success: true,
        count: out.results.length,
        has_more: out.hasMore,
        partial: out.partial,
        results: out.results.map(r => ({ login: r.login, login_type: r.loginType, sites: r.sites, domains: r.domains, rows: r.rows })),
        ...(parsed.lookup.range ? importedRangeEchoIfSet(parsed.lookup.range) : {}),
      },
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    if (/TIMEOUT_EXCEEDED|timeout/i.test(msg)) {
      return { status: 408, json: { success: false, timed_out: true, error: 'Query timed out: narrow it with the domain parameter' } }
    }
    // The message can quote the query, and the query carries the password: log nothing from it.
    console.error('lookup/password failed')
    return { status: 500, json: { success: false, error: 'Lookup failed' } }
  }
}

/**
 * The counted group of the overview (lib/login-counted.ts). Body: { login } or { password }, exactly one.
 * Answer for a login: { success, kind: 'login', login, capped, rows, sites, passwords, first_at, last_at, top_sites, password_list };
 * for a password: { success, kind: 'password', capped, rows, logins, sites, first_at, last_at, top_sites }. When `capped` the numbers are lower bounds.
 */
export async function answerCounted(body: unknown, run: QueryRunner = defaultRun): Promise<AnswerReply> {
  const o: Record<string, unknown> = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {}
  const hasLogin = o.login !== undefined && o.login !== null
  const hasPassword = o.password !== undefined && o.password !== null
  if (hasLogin === hasPassword) {
    return { status: 400, json: { success: false, error: 'Send either "login" or "password"' } }
  }

  try {
    if (hasLogin) {
      const parsed = parseAssociateItem({ login: o.login })
      if (!parsed.ok) return { status: 400, json: { success: false, error: parsed.error } }
      const c = await countLogin(parsed.item.login, run)
      return {
        status: 200,
        json: {
          success: true,
          kind: 'login',
          login: c.login,
          capped: c.capped,
          rows: c.rows,
          sites: c.sites,
          passwords: c.passwords,
          first_at: c.firstAt,
          last_at: c.lastAt,
          top_sites: c.topSites.map(s => ({
            domain: s.domain, rows: s.rows, login_types: s.loginTypes, passwords: s.passwords, first_at: s.firstAt, last_at: s.lastAt,
          })),
          password_list: c.passwordList.map(p => ({ password: p.password, sites: p.sites, rows: p.rows, domains: p.domains })),
        },
      }
    }

    const parsed = parsePasswordLookup({ password: o.password })
    if (!parsed.ok) return { status: 400, json: { success: false, error: parsed.error } }
    const s = await countPassword(parsed.lookup.password, run)
    return {
      status: 200,
      json: {
        success: true,
        kind: 'password',
        capped: s.capped,
        rows: s.rows,
        logins: s.logins,
        sites: s.sites,
        first_at: s.firstAt,
        last_at: s.lastAt,
        top_sites: s.topSites,
      },
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    if (/TIMEOUT_EXCEEDED|timeout/i.test(msg)) {
      return { status: 408, json: { success: false, timed_out: true, error: 'Query timed out: this one is too common to count in time' } }
    }
    // The message can quote the query, and the query carries the login or the password: log nothing from it.
    console.error('lookup/counted failed')
    return { status: 500, json: { success: false, error: 'Counting failed' } }
  }
}
