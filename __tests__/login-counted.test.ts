import { describe, test, expect } from 'vitest'
import {
  COUNTED_LIMITS, buildCountedLoginSql, buildPasswordSummarySql, countLogin, countPassword, summarizeCountedLogin,
} from '@/lib/login-counted'
import type { QueryRunner } from '@/lib/login-association'

const g = (domain: string, password: string, rows: number, first: string, last: string, type = 'username') => ({
  domain, password, rows: String(rows), first_at: first, last_at: last, login_type: type,
})

const GROUPS = [
  g('a.test', 'pw1', 2, '2026-01-02 00:00:00', '2026-03-04 00:00:00'),
  g('a.test', 'pw2', 1, '2026-02-01 00:00:00', '2026-02-01 00:00:00'),
  g('b.test', 'pw1', 4, '2026-05-05 00:00:00', '2026-06-06 00:00:00', 'email'),
  g('c.test', '', 3, '2026-07-07 00:00:00', '2026-07-07 00:00:00'),
]

describe('buildCountedLoginSql', () => {
  test('is one scan grouped by site and password, with the SQL LIMIT and the library settings', () => {
    const { sql, params } = buildCountedLoginSql('alice_w')
    expect(sql).toContain('GROUP BY domain, password LIMIT 500 SETTINGS')
    expect(sql).toContain('max_rows_to_group_by = 500')
    expect(sql).toContain("group_by_overflow_mode = 'break'")
    expect(sql).toContain('max_execution_time = 30')
    expect(sql).toContain('lower(email) = lower({n:String})')
    expect(sql).toContain('hasToken(email, {t0:String})')
    expect(params).toMatchObject({ n: 'alice_w', t0: 'alice', t1: 'w' })
  })

  test('a phone number is counted in every form it is stored in', () => {
    const { sql, params } = buildCountedLoginSql('+15550100777')
    expect(sql).toContain('lower(email) IN (lower({n:String}), lower({n1:String}), lower({n2:String}))')
    expect(params).toMatchObject({ n: '+15550100777', n1: '15550100777', n2: '0015550100777' })
  })

  test('the login is a parameter, never part of the SQL text', () => {
    const { sql } = buildCountedLoginSql("x'; DROP TABLE y; --")
    expect(sql).not.toContain('DROP TABLE')
  })
})

describe('summarizeCountedLogin', () => {
  test('counts rows, sites, distinct non-empty passwords, and the first and last imported', () => {
    const c = summarizeCountedLogin('alice_w', GROUPS)
    expect(c).toMatchObject({ login: 'alice_w', capped: false, rows: 10, sites: 3, passwords: 2, firstAt: '2026-01-02 00:00:00', lastAt: '2026-07-07 00:00:00' })
  })

  test('lists the sites by rows, then by name, with the login types, passwords and range of each', () => {
    const c = summarizeCountedLogin('alice_w', GROUPS)
    expect(c.topSites.map(s => s.domain)).toEqual(['b.test', 'a.test', 'c.test'])
    expect(c.topSites[1]).toEqual({
      domain: 'a.test', rows: 3, loginTypes: ['username'], passwords: 2, firstAt: '2026-01-02 00:00:00', lastAt: '2026-03-04 00:00:00',
    })
    expect(c.topSites[0].loginTypes).toEqual(['email'])
  })

  test('lists the passwords by the sites they appear on, then rows, with up to three sites each; an empty password is not listed', () => {
    const c = summarizeCountedLogin('alice_w', GROUPS)
    expect(c.passwordList).toEqual([
      { password: 'pw1', sites: 2, rows: 6, domains: ['a.test', 'b.test'] },
      { password: 'pw2', sites: 1, rows: 1, domains: ['a.test'] },
    ])
  })

  test('500 groups or more means capped: the numbers are lower bounds', () => {
    const many = Array.from({ length: COUNTED_LIMITS.maxGroups }, (_, i) => g(`s${i}.test`, `p${i}`, 1, '2026-01-01 00:00:00', '2026-01-01 00:00:00'))
    const c = summarizeCountedLogin('admin', many)
    expect(c.capped).toBe(true)
    expect(c.rows).toBe(500)
    expect(summarizeCountedLogin('admin', many.slice(1)).capped).toBe(false)
  })

  test('keeps only the top 20 sites and the top 20 passwords', () => {
    const many = Array.from({ length: 60 }, (_, i) => g(`s${String(i).padStart(2, '0')}.test`, `p${i}`, i + 1, '2026-01-01 00:00:00', '2026-01-01 00:00:00'))
    const c = summarizeCountedLogin('alice_w', many)
    expect(c.sites).toBe(60)
    expect(c.topSites).toHaveLength(COUNTED_LIMITS.topSites)
    expect(c.passwordList).toHaveLength(COUNTED_LIMITS.topPasswords)
  })

  test('no rows is zero everywhere, with no dates', () => {
    expect(summarizeCountedLogin('nobody', [])).toMatchObject({ rows: 0, sites: 0, passwords: 0, firstAt: null, lastAt: null, capped: false, topSites: [], passwordList: [] })
  })
})

describe('countLogin', () => {
  test('runs the one query and summarizes its rows', async () => {
    const seen: string[] = []
    const run: QueryRunner = async sql => { seen.push(sql); return GROUPS }
    const c = await countLogin('alice_w', run)
    expect(seen).toHaveLength(1)
    expect(c.rows).toBe(10)
  })
})

describe('the password summary', () => {
  test('both queries read the same capped inner scan, with the password as a parameter', () => {
    const { summary, top } = buildPasswordSummarySql('Sup3rSecretPw')
    for (const q of [summary, top]) {
      expect(q.sql).toContain('password = {p:String}')
      expect(q.sql).toContain('LIMIT {scan:UInt32}')
      expect(q.sql).not.toContain('Sup3rSecretPw')
      expect(q.params).toMatchObject({ p: 'Sup3rSecretPw', scan: COUNTED_LIMITS.passwordScanCap })
    }
    expect(top.params.top).toBe(COUNTED_LIMITS.passwordTopSites)
  })

  test('reads the totals and the top sites, and says capped only when the scan cap was reached', async () => {
    const run: QueryRunner = async sql => sql.includes('counted:password-top')
      ? [{ domain: 'a.test', rows: '40', logins: '30' }, { domain: 'b.test', rows: '10', logins: '9' }]
      : [{ rows: '50', logins: '38', sites: '2', first_at: '2026-01-02 00:00:00', last_at: '2026-09-09 00:00:00' }]
    const s = await countPassword('Sup3rSecretPw', run)
    expect(s).toEqual({
      capped: false, rows: 50, logins: 38, sites: 2, firstAt: '2026-01-02 00:00:00', lastAt: '2026-09-09 00:00:00',
      topSites: [{ domain: 'a.test', rows: 40, logins: 30 }, { domain: 'b.test', rows: 10, logins: 9 }],
    })
    const capped = await countPassword('Sup3rSecretPw', async sql => sql.includes('counted:password-top')
      ? []
      : [{ rows: String(COUNTED_LIMITS.passwordScanCap), logins: '9', sites: '4', first_at: '', last_at: '' }])
    expect(capped.capped).toBe(true)
    expect(capped.firstAt).toBeNull()
  })
})
