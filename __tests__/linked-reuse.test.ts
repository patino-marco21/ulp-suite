import { describe, test, expect } from 'vitest'
import { ASSOCIATE_LIMITS } from '@/lib/login-association'
import { REUSE_LIMITS, overviewCsv, reusablePasswords, summarizeReuse } from '@/lib/linked-reuse'
import type { AssociateResultJson, CountedLoginJson, CountedPasswordJson } from '@/lib/linked-input'

const pw = (password: string, sites: number, rows = sites): CountedPasswordJson => ({ password, sites, rows, domains: ['a.test'] })

describe('reusablePasswords', () => {
  test('keeps the passwords long enough to be evidence, in the order given, at most five', () => {
    const list = [pw('short', 9), pw('longpass1', 8), pw('longpass2', 7), pw('longpass3', 6), pw('longpass4', 5), pw('longpass5', 4), pw('longpass6', 3)]
    expect(reusablePasswords(list)).toEqual(['longpass1', 'longpass2', 'longpass3', 'longpass4', 'longpass5'])
    expect(reusablePasswords([])).toEqual([])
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
