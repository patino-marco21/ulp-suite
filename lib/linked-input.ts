/**
 * What the Linked Logins page sends and shows (design: docs/superpowers/specs/2026-11-24-linked-logins-page-design.md): the pasted list turned into
 * requests, the answers narrowed by confidence, the CSV, and the pivot from a password row to a login lookup. The page (a client component) and the tests
 * share this file; it imports nothing that reaches the server, so the limits below are copies, and __tests__/linked-input.test.ts fails when they drift
 * from lib/login-association.ts.
 */

import { csvCell } from '@/lib/csv-safe'

/** Logins one run takes: 20 requests of 10, a few minutes at a few seconds a login. */
export const LINKED_MAX_PER_LIST = 200
/** Logins per request (ASSOCIATE_LIMITS.maxItems). */
export const LINKED_REQUEST_SIZE = 10
export const LINKED_MAX_LOGIN_LENGTH = 256
export const LINKED_MAX_FILE_BYTES = 2 * 1024 * 1024
export const PASSWORD_DEFAULT_LIMIT = 100
export const PASSWORD_MAX_LIMIT = 1000
export const PASSWORD_MAX_LENGTH = 256

export type WantedLogin = 'email' | 'username' | 'phone'
export type PasswordType = WantedLogin | 'any'
export type Confidence = 'high' | 'medium' | 'low'
export type ConfidenceFilter = 'all' | Confidence

export interface LinkedCandidate {
  login: string
  confidence: Confidence
  evidence: string
}

/** One answer of POST /api/lookup/associate (snake_case, as the route writes it). */
export interface AssociateResultJson {
  login: string
  want: WantedLogin
  anchored: boolean
  too_common: boolean
  login_sites: string[]
  candidates_total: number
  candidates: LinkedCandidate[]
  errors: string[]
}

/** A login of the run: answered, or failed with the reason (its chunk's request failed). */
export type LinkedRow = { login: string; result: AssociateResultJson } | { login: string; failed: string }

/** One row of POST /api/lookup/password. */
export interface PasswordRowJson {
  login: string
  login_type: string
  sites: number
  domains: string[]
  rows: number
}

// ── The pasted list ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Zero-width characters and the byte-order mark ride along when a list is copied from a web page or a spreadsheet. */
const INVISIBLE = /[​-‍⁠﻿]/g
const CONTROL = /[\u0000-\u001f\u007f]/

/**
 * The logins of a pasted list: one per line, comma or semicolon, trimmed, empty ones dropped, an exact repeat kept once. A login the server would
 * refuse (longer than the limit, or with a control character) is left out and counted in `skipped`, so one bad line cannot fail a request of ten.
 */
export function parseLoginList(raw: string): { logins: string[]; skipped: number } {
  const seen = new Set<string>()
  const logins: string[] = []
  let skipped = 0
  for (const piece of raw.replace(INVISIBLE, '').split(/[\r\n,;]+/)) {
    const login = piece.trim()
    if (!login || seen.has(login)) continue
    seen.add(login)
    if (login.length > LINKED_MAX_LOGIN_LENGTH || CONTROL.test(login)) {
      skipped++
      continue
    }
    logins.push(login)
  }
  return { logins, skipped }
}

export function splitChunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

const HOST = /^[a-z0-9._-]{1,253}$/

/** A site as the `domain` column stores it: lowercase, no scheme, path, port or leading www. An empty field is no site. */
export function cleanSite(raw: string): { ok: true; site: string } | { ok: false } {
  const text = raw.trim()
  if (text === '') return { ok: true, site: '' }
  const host = text
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .split(/[/?#]/)[0]
    .replace(/:\d+$/, '')
    .replace(/[A-Z]+/g, m => m.toLowerCase())
    .replace(/^www\./, '')
  return HOST.test(host) ? { ok: true, site: host } : { ok: false }
}

// ── Requests ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The account's password makes sense for one login; sent with a list it would be tried against every name. */
export function accountPasswordFor(logins: string[], password: string): string {
  return logins.length === 1 ? password : ''
}

export interface AssociateOptions {
  want: WantedLogin
  /** Already cleaned (cleanSite); '' for none. */
  site: string
  password: string
  /** The imported window as UTC instants, or null for an open end. */
  after: string | null
  before: string | null
}

export function buildAssociateBody(logins: string[], o: AssociateOptions): Record<string, unknown> {
  return {
    items: logins.map(login => ({
      login,
      want: o.want,
      ...(o.site ? { site: o.site } : {}),
      ...(o.password ? { password: o.password } : {}),
    })),
    ...(o.after ? { imported_after: o.after } : {}),
    ...(o.before ? { imported_before: o.before } : {}),
  }
}

export interface PasswordOptions {
  password: string
  type: PasswordType
  limit: number
  /** Already cleaned (cleanSite); '' for none. */
  domain: string
  after: string | null
  before: string | null
}

export function buildPasswordBody(o: PasswordOptions): Record<string, unknown> {
  return {
    password: o.password,
    type: o.type,
    limit: o.limit,
    ...(o.domain ? { domain: o.domain } : {}),
    ...(o.after ? { imported_after: o.after } : {}),
    ...(o.before ? { imported_before: o.before } : {}),
  }
}

/** The limit field as a number the route accepts: a whole number in 1..1000, the default when the field is empty or not a number. */
export function clampLimit(raw: string): number {
  const n = Math.trunc(Number(raw))
  if (!Number.isFinite(n) || n < 1) return PASSWORD_DEFAULT_LIMIT
  return Math.min(n, PASSWORD_MAX_LIMIT)
}

// ── Answers ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export function filterCandidates(candidates: LinkedCandidate[], filter: ConfidenceFilter): LinkedCandidate[] {
  return filter === 'all' ? candidates : candidates.filter(c => c.confidence === filter)
}

/** Candidates of every answered login, by confidence (a failed login has none). */
export function confidenceCounts(rows: LinkedRow[]): Record<ConfidenceFilter, number> {
  const out: Record<ConfidenceFilter, number> = { all: 0, high: 0, medium: 0, low: 0 }
  for (const row of rows) {
    if ('failed' in row) continue
    for (const c of row.result.candidates) {
      out.all++
      out[c.confidence]++
    }
  }
  return out
}

const CSV_HEADER = 'login,want,anchored,too_common,candidate,confidence,evidence,error'

/** The answers as a file, what the confidence chips show: a line per candidate, one for a login left with none, one for a login that failed. */
export function linkedCsv(rows: LinkedRow[], filter: ConfidenceFilter): string {
  const lines: string[] = []
  for (const row of rows) {
    if ('failed' in row) {
      lines.push([csvCell(row.login), '', '', '', '', '', '', csvCell(row.failed)].join(','))
      continue
    }
    const r = row.result
    const head = [csvCell(r.login), r.want, String(r.anchored), String(r.too_common)]
    const error = csvCell(r.errors.join('; '))
    const shown = filterCandidates(r.candidates, filter)
    if (shown.length === 0) {
      lines.push([...head, csvCell(''), '', csvCell(''), error].join(','))
    } else {
      for (const c of shown) lines.push([...head, csvCell(c.login), c.confidence, csvCell(c.evidence), error].join(','))
    }
  }
  return [CSV_HEADER, ...lines].join('\n')
}

// ── The pivot ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface FindLinkedTarget {
  login: string
  /** The only site the login was seen on, or '' when it was seen on several. */
  site: string
  want: WantedLogin
}

/** "Find linked" on a password row: an e-mail login looks for the username that goes with it, any other login for an e-mail address. */
export function findLinkedTarget(row: PasswordRowJson): FindLinkedTarget {
  return {
    login: row.login,
    site: row.sites === 1 && row.domains.length === 1 ? row.domains[0] : '',
    want: row.login_type === 'email' ? 'username' : 'email',
  }
}
