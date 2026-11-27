/**
 * The stored rows behind a login, a site and a password (design: docs/superpowers/specs/2026-11-27-linked-logins-one-screen-design.md). They open in place, under
 * what was pressed, so there is no screen to go back from; the parts that need no browser are here and the tables are in components/linked-rows.tsx.
 */

/** What a table of stored rows is asked: the rows of a login, all of them or those on one site or with one password. */
export interface RowsQuery {
  login: string
  site?: string
  password?: string
}

/** One stored row, as POST /api/lookup/rows answers it (snake_case). */
export interface LoginRowJson {
  url: string
  domain: string
  login: string
  login_type: string
  password: string
  source_file: string
  breach_name: string
  imported_at: string
}

export interface LoginRowsJson {
  success: boolean
  login: string
  site?: string
  rows: LoginRowJson[]
  partial: boolean
  has_more: boolean
}

/** The body of POST /api/lookup/rows for a query: only what it names. */
export function rowsBody(q: RowsQuery): RowsQuery {
  return { login: q.login, ...(q.site ? { site: q.site } : {}), ...(q.password ? { password: q.password } : {}) }
}

/** A key that changes exactly when the thing shown does, for the effect that fetches it. */
export function rowsKey(q: RowsQuery): string {
  return JSON.stringify([q.login, q.site ?? '', q.password ?? ''])
}

export function sourceLabel(row: Pick<LoginRowJson, 'breach_name' | 'source_file'>): string {
  return row.breach_name || row.source_file || '—'
}

/** 'YYYY-MM-DD HH:MM:SS' as its day and minute; a dash for nothing. */
export function formatMoment(ts: string): string {
  return ts ? ts.slice(0, 16) : '—'
}
