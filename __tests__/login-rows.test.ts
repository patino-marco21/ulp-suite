import { vi, describe, test, expect } from 'vitest'

vi.mock('@/lib/clickhouse', () => ({
  executeQuery: vi.fn(async () => {
    throw new Error('the default runner must not be used in these tests')
  }),
}))

import { ROWS_LIMITS, answerRows, buildLoginRowsSql } from '@/lib/login-rows'
import type { QueryRunner } from '@/lib/login-association'

// Every name, site and password below is synthetic: the repository is public.
const PW = 'Sup3rSecretPw'
const ROW = {
  url: 'https://example-site.test/login', domain: 'example-site.test', email: 'Alice_W', password: PW, source_file: 'batch-1', breach_name: 'Example breach',
  imported_at: '2026-05-05 10:00:00', login_type: 'username', scanned: '2',
}

describe('buildLoginRowsSql', () => {
  test('the rows of one login, newest first, read through a bounded scan', () => {
    const { sql, params } = buildLoginRowsSql('alice_w', {})
    expect(sql.startsWith('/* rows:login */')).toBe(true)
    expect(sql).toContain('FROM ulp.credentials')
    expect(sql).toContain('ORDER BY imported_at DESC')
    expect(sql).toContain('LIMIT {scan:UInt32}')
    expect(sql).toContain('LIMIT {lim:UInt32}')
    expect(sql).toContain('max_execution_time')
    expect(params).toMatchObject({ n: 'alice_w', scan: ROWS_LIMITS.scanCap, lim: ROWS_LIMITS.defaultLimit })
    expect(sql).not.toContain('{site:String}')
    expect(sql).not.toContain('{pw:String}')
  })

  test('a site and a password narrow the rows; both are parameters, never part of the query text', () => {
    const { sql, params } = buildLoginRowsSql('alice_w', { site: 'example-site.test', password: PW, limit: 50 })
    expect(sql).toContain('AND domain = {site:String}')
    expect(sql).toContain('AND password = {pw:String}')
    expect(sql).not.toContain('example-site.test')
    expect(sql).not.toContain(PW)
    expect(sql).not.toContain('alice_w')
    expect(params).toMatchObject({ site: 'example-site.test', pw: PW, lim: 50 })
  })

  test('a phone number is read in every form it is stored in', () => {
    const { params } = buildLoginRowsSql('+15550100100', {})
    expect(Object.values(params)).toEqual(expect.arrayContaining(['+15550100100', '15550100100', '0015550100100']))
  })
})

describe('answerRows', () => {
  test('a body that is not a login, or a site, password or limit that is wrong, is a 400 and nothing is queried', async () => {
    const run = vi.fn<QueryRunner>(async () => [])
    const bad: unknown[] = [
      null, {}, { login: '' }, { login: 'x'.repeat(300) }, { login: 'alice_w', site: 'not a site' }, { login: 'alice_w', password: 'p'.repeat(300) },
      { login: 'alice_w', limit: 0 }, { login: 'alice_w', limit: 1.5 }, { login: 'alice_w', limit: ROWS_LIMITS.maxLimit + 1 }, { login: 'alice_w', password: 7 },
    ]
    for (const body of bad) expect((await answerRows(body, run)).status).toBe(400)
    expect(run).not.toHaveBeenCalled()
  })

  test('the rows come back in snake_case with the login as it is stored, and the request password is not echoed', async () => {
    const reply = await answerRows({ login: 'alice_w', site: 'example-site.test', password: PW }, async () => [ROW, { ...ROW, domain: 'other.test', imported_at: '2026-04-04 10:00:00', scanned: '2' }])
    expect(reply.status).toBe(200)
    expect(reply.json).toMatchObject({
      success: true, login: 'alice_w', site: 'example-site.test', partial: false, has_more: false,
      rows: [
        { url: 'https://example-site.test/login', domain: 'example-site.test', login: 'Alice_W', login_type: 'username', password: PW, source_file: 'batch-1', breach_name: 'Example breach', imported_at: '2026-05-05 10:00:00' },
        { domain: 'other.test' },
      ],
    })
    expect(Object.keys(reply.json)).not.toContain('password')
  })

  test('a scan that stopped at its cap says partial, and more rows read than shown says has_more', async () => {
    const capped = await answerRows({ login: 'alice_w' }, async () => [{ ...ROW, scanned: String(ROWS_LIMITS.scanCap) }])
    expect(capped.json).toMatchObject({ partial: true, has_more: true })
    const more = await answerRows({ login: 'alice_w', limit: 1 }, async () => [{ ...ROW, scanned: '7' }])
    expect(more.json).toMatchObject({ partial: false, has_more: true })
  })

  test('a timeout is a 408 and any other failure a 500, never the query text', async () => {
    const slow = await answerRows({ login: 'alice_w' }, async () => { throw new Error(`Timeout exceeded while reading password = ${PW}`) })
    expect(slow.status).toBe(408)
    const broken = await answerRows({ login: 'alice_w' }, async () => { throw new Error(`boom ${PW}`) })
    expect(broken.status).toBe(500)
    expect(JSON.stringify([slow.json, broken.json])).not.toContain(PW)
  })
})
