import { vi, describe, test, expect, afterEach } from 'vitest'

vi.mock('@/lib/clickhouse', () => ({
  executeQuery: vi.fn(async () => {
    throw new Error('the default runner must not be used in these tests')
  }),
}))

import { answerCounted } from '@/lib/login-association-answer'
import type { QueryRunner } from '@/lib/login-association'

const PW = 'Sup3rSecretPw'
const GROUPS = [
  { domain: 'a.test', password: 'pw1', rows: '2', first_at: '2026-01-02 00:00:00', last_at: '2026-03-04 00:00:00', login_type: 'username' },
  { domain: 'b.test', password: 'pw1', rows: '4', first_at: '2026-05-05 00:00:00', last_at: '2026-06-06 00:00:00', login_type: 'email' },
]

afterEach(() => vi.restoreAllMocks())

describe('answerCounted', () => {
  test('neither a login nor a password, or both, is a 400 and nothing is queried', async () => {
    const run = vi.fn<QueryRunner>(async () => [])
    for (const body of [{}, null, { login: 'alice_w', password: PW }, { login: '' }, { login: 'x'.repeat(300) }, { password: '' }]) {
      const reply = await answerCounted(body, run)
      expect(reply.status).toBe(400)
    }
    expect(run).not.toHaveBeenCalled()
  })

  test('a login is answered in snake_case with its sites and passwords', async () => {
    const reply = await answerCounted({ login: 'alice_w' }, async () => GROUPS)
    expect(reply.status).toBe(200)
    expect(reply.json).toMatchObject({
      success: true, kind: 'login', login: 'alice_w', capped: false, rows: 6, sites: 2, passwords: 1,
      first_at: '2026-01-02 00:00:00', last_at: '2026-06-06 00:00:00',
      top_sites: [
        { domain: 'b.test', rows: 4, login_types: ['email'], passwords: 1, first_at: '2026-05-05 00:00:00', last_at: '2026-06-06 00:00:00' },
        { domain: 'a.test', rows: 2, login_types: ['username'], passwords: 1 },
      ],
      password_list: [{ password: 'pw1', sites: 2, rows: 6, domains: ['a.test', 'b.test'] }],
    })
  })

  test('a password is answered with its summary and top sites, and is never echoed', async () => {
    const run: QueryRunner = async sql => sql.includes('counted:password-top')
      ? [{ domain: 'a.test', rows: '9', logins: '7' }]
      : [{ rows: '9', logins: '7', sites: '1', first_at: '2026-01-02 00:00:00', last_at: '2026-02-02 00:00:00' }]
    const reply = await answerCounted({ password: PW }, run)
    expect(reply.status).toBe(200)
    expect(reply.json).toMatchObject({
      success: true, kind: 'password', capped: false, rows: 9, logins: 7, sites: 1,
      first_at: '2026-01-02 00:00:00', last_at: '2026-02-02 00:00:00', top_sites: [{ domain: 'a.test', rows: 9, logins: 7 }],
    })
    expect(JSON.stringify(reply.json)).not.toContain(PW)
  })

  test('a timeout is a 408', async () => {
    const slow: QueryRunner = async () => { throw new Error('Code: 159. DB::Exception: Timeout exceeded') }
    const reply = await answerCounted({ login: 'alice_w' }, slow)
    expect(reply.status).toBe(408)
    expect(reply.json).toMatchObject({ success: false, timed_out: true })
  })

  test('any other failure is a 500 that carries neither the login nor the password, in the answer or the log', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const broken: QueryRunner = async () => { throw new Error(`Code: 62. Syntax error near ${PW} and alice_w`) }
    for (const body of [{ login: 'alice_w' }, { password: PW }]) {
      const reply = await answerCounted(body, broken)
      expect(reply.status).toBe(500)
      expect(JSON.stringify(reply.json)).not.toMatch(/alice_w|Sup3rSecretPw/)
    }
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/alice_w|Sup3rSecretPw/)
  })
})
