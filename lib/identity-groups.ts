/**
 * One person written several ways: `marialopez@one.example`, `marialopez@two.example`, `maria.lopez@three.example`, `marialopez27@one.example` and
 * `marialopes@one.example` are listed as ONE entry with the others beside it. Pure strings with no imports that reach the server: the association library
 * (server) and the overview (client) share it.
 *
 * Two logins are the same identity when their name parts match: the part before an `@`, lower-cased, with everything that is not a letter or a digit removed
 * and the number at the end taken off (a number at the end is a suffix: `lopez27`, `lopez09`), and the two are either equal or one letter apart in a long name.
 * A short name is never grouped (`john` at two providers is two people), and one name containing another is not the same name.
 */

/** A name part shorter than this is shared by too many people to say two logins are one person. */
const MIN_STEM = 6
/** One letter apart is allowed only in names at least this long. */
const MIN_STEM_FOR_TYPO = 8

/** The name of a login: before the `@`, lowercase letters and digits only, no number at the end. Empty when nothing is left. */
export function handleStem(login: string): string {
  const at = login.indexOf('@')
  const local = (at > 0 ? login.slice(0, at) : login).toLowerCase()
  return local.replace(/[^a-z0-9]/g, '').replace(/[0-9]+$/, '')
}

/** True when `a` and `b` differ by at most one inserted, removed or changed character. */
function oneApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  if (i === a.length && i === b.length) return true
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1)
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1)
}

function stemsMatch(x: string, y: string): boolean {
  if (x.length < MIN_STEM || y.length < MIN_STEM) return false
  return x === y || (Math.min(x.length, y.length) >= MIN_STEM_FOR_TYPO && oneApart(x, y))
}

export function sameIdentity(a: string, b: string): boolean {
  return stemsMatch(handleStem(a), handleStem(b))
}

/**
 * The items in groups of one identity: the first item of a group leads and the others follow in the order given, so a list sorted best first keeps its best
 * login as the lead. Items are compared inside buckets of the first three letters of their name, which keeps a long list quick (a typo in the first three
 * letters is the one case that is not grouped).
 */
export function groupLogins<T extends { login: string }>(items: T[]): Array<{ lead: T; others: T[] }> {
  const groups: Array<{ lead: T; others: T[]; stem: string }> = []
  const buckets = new Map<string, number[]>()
  for (const item of items) {
    const stem = handleStem(item.login)
    const key = stem.slice(0, 3)
    const candidates = stem.length >= MIN_STEM ? (buckets.get(key) ?? []) : []
    const found = candidates.find(i => stemsMatch(groups[i].stem, stem))
    if (found !== undefined) {
      groups[found].others.push(item)
      continue
    }
    groups.push({ lead: item, others: [], stem })
    if (stem.length >= MIN_STEM) buckets.set(key, [...(buckets.get(key) ?? []), groups.length - 1])
  }
  return groups.map(({ lead, others }) => ({ lead, others }))
}

/** How many different people the logins are: one per distinct login after the same name written several ways is counted once. */
export function countIdentities(logins: string[]): number {
  return groupLogins([...new Set(logins)].map(login => ({ login }))).length
}
