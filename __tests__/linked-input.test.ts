import { describe, test, expect } from 'vitest'
import { ASSOCIATE_LIMITS, PASSWORD_LOOKUP_LIMITS, parseAssociateItem, parsePasswordLookup } from '@/lib/login-association'
import {
  LINKED_MAX_LOGIN_LENGTH, LINKED_MAX_PER_LIST, LINKED_REQUEST_SIZE, PASSWORD_DEFAULT_LIMIT, PASSWORD_MAX_LENGTH, PASSWORD_MAX_LIMIT,
  accountPasswordFor, buildAssociateBody, buildPasswordBody, cleanSite, clampLimit, confidenceCounts, filterCandidates, findLinkedTarget,
  linkedCsv, parseLoginList, splitChunks,
  type AssociateResultJson, type LinkedRow,
} from '@/lib/linked-input'

const PW = 'Sup3rSecretPw'

const result = (login: string, candidates: AssociateResultJson['candidates'], extra: Partial<AssociateResultJson> = {}): LinkedRow => ({
  login,
  result: { login, want: 'email', anchored: false, too_common: false, login_sites: [], candidates_total: candidates.length, candidates, errors: [], ...extra },
})

describe('the limits agree with the server', () => {
  test('the page asks for what the library accepts', () => {
    expect(LINKED_REQUEST_SIZE).toBe(ASSOCIATE_LIMITS.maxItems)
    expect(LINKED_MAX_LOGIN_LENGTH).toBe(ASSOCIATE_LIMITS.maxLoginLength)
    expect(PASSWORD_MAX_LENGTH).toBe(ASSOCIATE_LIMITS.maxPasswordLength)
    expect(PASSWORD_MAX_LENGTH).toBe(PASSWORD_LOOKUP_LIMITS.maxPasswordLength)
    expect(PASSWORD_MAX_LIMIT).toBe(PASSWORD_LOOKUP_LIMITS.maxLimit)
    expect(PASSWORD_DEFAULT_LIMIT).toBe(PASSWORD_LOOKUP_LIMITS.defaultLimit)
    expect(LINKED_MAX_PER_LIST).toBe(200)
  })
})

describe('parseLoginList', () => {
  test('one login per line, comma or semicolon, trimmed, empty ones dropped, a repeat kept once', () => {
    const { logins, skipped } = parseLoginList('alice_w\n  bob@mail.test ,carol;\r\n\nalice_w\n')
    expect(logins).toEqual(['alice_w', 'bob@mail.test', 'carol'])
    expect(skipped).toBe(0)
  })

  test('zero-width characters that ride along on a paste are removed', () => {
    expect(parseLoginList('﻿alice_w​\n').logins).toEqual(['alice_w'])
  })

  test('a login that is too long or holds a control character is skipped and counted, not sent', () => {
    const long = 'x'.repeat(LINKED_MAX_LOGIN_LENGTH + 1)
    const { logins, skipped } = parseLoginList(`ok_one\n${long}\nwith\ttab\nok_two`)
    expect(logins).toEqual(['ok_one', 'ok_two'])
    expect(skipped).toBe(2)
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
    expect(accountPasswordFor(['alice_w'], PW)).toBe(PW)
    expect(accountPasswordFor(['alice_w', 'bob'], PW)).toBe('')
    expect(accountPasswordFor([], PW)).toBe('')
  })
})

describe('buildAssociateBody', () => {
  const base = { want: 'email' as const, site: '', password: '', after: null, before: null }

  test('one item per login, with only what was set', () => {
    expect(buildAssociateBody(['alice_w', 'bob'], base)).toEqual({ items: [{ login: 'alice_w', want: 'email' }, { login: 'bob', want: 'email' }] })
  })

  test('carries the site, the password and the window when they are set', () => {
    const body = buildAssociateBody(['alice_w'], { want: 'username', site: 'example-site.test', password: PW, after: '2026-11-01T00:00:00Z', before: '2026-11-08T00:00:00Z' })
    expect(body).toEqual({
      items: [{ login: 'alice_w', want: 'username', site: 'example-site.test', password: PW }],
      imported_after: '2026-11-01T00:00:00Z',
      imported_before: '2026-11-08T00:00:00Z',
    })
  })

  test('every item it builds is one the server accepts', () => {
    const body = buildAssociateBody(['alice_w'], { want: 'phone', site: 'example-site.test', password: PW, after: null, before: null })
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
      { login: 'alice@mail.test', confidence: 'high', evidence: 'same password, "quoted"' },
      { login: 'a.w@mail.test', confidence: 'low', evidence: 'handle alone' },
    ], { anchored: true }),
    result('=cmd|calc', []),
    { login: 'carol', failed: 'Lookup failed (500)' },
  ]

  test('one line per candidate, one line for a login with none, one for a failed login; the header first', () => {
    const lines = linkedCsv(rows, 'all').split('\n')
    expect(lines[0]).toBe('login,want,anchored,too_common,candidate,confidence,evidence,error')
    expect(lines).toHaveLength(5)
    expect(lines[1]).toBe('"alice_w",email,true,false,"alice@mail.test",high,"same password, ""quoted""",""')
    expect(lines[4]).toBe('"carol",,,,,,,"Lookup failed (500)"')
  })

  test('follows the confidence filter, and a login left with nothing still has its line', () => {
    // With `high`: alice_w keeps her one high candidate, the formula login keeps its empty line, carol keeps her failed line.
    const lines = linkedCsv(rows, 'high').split('\n')
    expect(lines).toHaveLength(4)
    expect(lines.filter(l => l.includes('a.w@mail.test'))).toHaveLength(0)
    expect(lines[1]).toBe('"alice_w",email,true,false,"alice@mail.test",high,"same password, ""quoted""",""')
    expect(lines[2]).toBe(`"'=cmd|calc",email,false,false,"",,"",""`)
  })

  test('a login that starts like a spreadsheet formula is guarded', () => {
    expect(linkedCsv(rows, 'all')).toContain(`"'=cmd|calc"`)
  })
})

describe('findLinkedTarget', () => {
  test('an e-mail login looks for its username, anything else for its e-mail address', () => {
    expect(findLinkedTarget({ login: 'alice@mail.test', login_type: 'email', sites: 2, domains: ['a.test', 'b.test'], rows: 2 }).want).toBe('username')
    expect(findLinkedTarget({ login: 'alice_w', login_type: 'username', sites: 2, domains: ['a.test', 'b.test'], rows: 2 }).want).toBe('email')
    expect(findLinkedTarget({ login: '+15550100', login_type: 'phone', sites: 1, domains: ['a.test'], rows: 1 }).want).toBe('email')
  })

  test('the site is set only when the login was seen on exactly one site', () => {
    expect(findLinkedTarget({ login: 'alice_w', login_type: 'username', sites: 1, domains: ['example-site.test'], rows: 1 }).site).toBe('example-site.test')
    expect(findLinkedTarget({ login: 'alice_w', login_type: 'username', sites: 7, domains: ['a.test', 'b.test', 'c.test', 'd.test', 'e.test'], rows: 9 }).site).toBe('')
  })
})
