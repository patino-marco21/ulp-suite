import { describe, test, expect } from 'vitest'
import { ASSOCIATE_LIMITS, PASSWORD_LOOKUP_LIMITS, parseAssociateItem, parsePasswordLookup } from '@/lib/login-association'
import {
  LINKED_MAX_LOGIN_LENGTH, LINKED_MAX_PER_LIST, LINKED_MIN_EVIDENCE_PASSWORD, LINKED_REQUEST_SIZE, PASSWORD_DEFAULT_LIMIT, PASSWORD_MAX_LENGTH, PASSWORD_MAX_LIMIT,
  accountPasswordFor, autoWant, buildAssociateBody, buildPasswordBody, classifyLogin, cleanPhone, cleanSite, clampLimit, confidenceCounts,
  describeKinds, filterCandidates, findLinkedTarget, formatDay, keepAnswered, kindCounts, linkedCsv, loginKey, parseInputList,
  passwordCounts, remainingEntries, rowMatches, splitChunks, splitHints, summarizeRun,
  type AssociateResultJson, type LinkedRow, type LoginEntry,
} from '@/lib/linked-input'

const PW = 'Sup3rSecretPw'

const result = (login: string, candidates: AssociateResultJson['candidates'], extra: Partial<AssociateResultJson> = {}): LinkedRow => ({
  login,
  result: { login, want: 'email', anchored: false, too_common: false, login_sites: [], candidates_total: candidates.length, candidates, errors: [], ...extra },
})
const entry = (login: string, kind: LoginEntry['kind'] = 'username'): LoginEntry => ({ login, kind })

describe('the limits agree with the server', () => {
  test('the page asks for what the library accepts', () => {
    expect(LINKED_REQUEST_SIZE).toBe(ASSOCIATE_LIMITS.maxItems)
    expect(LINKED_MAX_LOGIN_LENGTH).toBe(ASSOCIATE_LIMITS.maxLoginLength)
    expect(PASSWORD_MAX_LENGTH).toBe(ASSOCIATE_LIMITS.maxPasswordLength)
    expect(PASSWORD_MAX_LENGTH).toBe(PASSWORD_LOOKUP_LIMITS.maxPasswordLength)
    expect(PASSWORD_MAX_LIMIT).toBe(PASSWORD_LOOKUP_LIMITS.maxLimit)
    expect(PASSWORD_DEFAULT_LIMIT).toBe(PASSWORD_LOOKUP_LIMITS.defaultLimit)
    expect(LINKED_MIN_EVIDENCE_PASSWORD).toBe(ASSOCIATE_LIMITS.minReusePasswordLength)
    expect(LINKED_MAX_PER_LIST).toBe(200)
  })
})

describe('classifyLogin and cleanPhone', () => {
  test.each([
    ['alice@mail.test', 'email'],
    ['alice_w', 'username'],
    ['john.smith', 'username'],
    ['+1 (555) 010-0100', 'phone'],
    ['555-010-0100', 'phone'],
    ['00155501000', 'phone'],
    ['12345', 'username'],
  ])('%j is a %s', (login, kind) => {
    expect(classifyLogin(login)).toBe(kind)
  })

  test('a phone is cleaned of spaces, dashes, dots and brackets, keeping the digits and a leading +', () => {
    expect(cleanPhone('+1 (555) 010-0100')).toBe('+15550100100')
    expect(cleanPhone('555.010.0100')).toBe('5550100100')
    expect(cleanPhone('00155501000')).toBe('00155501000')
  })
})

describe('parseInputList', () => {
  test('one login per line, trimmed, empty ones dropped, a repeat (ignoring ASCII case) kept once', () => {
    const { entries, skipped, skippedSites } = parseInputList('alice_w\n  bob@mail.test \n\nALICE_W\ncarol\n')
    expect(entries).toEqual([entry('alice_w'), entry('bob@mail.test', 'email'), entry('carol')])
    expect(skipped).toBe(0)
    expect(skippedSites).toEqual([])
  })

  test('commas and semicolons separate logins on one line, unless the line carries a password after a colon', () => {
    expect(parseInputList('alice_w, bob; carol').entries.map(e => e.login)).toEqual(['alice_w', 'bob', 'carol'])
    expect(parseInputList('alice_w:pa,ss').entries.map(e => e.login)).toEqual(['alice_w'])
  })

  test('mailto:, <angle brackets> and quotes are removed', () => {
    expect(parseInputList('mailto:alice@mail.test\n<bob@mail.test>\n"carol@mail.test"').entries.map(e => e.login)).toEqual([
      'alice@mail.test', 'bob@mail.test', 'carol@mail.test',
    ])
  })

  test('a password after a colon stays with its login, for that login only', () => {
    const { entries } = parseInputList(`alice@mail.test:${PW}\nalice_w:${PW}\nbob`)
    expect(entries).toEqual([
      { login: 'alice@mail.test', kind: 'email', password: PW },
      { login: 'alice_w', kind: 'username', password: PW },
      entry('bob'),
    ])
    expect(entries[2]).not.toHaveProperty('password')
  })

  test('the first colon splits: a password may hold colons, commas and spaces inside; a space after the colon or a colon with nothing after it is no password', () => {
    expect(parseInputList('alice_w:pa:ss,w ord').entries).toEqual([{ login: 'alice_w', kind: 'username', password: 'pa:ss,w ord' }])
    expect(parseInputList('alice_w: Spaced-Pw1').entries).toEqual([{ login: 'alice_w', kind: 'username', password: 'Spaced-Pw1' }])
    expect(parseInputList('alice_w:\nbob:   ').entries).toEqual([entry('alice_w'), entry('bob')])
  })

  test('mailto:, <angle brackets> and quotes around the login still come off when a password follows; a phone keeps its cleaned digits', () => {
    expect(parseInputList(`mailto:alice@mail.test:${PW}\n<bob@mail.test>:${PW}\n+1 (555) 010-0100:${PW}`).entries).toEqual([
      { login: 'alice@mail.test', kind: 'email', password: PW },
      { login: 'bob@mail.test', kind: 'email', password: PW },
      { login: '+15550100100', kind: 'phone', password: PW },
    ])
  })

  test('a repeated login keeps one entry, and a copy that has a password lends it to the first copy that has none', () => {
    expect(parseInputList(`alice_w\nALICE_W:${PW}\nalice_w:Other-Pw-99`).entries).toEqual([{ login: 'alice_w', kind: 'username', password: PW }])
  })

  test('a password the server would refuse (too long, or with a control character) skips its line, counted like any odd line', () => {
    const { entries, skipped } = parseInputList(`alice_w:${'x'.repeat(LINKED_MAX_LOGIN_LENGTH + 1)}\nbob:ta\tb\ncarol:${PW}`)
    expect(entries.map(e => e.login)).toEqual(['carol'])
    expect(skipped).toBe(2)
  })

  test('a line that is a URL with credentials in it is still only a site, never a login with a password', () => {
    const { entries, skippedSites } = parseInputList(`https://corp.example/login:alice_w:${PW}`)
    expect(entries).toEqual([])
    expect(skippedSites).toHaveLength(1)
  })

  test('passwordCounts: how many logins came with a password and how many of those are too short to be evidence', () => {
    const { entries } = parseInputList(`alice_w:${PW}\nbob:short\ncarol`)
    expect(passwordCounts(entries)).toEqual({ given: 2, tooShort: 1 })
    expect(passwordCounts([])).toEqual({ given: 0, tooShort: 0 })
  })

  test('phones are recognized and cleaned', () => {
    expect(parseInputList('+1 (555) 010-0100\n555-010-0100').entries).toEqual([entry('+15550100100', 'phone'), entry('5550100100', 'phone')])
  })

  test('a line that is only a site or a URL is skipped and listed; a dotted username is not a site', () => {
    const { entries, skippedSites } = parseInputList('https://www.corp.example/login\nwww.corp.example\ncorp.example/login\njohn.smith')
    expect(entries).toEqual([entry('john.smith')])
    expect(skippedSites).toEqual(['https://www.corp.example/login', 'www.corp.example', 'corp.example/login'])
  })

  test('zero-width characters that ride along on a paste are removed', () => {
    expect(parseInputList('﻿alice_w​\n').entries).toEqual([entry('alice_w')])
  })

  test('a login that is too long or holds a control character is skipped and counted, not sent', () => {
    const long = 'x'.repeat(LINKED_MAX_LOGIN_LENGTH + 1)
    const { entries, skipped } = parseInputList(`ok_one\n${long}\nwith\ttab\nok_two`)
    expect(entries.map(e => e.login)).toEqual(['ok_one', 'ok_two'])
    expect(skipped).toBe(2)
  })
})

describe('kinds, Auto and the rest of a run', () => {
  const entries = [entry('alice@mail.test', 'email'), entry('bob'), entry('carol'), entry('+15550100100', 'phone')]

  test('counts and describes what was recognized', () => {
    const c = kindCounts(entries)
    expect(c).toEqual({ email: 1, username: 2, phone: 1 })
    expect(describeKinds(c)).toBe('1 e-mail · 2 usernames · 1 phone')
    expect(describeKinds({ email: 0, username: 0, phone: 0 })).toBe('')
  })

  test('Auto looks for the username of an e-mail login and for an e-mail address for anything else', () => {
    expect(autoWant('email')).toBe('username')
    expect(autoWant('username')).toBe('email')
    expect(autoWant('phone')).toBe('email')
  })

  test('the rest of a run is every login without a good answer: failed ones and ones never reached', () => {
    const rows: LinkedRow[] = [result('alice@mail.test', []), { login: 'bob', failed: 'Lookup failed (500)' }]
    expect(remainingEntries(entries, rows).map(e => e.login)).toEqual(['bob', 'carol', '+15550100100'])
    expect(keepAnswered(rows).map(r => r.login)).toEqual(['alice@mail.test'])
    expect(remainingEntries(entries, [result('ALICE@mail.test', [])]).map(e => e.login)).not.toContain('alice@mail.test')
  })

  test('loginKey folds ASCII case only', () => {
    expect(loginKey('Alice@Mail.TEST')).toBe('alice@mail.test')
    expect(loginKey('ÉLISE')).toBe('Élise')
  })
})

describe('splitChunks', () => {
  test('cuts a list into requests of the size given, the last one shorter', () => {
    expect(splitChunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(splitChunks([], 10)).toEqual([])
  })
})

describe('cleanSite', () => {
  test.each([
    ['', ''],
    ['  Example-Site.TEST ', 'example-site.test'],
    ['https://www.example-site.test/login?x=1', 'example-site.test'],
    ['example-site.test:8443', 'example-site.test'],
  ])('%j becomes %j', (raw, site) => {
    expect(cleanSite(raw)).toEqual({ ok: true, site })
  })

  test('something that is not a host is refused', () => {
    expect(cleanSite('not a host')).toEqual({ ok: false })
    expect(cleanSite('a@b.test')).toEqual({ ok: false })
  })
})

describe('accountPasswordFor', () => {
  test('the account password goes with a run of exactly one login, never with a list', () => {
    expect(accountPasswordFor([entry('alice_w')], PW)).toBe(PW)
    expect(accountPasswordFor([entry('alice_w'), entry('bob')], PW)).toBe('')
    expect(accountPasswordFor([], PW)).toBe('')
  })
})

describe('buildAssociateBody', () => {
  const base = { want: 'email' as const, site: '', password: '', after: null, before: null }

  test('one item per login, with only what was set', () => {
    expect(buildAssociateBody([entry('alice_w'), entry('bob')], base)).toEqual({ items: [{ login: 'alice_w', want: 'email' }, { login: 'bob', want: 'email' }] })
  })

  test('asks for the changed forms of the passwords only when told to (the overview of one login does, a list does not)', () => {
    expect(buildAssociateBody([entry('alice_w')], { ...base, variants: true }).items).toEqual([{ login: 'alice_w', want: 'email', variants: true }])
    expect(buildAssociateBody([entry('alice_w')], base).items).toEqual([{ login: 'alice_w', want: 'email' }])
  })

  test('Auto asks per login: the username of an e-mail login, an e-mail address for any other', () => {
    const body = buildAssociateBody([entry('alice@mail.test', 'email'), entry('bob'), entry('+15550100100', 'phone')], { ...base, want: 'auto' })
    expect(body.items).toEqual([
      { login: 'alice@mail.test', want: 'username' },
      { login: 'bob', want: 'email' },
      { login: '+15550100100', want: 'email' },
    ])
  })

  test('carries the site, the password and the window when they are set', () => {
    const body = buildAssociateBody([entry('alice_w')], { want: 'username', site: 'example-site.test', password: PW, after: '2026-11-01T00:00:00Z', before: '2026-11-08T00:00:00Z' })
    expect(body).toEqual({
      items: [{ login: 'alice_w', want: 'username', site: 'example-site.test', password: PW }],
      imported_after: '2026-11-01T00:00:00Z',
      imported_before: '2026-11-08T00:00:00Z',
    })
  })

  test("a login's own password goes with that login only and wins over the one of the Options field", () => {
    const body = buildAssociateBody([{ login: 'alice_w', kind: 'username', password: PW }, entry('bob')], { ...base, want: 'auto', password: 'Options-Pw-11' })
    expect(body.items).toEqual([
      { login: 'alice_w', want: 'email', password: PW },
      { login: 'bob', want: 'email', password: 'Options-Pw-11' },
    ])
    expect((buildAssociateBody([{ login: 'alice_w', kind: 'username', password: PW }, entry('bob')], { ...base, want: 'auto' }).items as unknown[])[1]).not.toHaveProperty('password')
  })

  test('every item it builds is one the server accepts, with or without its own password', () => {
    const body2 = buildAssociateBody([{ login: 'alice_w', kind: 'username', password: PW }, entry('bob')], { ...base, want: 'auto' })
    for (const item of body2.items as unknown[]) expect(parseAssociateItem(item).ok).toBe(true)
  })

  test('every item it builds is one the server accepts', () => {
    const body = buildAssociateBody([entry('alice@mail.test', 'email'), entry('+15550100100', 'phone')], { want: 'auto', site: 'example-site.test', password: PW, after: null, before: null })
    for (const item of body.items as unknown[]) expect(parseAssociateItem(item).ok).toBe(true)
  })
})

describe('buildPasswordBody and clampLimit', () => {
  test('sends the password in the body with the type, the limit and only the optional parts that are set', () => {
    expect(buildPasswordBody({ password: PW, type: 'email', limit: 100, domain: '', after: null, before: null })).toEqual({ password: PW, type: 'email', limit: 100 })
    expect(buildPasswordBody({ password: PW, type: 'any', limit: 5, domain: 'example-site.test', after: '2026-11-01T00:00:00Z', before: null })).toEqual({
      password: PW, type: 'any', limit: 5, domain: 'example-site.test', imported_after: '2026-11-01T00:00:00Z',
    })
  })

  test('the body it builds is one the server accepts', () => {
    const body = buildPasswordBody({ password: PW, type: 'username', limit: 1000, domain: 'example-site.test', after: null, before: null })
    expect(parsePasswordLookup(body).ok).toBe(true)
  })

  test('the limit field is kept inside 1..1000 and falls back to the default', () => {
    expect(clampLimit('')).toBe(PASSWORD_DEFAULT_LIMIT)
    expect(clampLimit('abc')).toBe(PASSWORD_DEFAULT_LIMIT)
    expect(clampLimit('0')).toBe(PASSWORD_DEFAULT_LIMIT)
    expect(clampLimit('250.9')).toBe(250)
    expect(clampLimit('5000')).toBe(PASSWORD_MAX_LIMIT)
  })
})

describe('confidence filter', () => {
  const rows: LinkedRow[] = [
    result('alice_w', [
      { login: 'alice@mail.test', confidence: 'high', evidence: 'same password as the username on example-site.test' },
      { login: 'a.w@mail.test', confidence: 'low', evidence: 'the handle alone' },
    ]),
    result('bob', []),
    { login: 'carol', failed: 'Unauthorized' },
  ]

  test('narrows candidates to one confidence, or leaves them all', () => {
    const cands = (rows[0] as { result: AssociateResultJson }).result.candidates
    expect(filterCandidates(cands, 'all')).toHaveLength(2)
    expect(filterCandidates(cands, 'high').map(c => c.login)).toEqual(['alice@mail.test'])
    expect(filterCandidates(cands, 'medium')).toEqual([])
  })

  test('counts the candidates of all the answers by confidence, skipping failed rows', () => {
    expect(confidenceCounts(rows)).toEqual({ all: 2, high: 1, medium: 0, low: 1 })
  })
})

describe('linkedCsv', () => {
  const rows: LinkedRow[] = [
    result('alice_w', [
      { login: 'alice@mail.test', confidence: 'high', evidence: 'same password, "quoted"', overlap: { sites: 12, passwords: 1, sharers: 4, people: 3, variants: 1 }, reason: '12 sites among 3 people' },
      { login: 'a.w@mail.test', confidence: 'low', evidence: 'handle alone' },
    ], { anchored: true }),
    result('=cmd|calc', []),
    { login: 'carol', failed: 'Lookup failed (500)' },
  ]

  test('one line per candidate, one line for a login with none, one for a failed login; the header first', () => {
    const lines = linkedCsv(rows, 'all').split('\n')
    expect(lines[0]).toBe('login,want,anchored,too_common,candidate,confidence,evidence,error,sites,passwords,sharing_logins,people,variants,reason')
    expect(lines).toHaveLength(5)
    expect(lines[1]).toBe('"alice_w",email,true,false,"alice@mail.test",high,"same password, ""quoted""","",12,1,4,3,1,"12 sites among 3 people"')
    expect(lines[2]).toBe('"alice_w",email,true,false,"a.w@mail.test",low,"handle alone","",,,,,,""')
    expect(lines[4]).toBe('"carol",,,,,,,"Lookup failed (500)",,,,,,')
  })

  test('follows the confidence filter, and a login left with nothing still has its line', () => {
    // With `high`: alice_w keeps her one high candidate, the formula login keeps its empty line, carol keeps her failed line.
    const lines = linkedCsv(rows, 'high').split('\n')
    expect(lines).toHaveLength(4)
    expect(lines.filter(l => l.includes('a.w@mail.test'))).toHaveLength(0)
    expect(lines[1]).toBe('"alice_w",email,true,false,"alice@mail.test",high,"same password, ""quoted""","",12,1,4,3,1,"12 sites among 3 people"')
    expect(lines[2]).toBe(`"'=cmd|calc",email,false,false,"",,"","",,,,,,""`)
  })

  test('a login that starts like a spreadsheet formula is guarded', () => {
    expect(linkedCsv(rows, 'all')).toContain(`"'=cmd|calc"`)
  })
})

describe('findLinkedTarget and formatDay', () => {
  test('an e-mail login looks for its username, anything else for its e-mail address', () => {
    expect(findLinkedTarget({ login: 'alice@mail.test', login_type: 'email', sites: 2, domains: ['a.test', 'b.test'], rows: 2 }).want).toBe('username')
    expect(findLinkedTarget({ login: 'alice_w', login_type: 'username', sites: 2, domains: ['a.test', 'b.test'], rows: 2 }).want).toBe('email')
    expect(findLinkedTarget({ login: '+15550100', login_type: 'phone', sites: 1, domains: ['a.test'], rows: 1 }).want).toBe('email')
  })

  test('the site is set only when the login was seen on exactly one site', () => {
    expect(findLinkedTarget({ login: 'alice_w', login_type: 'username', sites: 1, domains: ['example-site.test'], rows: 1 }).site).toBe('example-site.test')
    expect(findLinkedTarget({ login: 'alice_w', login_type: 'username', sites: 7, domains: ['a.test', 'b.test', 'c.test', 'd.test', 'e.test'], rows: 9 }).site).toBe('')
  })

  test('a timestamp is shown as its day, and nothing as a dash', () => {
    expect(formatDay('2026-11-02 10:12:13')).toBe('2026-11-02')
    expect(formatDay(null)).toBe('—')
    expect(formatDay('')).toBe('—')
  })
})

describe('rowMatches and summarizeRun', () => {
  const cand = (confidence: 'high' | 'medium' | 'low') => ({ login: `x-${confidence}@mail.test`, confidence, evidence: '' })
  const rows: LinkedRow[] = [
    result('a', [cand('high'), cand('low')]),
    result('b', [cand('medium')]),
    result('c', []),
    { login: 'd', failed: 'Lookup failed (500)' },
  ]

  test('under a confidence filter a login shows only when one of its candidates has that confidence, and a failure always shows', () => {
    const names = (f: 'all' | 'high' | 'medium' | 'low') => rows.filter(r => rowMatches(r, f)).map(r => r.login)
    expect(names('all')).toEqual(['a', 'b', 'c', 'd'])
    expect(names('high')).toEqual(['a', 'd'])
    expect(names('medium')).toEqual(['b', 'd'])
    expect(names('low')).toEqual(['a', 'd'])
  })

  test('the run in numbers: answered with links, answered with none, failed', () => {
    expect(summarizeRun(rows)).toEqual({ answered: 3, withLinks: 2, none: 1, failed: 1 })
    expect(summarizeRun([])).toEqual({ answered: 0, withLinks: 0, none: 0, failed: 0 })
  })
})

describe('splitHints: the weak hints go behind a button only when there is something stronger to show', () => {
  const c = (login: string, confidence: 'high' | 'medium' | 'low') => ({ login, confidence, evidence: 'e' })

  test('high and medium are shown, low ones are the weak hints, each keeping its order', () => {
    const r = splitHints([c('a', 'high'), c('b', 'low'), c('c', 'medium'), c('d', 'low')])
    expect(r.strong.map(x => x.login)).toEqual(['a', 'c'])
    expect(r.weak.map(x => x.login)).toEqual(['b', 'd'])
    expect(r.collapsed).toBe(true)
  })

  test('with only weak hints they are all there is: shown, not folded away', () => {
    const r = splitHints([c('a', 'low'), c('b', 'low')])
    expect(r.strong).toEqual([])
    expect(r.weak).toHaveLength(2)
    expect(r.collapsed).toBe(false)
  })

  test('nothing weak, or nothing at all, folds nothing', () => {
    expect(splitHints([c('a', 'high')])).toEqual({ strong: [c('a', 'high')], weak: [], collapsed: false })
    expect(splitHints([])).toEqual({ strong: [], weak: [], collapsed: false })
  })
})
