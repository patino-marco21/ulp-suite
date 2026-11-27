/**
 * The inferred group of the Linked Logins overview (design: docs/superpowers/specs/2026-11-24-linked-logins-page-design.md): which of a login's passwords are
 * worth checking for reuse, what the other logins that share them look like, and the overview as a CSV with every row marked counted or inferred.
 * Pure strings and numbers, no imports that reach the server: the card (a client component) and the tests share it.
 *
 * Reuse is the association's own signal (S2 in lib/login-association.ts): a password shared by few logins ties them to one account, a password shared by
 * many tells nothing. The card asks the password lookup for at most 25 sharers of each of up to five passwords; more than that is "too many to be evidence".
 */

import { csvCell } from '@/lib/csv-safe'
import {
  evidenceWithAliases, formatDay, loginKey,
  type AssociateResultJson, type Confidence, type CountedLoginJson, type CountedPasswordJson, type LinkedCandidate, type PasswordRowJson,
} from '@/lib/linked-input'

export const REUSE_LIMITS = {
  /** Passwords of one login checked for sharers (the ones used on the most sites first). */
  maxPasswords: 5,
  /** A shorter password is never evidence across sites (ASSOCIATE_LIMITS.minReusePasswordLength). */
  minPasswordLength: 8,
  /** Sharers asked for per password; one more than this means too many. */
  sharersShown: 25,
} as const

/**
 * The passwords of a counted login that are long enough to be evidence, in the order given (the most sites first), at most five. A password written
 * after the login (`given`) is checked first, even when the table holds no password for the login: it is the one the person knows the account uses.
 */
export function reusablePasswords(list: CountedPasswordJson[], given = ''): string[] {
  const out = list.filter(p => p.password.length >= REUSE_LIMITS.minPasswordLength).map(p => p.password)
  if (given.length >= REUSE_LIMITS.minPasswordLength && !out.includes(given)) out.unshift(given)
  return out.slice(0, REUSE_LIMITS.maxPasswords)
}

export interface ReuseSharer {
  login: string
  loginType: string
  sites: number
}

export interface ReuseGroup {
  password: string
  /** Other logins that use the password (never the login itself). */
  sharers: ReuseSharer[]
  /** More sharers than were asked for, or a partial scan: too many to be evidence that they are one account. */
  tooMany: boolean
}

export function summarizeReuse(login: string, password: string, rows: PasswordRowJson[], hasMore: boolean, partial: boolean): ReuseGroup {
  const me = loginKey(login)
  return {
    password,
    tooMany: hasMore || partial,
    sharers: rows.filter(r => loginKey(r.login) !== me).map(r => ({ login: r.login, loginType: r.login_type, sites: r.sites })),
  }
}

/** The sites of a linked login that the login itself lacks: what the link adds to what is known. Compared ignoring ASCII case; empty names are no site. */
export function addedSites(mine: string[], theirs: string[]): string[] {
  const known = new Set(mine.map(loginKey))
  const out: string[] = []
  for (const site of theirs) {
    const key = loginKey(site)
    if (key === '' || known.has(key)) continue
    known.add(key)
    out.push(site)
  }
  return out
}

/** The confidence a login has among the candidates, or null when it is not one: the reuse list shows it beside a sharer that is also linked. */
export function linkedLevelOf(candidates: LinkedCandidate[], login: string): Confidence | null {
  const key = loginKey(login)
  return candidates.find(c => loginKey(c.login) === key)?.confidence ?? null
}

const CSV_HEADER = 'group,section,item,value,detail'

/** The overview as a file: a labelled block per section, every row marked `counted` or `inferred`. A section that is not loaded is absent. */
export function overviewCsv(counted: CountedLoginJson | null, linked: AssociateResultJson | null, reuse: ReuseGroup[] | null): string {
  const lines: string[] = []
  if (counted) {
    lines.push(
      `counted,exposure,rows,${counted.rows},`,
      `counted,exposure,sites,${counted.sites},`,
      `counted,exposure,passwords,${counted.passwords},`,
      `counted,exposure,capped,${counted.capped},`,
      `counted,exposure,first_imported,${formatDay(counted.first_at)},`,
      `counted,exposure,last_imported,${formatDay(counted.last_at)},`,
    )
    for (const s of counted.top_sites) {
      const detail = `${s.login_types.join(', ') || 'no type'}; ${s.passwords} passwords; last imported ${formatDay(s.last_at)}`
      lines.push(`counted,site,${csvCell(s.domain)},${s.rows},${csvCell(detail)}`)
    }
    for (const p of counted.password_list) {
      lines.push(`counted,password,${csvCell(p.password)},${p.sites},${csvCell(`${p.rows} rows; ${p.domains.join(', ')}`)}`)
    }
  }
  if (linked) {
    for (const c of linked.candidates) lines.push(`inferred,linked,${csvCell(c.login)},${c.confidence},${csvCell(evidenceWithAliases(c))}`)
  }
  if (reuse) {
    for (const g of reuse) {
      if (g.tooMany) {
        lines.push(`inferred,reuse,${csvCell('')},${csvCell(g.password)},${csvCell(`shared by more than ${REUSE_LIMITS.sharersShown} logins: not evidence of one account`)}`)
        continue
      }
      for (const s of g.sharers) {
        lines.push(`inferred,reuse,${csvCell(s.login)},${csvCell(g.password)},${csvCell(`${s.loginType || 'no type'}; ${s.sites} sites`)}`)
      }
    }
  }
  return [CSV_HEADER, ...lines].join('\n')
}

/** One answer tile of the overview: the number, what it counts, and one plain line. `note` is null while the part it needs is not loaded. */
export interface OverviewTile {
  value: string
  unit: string
  note: string | null
}

export interface OverviewTiles {
  /** The linked logins (a guess), or null while they are not looked up yet. */
  linked: OverviewTile | null
  /** The sites the table holds the login on (counted). */
  sites: OverviewTile | null
  /** The passwords it uses (counted), with who else uses them. */
  passwords: OverviewTile | null
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`
const unitOf = (n: number, one: string) => (n === 1 ? one : `${one}s`)

/**
 * The three tiles above the overview's sections: a number and a line you can read before opening anything. A part that is not loaded (or failed) is null, so
 * a tile never says "none" about something that was not checked.
 */
export function overviewTiles(
  counted: CountedLoginJson | null,
  linked: AssociateResultJson | null,
  reuse: ReuseGroup[] | null,
  /** How many sites the medium and high links add to what the login has; null while they are not counted. */
  added: number | null = null,
): OverviewTiles {
  let sites: OverviewTile | null = null
  let passwords: OverviewTile | null = null
  if (counted) {
    const atLeast = counted.capped ? 'at least ' : ''
    sites = {
      value: `${atLeast}${counted.sites.toLocaleString()}`,
      unit: unitOf(counted.sites, 'site'),
      note: counted.rows === 0 ? 'Not in the table' : `${atLeast}${plural(counted.rows, 'row')}, last imported ${formatDay(counted.last_at)}`,
    }
    passwords = { value: `${atLeast}${counted.passwords.toLocaleString()}`, unit: unitOf(counted.passwords, 'password'), note: null }
    if (reuse) {
      const them = counted.passwords === 1 ? 'it' : 'them'
      if (reuse.length === 0) passwords.note = 'No password to check'
      else {
        const others = new Set<string>()
        for (const g of reuse) for (const s of g.sharers) others.add(loginKey(s.login))
        if (others.size > 0) {
          // A password shared more widely than the lookup lists makes the number a floor.
          const floor = reuse.some(g => g.tooMany) ? 'at least ' : ''
          passwords.note = `${floor}${plural(others.size, 'other login')} ${others.size === 1 ? 'uses' : 'use'} ${them}`
        } else if (reuse.some(g => g.tooMany)) passwords.note = 'Shared too widely to say'
        else passwords.note = `No other login uses ${them}`
      }
    }
  }

  let linkedTile: OverviewTile | null = null
  if (linked) {
    if (linked.too_common) linkedTile = { value: '—', unit: 'linked logins', note: 'Too common to link' }
    else if (linked.candidates_total === 0) linkedTile = { value: '0', unit: 'linked logins', note: 'None found' }
    else {
      const levels = (['high', 'medium', 'low'] as const)
        .map(level => [level, linked.candidates.filter(c => c.confidence === level).length] as const)
        .filter(([, n]) => n > 0)
        .map(([level, n]) => `${n} ${level}`)
        .join(', ')
      const partial = linked.candidates_total > linked.candidates.length ? `strongest ${linked.candidates.length} listed: ` : ''
      linkedTile = {
        value: linked.candidates_total.toLocaleString(),
        unit: unitOf(linked.candidates_total, 'linked login'),
        note: `${partial}${levels}${added ? `, adds ${plural(added, 'site')}` : ''}`,
      }
    }
  }

  return { linked: linkedTile, sites, passwords }
}
