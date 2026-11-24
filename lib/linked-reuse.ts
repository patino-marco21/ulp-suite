/**
 * The inferred group of the Linked Logins overview (design: docs/superpowers/specs/2026-11-24-linked-logins-page-design.md): which of a login's passwords are
 * worth checking for reuse, what the other logins that share them look like, and the overview as a CSV with every row marked counted or inferred.
 * Pure strings and numbers, no imports that reach the server: the card (a client component) and the tests share it.
 *
 * Reuse is the association's own signal (S2 in lib/login-association.ts): a password shared by few logins ties them to one account, a password shared by
 * many tells nothing. The card asks the password lookup for at most 25 sharers of each of up to five passwords; more than that is "too many to be evidence".
 */

import { csvCell } from '@/lib/csv-safe'
import { formatDay, loginKey, type AssociateResultJson, type CountedLoginJson, type CountedPasswordJson, type PasswordRowJson } from '@/lib/linked-input'

export const REUSE_LIMITS = {
  /** Passwords of one login checked for sharers (the ones used on the most sites first). */
  maxPasswords: 5,
  /** A shorter password is never evidence across sites (ASSOCIATE_LIMITS.minReusePasswordLength). */
  minPasswordLength: 8,
  /** Sharers asked for per password; one more than this means too many. */
  sharersShown: 25,
} as const

/** The passwords of a counted login that are long enough to be evidence, in the order given (the most sites first), at most five. */
export function reusablePasswords(list: CountedPasswordJson[]): string[] {
  return list
    .filter(p => p.password.length >= REUSE_LIMITS.minPasswordLength)
    .slice(0, REUSE_LIMITS.maxPasswords)
    .map(p => p.password)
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
    for (const c of linked.candidates) lines.push(`inferred,linked,${csvCell(c.login)},${c.confidence},${csvCell(c.evidence)}`)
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
