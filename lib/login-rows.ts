/**
 * The stored rows behind a login of the Linked Logins page: what a click on a site, a password or a count opens, so the data is read where it is shown and
 * not looked up again on the Credentials page (design: docs/superpowers/specs/2026-11-26-linked-logins-everything-opens-design.md).
 *
 * One login (any kind, a phone number in every form it is stored in: `loginMatch`), optionally on one site and with one password. The scan is bounded: the
 * login's rows are read up to `scanCap` and only then sorted, so a handle that matches millions of rows costs the same as one that matches ten; the answer
 * says `partial` when the cap was reached. All-time (the imported window is not applied, as in the counted group). A password is read from the body only,
 * is never put in the query text, a URL or a log, and is not echoed except as the stored value of a row.
 */

import { executeQuery } from '@/lib/clickhouse'
import { SET, loginMatch, parseAssociateItem, type QueryRunner } from '@/lib/login-association'
import type { AnswerReply } from '@/lib/login-association-answer'

export const ROWS_LIMITS = {
  defaultLimit: 100,
  maxLimit: 200,
  /** Rows of the login read at most before they are sorted. */
  scanCap: 2000,
} as const

type Row = Record<string, unknown>
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v))

export interface LoginRowsRequest {
  site?: string
  password?: string
  limit?: number
}

export function buildLoginRowsSql(login: string, o: LoginRowsRequest): { sql: string; params: Record<string, unknown> } {
  const match = loginMatch(login)
  const where = [match.sql]
  const params: Record<string, unknown> = { ...match.params, scan: ROWS_LIMITS.scanCap, lim: o.limit ?? ROWS_LIMITS.defaultLimit }
  if (o.site) {
    where.push('domain = {site:String}')
    params.site = o.site
  }
  if (o.password) {
    where.push('password = {pw:String}')
    params.pw = o.password
  }
  const cols = 'url, domain, email, password, source_file, breach_name, imported_at, login_type'
  const sql = `/* rows:login */ SELECT ${cols}, count() OVER () AS scanned
    FROM (SELECT ${cols} FROM ulp.credentials WHERE ${where.join(' AND ')} LIMIT {scan:UInt32})
    ORDER BY imported_at DESC, domain ASC LIMIT {lim:UInt32} ${SET}`
  return { sql, params }
}

const defaultRun: QueryRunner = (sql, params) => executeQuery(sql, params)

/** Body: { login, site?, password?, limit? }. Answer: { success, login, site?, rows: [{ url, domain, login, login_type, password, source_file, breach_name, imported_at }], partial, has_more }. */
export async function answerRows(body: unknown, run: QueryRunner = defaultRun): Promise<AnswerReply> {
  const o: Record<string, unknown> = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {}
  // The login, the site and the password are checked the way the association checks them.
  const parsed = parseAssociateItem({ login: o.login, site: o.site, password: o.password })
  if (!parsed.ok) return { status: 400, json: { success: false, error: parsed.error } }
  let limit: number = ROWS_LIMITS.defaultLimit
  if (o.limit !== undefined && o.limit !== null) {
    if (typeof o.limit !== 'number' || !Number.isInteger(o.limit) || o.limit < 1 || o.limit > ROWS_LIMITS.maxLimit) {
      return { status: 400, json: { success: false, error: `limit must be a whole number from 1 to ${ROWS_LIMITS.maxLimit}` } }
    }
    limit = o.limit
  }

  try {
    const { sql, params } = buildLoginRowsSql(parsed.item.login, { site: parsed.item.site, password: parsed.item.password, limit })
    const rows: Row[] = await run(sql, params)
    const scanned = rows.length > 0 ? Number(rows[0].scanned) || rows.length : 0
    return {
      status: 200,
      json: {
        success: true,
        login: parsed.item.login,
        ...(parsed.item.site ? { site: parsed.item.site } : {}),
        rows: rows.map(r => ({
          url: str(r.url), domain: str(r.domain), login: str(r.email), login_type: str(r.login_type), password: str(r.password),
          source_file: str(r.source_file), breach_name: str(r.breach_name), imported_at: str(r.imported_at),
        })),
        partial: scanned >= ROWS_LIMITS.scanCap,
        has_more: scanned > rows.length,
      },
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    if (/TIMEOUT_EXCEEDED|timeout/i.test(msg)) {
      return { status: 408, json: { success: false, timed_out: true, error: 'Query timed out: this login is too common to read its rows in time' } }
    }
    // The message can quote the query, and the query carries the login or the password: log nothing from it.
    console.error('lookup/rows failed')
    return { status: 500, json: { success: false, error: 'Reading the rows failed' } }
  }
}
