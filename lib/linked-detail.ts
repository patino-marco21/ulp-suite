/**
 * What a click opens on the Linked Logins page (design: docs/superpowers/specs/2026-11-26-linked-logins-everything-opens-design.md). A site, a password, a
 * count or a row opens a view of the stored data behind it, as a step in the overview's trail, so Back returns to where it came from. The parts that need no
 * browser are here; the views are in components/linked-detail.tsx.
 */

export type DetailStep =
  /** The stored rows of a login: all of them, or those on one site or with one password. */
  | { kind: 'rows'; login: string; site?: string; password?: string }
  /** One site as the login (or a linked login) is on it: the site's counts and mark, and the login's rows there. */
  | { kind: 'site'; login: string; site: string }
  /** One password of a login: who else uses it, and where. */
  | { kind: 'password'; login: string; password: string }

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

export function detailTitle(step: DetailStep): string {
  if (step.kind === 'site') return step.site
  if (step.kind === 'password') return 'Who uses this password'
  if (step.site) return `Rows of ${step.login} on ${step.site}`
  if (step.password) return `Rows of ${step.login} with this password`
  return `Every stored row of ${step.login}`
}

/** The short form of a step for the trail above the view; a password is not repeated there. */
export function detailCrumb(step: DetailStep): string {
  if (step.kind === 'site') return step.site
  if (step.kind === 'password') return 'Password'
  if (step.site) return `Rows on ${step.site}`
  if (step.password) return 'Rows with a password'
  return 'All rows'
}

/** A key that changes exactly when the thing shown does, for the effect that fetches it. */
export function detailKey(step: DetailStep): string {
  return JSON.stringify([step.kind, step.login, 'site' in step ? step.site ?? '' : '', 'password' in step ? step.password ?? '' : ''])
}

/** The body of POST /api/lookup/rows for a step that shows rows (a site and a password step show the login's rows on that site or with that password). */
export function detailBody(step: DetailStep): { login: string; site?: string; password?: string } {
  const site = 'site' in step ? step.site : undefined
  const password = 'password' in step ? step.password : undefined
  return { login: step.login, ...(site ? { site } : {}), ...(password ? { password } : {}) }
}

export function sourceLabel(row: Pick<LoginRowJson, 'breach_name' | 'source_file'>): string {
  return row.breach_name || row.source_file || '—'
}

/** 'YYYY-MM-DD HH:MM:SS' as its day and minute; a dash for nothing. */
export function formatMoment(ts: string): string {
  return ts ? ts.slice(0, 16) : '—'
}
