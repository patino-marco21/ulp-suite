/**
 * What the Linked Logins page sends and shows (design: docs/superpowers/specs/2026-11-24-linked-logins-page-design.md): the pasted text turned into
 * logins of a recognized kind, the requests, the answers narrowed by confidence, the CSV, and the pivot from a password row to a login lookup. The page
 * (a client component) and the tests share this file; it imports nothing that reaches the server, so the limits below are copies, and
 * __tests__/linked-input.test.ts fails when they drift from lib/login-association.ts.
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
/** A shorter password is never evidence across sites (ASSOCIATE_LIMITS.minReusePasswordLength): given with a login it is sent, but it does not narrow anything. */
export const LINKED_MIN_EVIDENCE_PASSWORD = 8
/** Lines that were only a site, listed above the results (the rest are counted in the note). */
export const LINKED_MAX_SKIPPED_SHOWN = 20

export type WantedLogin = 'email' | 'username' | 'phone'
export type PasswordType = WantedLogin | 'any'
export type Confidence = 'high' | 'medium' | 'low'
export type ConfidenceFilter = 'all' | Confidence
export type LoginKind = 'email' | 'username' | 'phone'
/** What to look for: Auto decides per login, the others fix it for the whole run. */
export type WantChoice = 'auto' | WantedLogin
/** How the box is read: as logins (kinds recognized), or as one password. */
export type InputMode = 'auto' | 'password'

/** What a candidate has in common with the login (lib/login-association.ts, overlapOf): the numbers its confidence is made of. */
export interface LinkedOverlap {
  /** Sites it uses a password of the login on. */
  sites: number
  /** How many of the login's passwords it uses. */
  passwords: number
  /** The fewest logins that share one of them, the candidate included (99 when not known). */
  sharers: number
  /** The same logins counted as different people, one person's look-alike addresses counted once (99 when not known). */
  people: number
  /** How many of the login's passwords it uses a changed form of (the same word with other digits or symbols): a lead that finds it, never one that raises its level. */
  variants?: number
}

export interface LinkedCandidate {
  login: string
  confidence: Confidence
  evidence: string
  overlap?: LinkedOverlap
  /** The level in the numbers it is made of. */
  reason?: string
  /** The same person written another way, listed with this one. */
  aliases?: string[]
}

/** The evidence as written in a file: with the other forms of the same login, when there are any. */
export function evidenceWithAliases(c: LinkedCandidate): string {
  return c.aliases && c.aliases.length > 0 ? `${c.evidence}; also seen as ${c.aliases.join(', ')}` : c.evidence
}

/** One answer of POST /api/lookup/associate (snake_case, as the route writes it). */
export interface AssociateResultJson {
  login: string
  want: WantedLogin
  anchored: boolean
  too_common: boolean
  /** Entries held at low only because the login is on many sites and was not pinned to a site or a password. */
  held_low?: number
  /** Passwords of the login that 300 or more logins use, left out because they tell nothing. */
  common_passwords?: number
  /** The login's name is 12 characters or more and one or two addresses carry it: the many-sites rule did not hold its links back. */
  rare_handle?: boolean
  login_sites: string[]
  candidates_total: number
  candidates: LinkedCandidate[]
  errors: string[]
}

/** A login of the run: answered, or failed with the reason (its chunk's request failed). */
export type LinkedRow =
  /** `withPassword`: the login was looked up with the password written after it. */
  | { login: string; result: AssociateResultJson; withPassword?: boolean }
  | { login: string; failed: string }

/** One row of POST /api/lookup/password. */
export interface PasswordRowJson {
  login: string
  login_type: string
  sites: number
  domains: string[]
  rows: number
}

/** POST /api/lookup/counted with { login }. When `capped`, every number is a lower bound. */
export interface CountedSiteJson {
  domain: string
  rows: number
  login_types: string[]
  passwords: number
  first_at: string
  last_at: string
}
export interface CountedPasswordJson {
  password: string
  sites: number
  rows: number
  domains: string[]
}
export interface CountedLoginJson {
  success: true
  kind: 'login'
  login: string
  capped: boolean
  rows: number
  sites: number
  passwords: number
  first_at: string | null
  last_at: string | null
  top_sites: CountedSiteJson[]
  password_list: CountedPasswordJson[]
}

/** POST /api/lookup/counted with { password }. */
export interface CountedPasswordSiteJson {
  domain: string
  rows: number
  logins: number
}
export interface CountedPasswordSummaryJson {
  success: true
  kind: 'password'
  capped: boolean
  rows: number
  logins: number
  sites: number
  first_at: string | null
  last_at: string | null
  top_sites: CountedPasswordSiteJson[]
}

// ── Recognizing what was pasted ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface LoginEntry {
  login: string
  kind: LoginKind
  /** The password written after the login (`login:password`): the account's own, sent with this login only and kept nowhere. */
  password?: string
}

export interface ParsedInput {
  entries: LoginEntry[]
  /** Lines that were only a site or a URL: listed above the results, never looked up. */
  skippedSites: string[]
  /** Lines the server would refuse (longer than the limit, or with a control character). */
  skipped: number
}

/** Zero-width characters and the byte-order mark ride along when a list is copied from a web page or a spreadsheet. */
const INVISIBLE = /[​-‍⁠﻿]/g
const CONTROL = /[\u0000-\u001f\u007f]/
const PHONE = /^(\+|00)?\d{7,15}$/
const PHONE_SEPARATORS = /[\s().-]/g

/** ASCII-only case folding, as ClickHouse's lower() does: a login is matched ignoring ASCII case and nothing else. */
export function loginKey(login: string): string {
  return login.replace(/[A-Z]+/g, m => m.toLowerCase())
}

/** An `@` between two non-empty parts is an e-mail; seven to fifteen digits (a leading + or 00, separators allowed) is a phone; anything else a username. */
export function classifyLogin(login: string): LoginKind {
  if (/^[^\s@]+@[^\s@]+$/.test(login)) return 'email'
  if (PHONE.test(login.replace(PHONE_SEPARATORS, ''))) return 'phone'
  return 'username'
}

/** A phone as the table holds it: separators removed, the digits and a leading + kept. */
export function cleanPhone(raw: string): string {
  const text = raw.trim()
  return (text.startsWith('+') ? '+' : '') + text.replace(/[^\d]/g, '')
}

/** `mailto:`, <angle brackets> and quotes around a login. */
function unwrap(piece: string): string {
  let s = piece.trim().replace(/^mailto:/i, '')
  const m = /^[<"'](.*)[>"']$/.exec(s)
  if (m) s = m[1].trim()
  return s
}

/** A line that is only a site: a scheme://, a www. host, or a host with a path. A bare `corp.example` could be a username, so it is kept. */
function looksLikeSite(s: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^www\./i.test(s) || /^[a-z0-9-]+(\.[a-z0-9-]+)+\/\S*$/i.test(s)
}

/**
 * `login:password`: the login is what comes before the first colon, the password everything after it (a password may hold colons, so the first one
 * splits). A space after the colon is not part of the password. A line that starts with a colon has no login to split off and is left whole.
 */
function splitPassword(s: string): { login: string; password: string } {
  const i = s.indexOf(':')
  if (i <= 0) return { login: s, password: '' }
  return { login: unwrap(s.slice(0, i)), password: s.slice(i + 1).trim() }
}

/**
 * The logins of a pasted text, each with the kind it was recognized as and the password written after it (`login:password`), if any. One per line;
 * commas and semicolons also separate logins on a line that carries no colon (a colon means a password follows, and the password may hold commas).
 * Blank lines and repeats (ignoring ASCII case) are dropped; a repeat without a password lends its password to the first copy that has none.
 */
export function parseInputList(raw: string): ParsedInput {
  const seen = new Set<string>()
  const byKey = new Map<string, LoginEntry>()
  const entries: LoginEntry[] = []
  const sites: string[] = []
  let skipped = 0
  for (const line of raw.replace(INVISIBLE, '').split(/[\r\n]+/)) {
    for (const piece of line.includes(':') ? [line] : line.split(/[,;]+/)) {
      const s = unwrap(piece)
      if (!s) continue
      if (looksLikeSite(s)) {
        if (!sites.includes(s)) sites.push(s)
        continue
      }
      const { login: head, password } = splitPassword(s)
      if (!head) continue
      const kind = classifyLogin(head)
      const login = kind === 'phone' ? cleanPhone(head) : head
      const passwordOk = password.length <= PASSWORD_MAX_LENGTH && !CONTROL.test(password)
      const key = loginKey(login)
      if (seen.has(key)) {
        const first = byKey.get(key)
        if (first && !first.password && password && passwordOk) first.password = password
        continue
      }
      if (login.length > LINKED_MAX_LOGIN_LENGTH || CONTROL.test(login) || !passwordOk) {
        skipped++
        continue
      }
      seen.add(key)
      const entry: LoginEntry = password ? { login, kind, password } : { login, kind }
      byKey.set(key, entry)
      entries.push(entry)
    }
  }
  return { entries, skippedSites: sites, skipped }
}

/** The logins that came with a password, and how many of those passwords are too short to be evidence. */
export function passwordCounts(entries: LoginEntry[]): { given: number; tooShort: number } {
  let given = 0
  let tooShort = 0
  for (const e of entries) {
    if (!e.password) continue
    given++
    if (e.password.length < LINKED_MIN_EVIDENCE_PASSWORD) tooShort++
  }
  return { given, tooShort }
}

export function kindCounts(entries: LoginEntry[]): Record<LoginKind, number> {
  const out: Record<LoginKind, number> = { email: 0, username: 0, phone: 0 }
  for (const e of entries) out[e.kind]++
  return out
}

/** "3 e-mails · 5 usernames · 1 phone", without the kinds that are absent. */
export function describeKinds(c: Record<LoginKind, number>): string {
  const parts: string[] = []
  if (c.email) parts.push(`${c.email} e-mail${c.email === 1 ? '' : 's'}`)
  if (c.username) parts.push(`${c.username} username${c.username === 1 ? '' : 's'}`)
  if (c.phone) parts.push(`${c.phone} phone${c.phone === 1 ? '' : 's'}`)
  return parts.join(' · ')
}

/** Auto: an e-mail login looks for the username that goes with it, any other login for an e-mail address. */
export function autoWant(kind: LoginKind): WantedLogin {
  return kind === 'email' ? 'username' : 'email'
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
export function accountPasswordFor(entries: LoginEntry[], password: string): string {
  return entries.length === 1 ? password : ''
}

export interface AssociateOptions {
  want: WantChoice
  /** Already cleaned (cleanSite); '' for none. */
  site: string
  password: string
  /** The imported window as UTC instants, or null for an open end. */
  after: string | null
  before: string | null
  /** Also look for changed forms of the passwords (the overview of one login asks, a list does not). */
  variants?: boolean
}

export function buildAssociateBody(entries: LoginEntry[], o: AssociateOptions): Record<string, unknown> {
  return {
    items: entries.map(e => {
      // The password written after the login wins over the one of the Options field.
      const password = e.password || o.password
      return {
        login: e.login,
        want: o.want === 'auto' ? autoWant(e.kind) : o.want,
        ...(o.site ? { site: o.site } : {}),
        ...(password ? { password } : {}),
        ...(o.variants ? { variants: true } : {}),
      }
    }),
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

/** The answers worth keeping after an interrupted run: the failed ones are dropped, so a second run replaces them. */
export function keepAnswered(rows: LinkedRow[]): LinkedRow[] {
  return rows.filter(r => !('failed' in r))
}

/** The logins of the list that have no good answer yet: the ones that failed and the ones never reached (after a Stop, or the laptop suspending). */
export function remainingEntries(entries: LoginEntry[], rows: LinkedRow[]): LoginEntry[] {
  const answered = new Set(keepAnswered(rows).map(r => loginKey(r.login)))
  return entries.filter(e => !answered.has(loginKey(e.login)))
}

export function filterCandidates(candidates: LinkedCandidate[], filter: ConfidenceFilter): LinkedCandidate[] {
  return filter === 'all' ? candidates : candidates.filter(c => c.confidence === filter)
}

/**
 * The candidates of one answer split for display: high and medium are shown, low ones are weak hints. The weak hints are folded behind a button only when
 * something stronger is shown (`collapsed`); when there is nothing else they are the answer and stay in view.
 */
export function splitHints(candidates: LinkedCandidate[]): { strong: LinkedCandidate[]; weak: LinkedCandidate[]; collapsed: boolean } {
  const strong = candidates.filter(c => c.confidence !== 'low')
  const weak = candidates.filter(c => c.confidence === 'low')
  return { strong, weak, collapsed: strong.length > 0 && weak.length > 0 }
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

/** A login of the run shows under a confidence filter when one of its candidates has that confidence. A failed login always shows, so a failure is never hidden. */
export function rowMatches(row: LinkedRow, filter: ConfidenceFilter): boolean {
  if ('failed' in row) return true
  return filter === 'all' || row.result.candidates.some(c => c.confidence === filter)
}

export interface RunSummary {
  /** Logins with an answer. */
  answered: number
  /** Answered logins with at least one candidate. */
  withLinks: number
  /** Answered logins with none. */
  none: number
  failed: number
}

/** The run in three numbers for the line above the results: how many had linked logins, how many had none, how many failed. */
export function summarizeRun(rows: LinkedRow[]): RunSummary {
  const out: RunSummary = { answered: 0, withLinks: 0, none: 0, failed: 0 }
  for (const row of rows) {
    if ('failed' in row) {
      out.failed++
      continue
    }
    out.answered++
    if (row.result.candidates.length > 0) out.withLinks++
    else out.none++
  }
  return out
}

const CSV_HEADER = 'login,want,anchored,too_common,candidate,confidence,evidence,error,sites,passwords,sharing_logins,people,variants,reason'

/** The answers as a file, what the confidence chips show: a line per candidate, one for a login left with none, one for a login that failed. */
export function linkedCsv(rows: LinkedRow[], filter: ConfidenceFilter): string {
  const lines: string[] = []
  for (const row of rows) {
    if ('failed' in row) {
      lines.push([csvCell(row.login), '', '', '', '', '', '', csvCell(row.failed), '', '', '', '', '', ''].join(','))
      continue
    }
    const r = row.result
    const head = [csvCell(r.login), r.want, String(r.anchored), String(r.too_common)]
    const error = csvCell(r.errors.join('; '))
    const shown = filterCandidates(r.candidates, filter)
    if (shown.length === 0) {
      lines.push([...head, csvCell(''), '', csvCell(''), error, '', '', '', '', '', csvCell('')].join(','))
    } else {
      for (const c of shown) {
        const o = c.overlap
        const numbers = o ? [o.sites, o.passwords, o.sharers < 99 ? o.sharers : '', o.people < 99 ? o.people : '', o.variants ?? 0] : ['', '', '', '', '']
        lines.push([...head, csvCell(c.login), c.confidence, csvCell(evidenceWithAliases(c)), error, ...numbers, csvCell(c.reason ?? '')].join(','))
      }
    }
  }
  return [CSV_HEADER, ...lines].join('\n')
}

/** 'YYYY-MM-DD HH:MM:SS' as its day; a dash for nothing. */
export function formatDay(ts: string | null): string {
  return ts ? ts.slice(0, 10) : '—'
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
