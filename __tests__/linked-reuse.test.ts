import { describe, test, expect } from 'vitest'
import { ASSOCIATE_LIMITS } from '@/lib/login-association'
import { REUSE_LIMITS, addedSites, linkedLevelOf, overviewCsv, overviewTiles, reusablePasswords, summarizeReuse } from '@/lib/linked-reuse'
import type { AssociateResultJson, CountedLoginJson, CountedPasswordJson } from '@/lib/linked-input'

const pw = (password: string, sites: number, rows = sites): CountedPasswordJson => ({ password, sites, rows, domains: ['a.test'] })

describe('reusablePasswords', () => {
  test('keeps the passwords long enough to be evidence, in the order given, at most five', () => {
    const list = [pw('short', 9), pw('longpass1', 8), pw('longpass2', 7), pw('longpass3', 6), pw('longpass4', 5), pw('longpass5', 4), pw('longpass6', 3)]
    expect(reusablePasswords(list)).toEqual(['longpass1', 'longpass2', 'longpass3', 'longpass4', 'longpass5'])
    expect(reusablePasswords([])).toEqual([])
  })

  test('a password written after the login is checked first, even when the table holds none for it, and never twice; a short one is not evidence', () => {
    const list = [pw('longpass1', 3), pw('longpass2', 2)]
    expect(reusablePasswords(list, 'GivenPass1')).toEqual(['GivenPass1', 'longpass1', 'longpass2'])
    expect(reusablePasswords(list, 'longpass2')).toEqual(['longpass1', 'longpass2'])
    expect(reusablePasswords([], 'GivenPass1')).toEqual(['GivenPass1'])
    expect(reusablePasswords(list, 'short')).toEqual(['longpass1', 'longpass2'])
    expect(reusablePasswords([pw('p1aaaaaa', 5), pw('p2aaaaaa', 4), pw('p3aaaaaa', 3), pw('p4aaaaaa', 2), pw('p5aaaaaa', 1)], 'GivenPass1')).toHaveLength(5)
  })

  test('the minimum length is the one the association uses', () => {
    expect(REUSE_LIMITS.minPasswordLength).toBe(ASSOCIATE_LIMITS.minReusePasswordLength)
  })
})

describe('summarizeReuse', () => {
  const rows = [
    { login: 'alice_w', login_type: 'username', sites: 3, domains: ['a.test'], rows: 3 },
    { login: 'alice@mail.test', login_type: 'email', sites: 1, domains: ['a.test'], rows: 1 },
  ]

  test('lists the other logins that share the password, never the login itself (ignoring ASCII case)', () => {
    const g = summarizeReuse('ALICE_W', 'longpass1', rows, false, false)
    expect(g).toEqual({ password: 'longpass1', tooMany: false, sharers: [{ login: 'alice@mail.test', loginType: 'email', sites: 1 }] })
  })

  test('more sharers than the lookup returned, or a partial scan, means too many to be evidence of one account', () => {
    expect(summarizeReuse('alice_w', 'longpass1', rows, true, false).tooMany).toBe(true)
    expect(summarizeReuse('alice_w', 'longpass1', rows, false, true).tooMany).toBe(true)
  })
})

describe('overviewCsv', () => {
  const counted: CountedLoginJson = {
    success: true, kind: 'login', login: 'alice_w', capped: false, rows: 6, sites: 2, passwords: 1,
    first_at: '2026-01-02 00:00:00', last_at: '2026-06-06 00:00:00',
    top_sites: [{ domain: 'a.test', rows: 2, login_types: ['username'], passwords: 1, first_at: '2026-01-02 00:00:00', last_at: '2026-03-04 00:00:00' }],
    password_list: [{ password: '=pw,1', sites: 2, rows: 6, domains: ['a.test', 'b.test'] }],
  }
  const linked: AssociateResultJson = {
    login: 'alice_w', want: 'email', anchored: true, too_common: false, login_sites: ['a.test'], candidates_total: 1,
    candidates: [{ login: 'alice@mail.test', confidence: 'high', evidence: 'same password, "quoted"' }], errors: [],
  }

  test('one labelled block per section, every row marked counted or inferred, the header first', () => {
    const lines = overviewCsv(counted, linked, [
      { password: 'longpass1', tooMany: false, sharers: [{ login: 'bob', loginType: 'username', sites: 2 }] },
    ]).split('\n')
    expect(lines[0]).toBe('group,section,item,value,detail')
    expect(lines).toContain('counted,exposure,rows,6,')
    expect(lines).toContain('counted,exposure,sites,2,')
    expect(lines).toContain('counted,exposure,capped,false,')
    expect(lines).toContain('counted,exposure,first_imported,2026-01-02,')
    expect(lines).toContain('counted,site,"a.test",2,"username; 1 passwords; last imported 2026-03-04"')
    expect(lines).toContain('inferred,linked,"alice@mail.test",high,"same password, ""quoted"""')
    expect(lines).toContain('inferred,reuse,"bob","longpass1","username; 2 sites"')
  })

  test('a password or login that starts like a spreadsheet formula is guarded', () => {
    const csv = overviewCsv(counted, null, null)
    expect(csv).toContain(`counted,password,"'=pw,1",2,"6 rows; a.test, b.test"`)
  })

  test('a section that is not loaded is simply absent', () => {
    const csv = overviewCsv(null, null, null)
    expect(csv.split('\n')).toEqual(['group,section,item,value,detail'])
  })

  test('a too-many reuse group says so instead of listing logins', () => {
    const csv = overviewCsv(null, null, [{ password: 'longpass1', tooMany: true, sharers: [] }])
    expect(csv).toContain('inferred,reuse,"","longpass1","shared by more than 25 logins: not evidence of one account"')
  })
})

describe('overviewTiles', () => {
  const counted = (over: Partial<CountedLoginJson> = {}): CountedLoginJson => ({
    success: true, kind: 'login', login: 'alice_w', capped: false, rows: 6, sites: 2, passwords: 1, first_at: null, last_at: '2026-11-20T10:00:00', top_sites: [], password_list: [], ...over,
  })
  const cand = (login: string, confidence: 'high' | 'medium' | 'low') => ({ login, confidence, evidence: '' })
  const linked = (candidates: ReturnType<typeof cand>[], over: Partial<AssociateResultJson> = {}): AssociateResultJson => ({
    login: 'alice_w', want: 'email', anchored: false, too_common: false, login_sites: [], candidates_total: candidates.length, candidates, errors: [], ...over,
  })

  test('a section that is not loaded is null, never "none"', () => {
    expect(overviewTiles(null, null, null)).toEqual({ linked: null, sites: null, passwords: null })
  })

  test('sites: the count as the number, the rows and the last import as the line, "at least" when the count stopped at the cap, and a login the table lacks', () => {
    expect(overviewTiles(counted(), null, null).sites).toEqual({ value: '2', unit: 'sites', note: '6 rows, last imported 2026-11-20' })
    expect(overviewTiles(counted({ rows: 1, sites: 1 }), null, null).sites).toEqual({ value: '1', unit: 'site', note: '1 row, last imported 2026-11-20' })
    expect(overviewTiles(counted({ capped: true, rows: 1200, sites: 300 }), null, null).sites).toEqual({ value: 'at least 300', unit: 'sites', note: 'at least 1,200 rows, last imported 2026-11-20' })
    expect(overviewTiles(counted({ rows: 0, sites: 0, last_at: null }), null, null).sites).toEqual({ value: '0', unit: 'sites', note: 'Not in the table' })
  })

  test('linked logins: how many, how sure, and why there are none', () => {
    expect(overviewTiles(null, linked([]), null).linked).toEqual({ value: '0', unit: 'linked logins', note: 'None found' })
    expect(overviewTiles(null, linked([], { too_common: true }), null).linked).toEqual({ value: '—', unit: 'linked logins', note: 'Too common to link' })
    const three = [cand('a@x.test', 'high'), cand('b@x.test', 'low'), cand('c@x.test', 'low')]
    expect(overviewTiles(null, linked(three), null).linked).toEqual({ value: '3', unit: 'linked logins', note: '1 high, 2 low' })
    expect(overviewTiles(null, linked([cand('b@x.test', 'medium')]), null).linked).toEqual({ value: '1', unit: 'linked login', note: '1 medium' })
  })

  test('linked logins: the sites the links add are said when there are some, and only then', () => {
    const two = [cand('a@x.test', 'high'), cand('b@x.test', 'high')]
    expect(overviewTiles(null, linked(two), null, 4).linked?.note).toBe('2 high, adds 4 sites')
    expect(overviewTiles(null, linked([cand('a@x.test', 'high')]), null, 1).linked?.note).toBe('1 high, adds 1 site')
    expect(overviewTiles(null, linked(two), null, 0).linked?.note).toBe('2 high')
    expect(overviewTiles(null, linked(two), null, null).linked?.note).toBe('2 high')
  })

  test('linked logins: more found than listed says so, and counts the levels of what is listed', () => {
    expect(overviewTiles(null, linked([cand('a@x.test', 'high')], { candidates_total: 40 }), null).linked).toEqual({ value: '40', unit: 'linked logins', note: 'strongest 1 listed: 1 high' })
  })

  test('passwords: the count, and who else uses them (the other logins counted once across passwords, a floor when a password is too wide)', () => {
    const bob = { login: 'bob', loginType: 'username', sites: 1 }
    expect(overviewTiles(counted({ passwords: 2 }), null, null).passwords).toEqual({ value: '2', unit: 'passwords', note: null })
    expect(overviewTiles(counted({ passwords: 1 }), null, []).passwords).toEqual({ value: '1', unit: 'password', note: 'No password to check' })
    expect(overviewTiles(counted({ passwords: 2 }), null, [{ password: 'p1', tooMany: false, sharers: [] }]).passwords?.note).toBe('No other login uses them')
    expect(overviewTiles(counted({ passwords: 1 }), null, [{ password: 'p1', tooMany: false, sharers: [] }]).passwords?.note).toBe('No other login uses it')
    expect(overviewTiles(counted(), null, [{ password: 'p1', tooMany: true, sharers: [] }]).passwords?.note).toBe('Shared too widely to say')
    expect(overviewTiles(counted({ passwords: 2 }), null, [
      { password: 'p1', tooMany: false, sharers: [bob] },
      { password: 'p2', tooMany: false, sharers: [{ ...bob, login: 'BOB' }, { ...bob, login: 'carol' }] },
    ]).passwords?.note).toBe('2 other logins use them')
    expect(overviewTiles(counted({ passwords: 1 }), null, [{ password: 'p1', tooMany: false, sharers: [bob] }]).passwords?.note).toBe('1 other login uses it')
    expect(overviewTiles(counted({ passwords: 1 }), null, [{ password: 'p1', tooMany: true, sharers: [bob] }]).passwords?.note).toBe('at least 1 other login uses it')
  })
})

describe('addedSites: what a linked login shows that the login did not', () => {
  test('the sites of the linked login the login lacks, in the order given, each once, ignoring ASCII case and empty names', () => {
    expect(addedSites(['a.test', 'B.test'], ['b.test', 'c.test', 'C.TEST', '', 'd.test'])).toEqual(['c.test', 'd.test'])
  })

  test('nothing new, or nothing known, adds nothing', () => {
    expect(addedSites(['a.test'], ['a.test'])).toEqual([])
    expect(addedSites([], [])).toEqual([])
    expect(addedSites([], ['a.test'])).toEqual(['a.test'])
  })
})

describe('linkedLevelOf: a login that both sections name carries its confidence', () => {
  const cands = [{ login: 'Bob@Mail.test', confidence: 'medium' as const, evidence: '' }, { login: 'zed', confidence: 'low' as const, evidence: '' }]
  test('looks the login up ignoring ASCII case, and says nothing for one that is not a candidate', () => {
    expect(linkedLevelOf(cands, 'bob@mail.test')).toBe('medium')
    expect(linkedLevelOf(cands, 'ZED')).toBe('low')
    expect(linkedLevelOf(cands, 'carol')).toBeNull()
    expect(linkedLevelOf([], 'bob@mail.test')).toBeNull()
  })
})
