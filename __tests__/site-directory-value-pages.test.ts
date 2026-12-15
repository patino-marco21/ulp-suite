import { vi, describe, test, expect, beforeEach, afterEach } from 'vitest'

const calls: Array<{ sql: string; params: Record<string, unknown> }> = []
let answer: (sql: string, params: Record<string, unknown>) => unknown[] | Error = () => []
vi.mock('@/lib/clickhouse', () => ({
  executeQuery: vi.fn(async (sql: string, params: Record<string, unknown> = {}) => {
    calls.push({ sql, params })
    const out = answer(sql, params)
    if (out instanceof Error) throw out
    return out
  }),
}))

import {
  AUTH_PATH_PATTERN, VALUE_PAGES_QUERY_SECONDS, VALUE_PAGE_PATTERN, ValuePagesError, parseValuePagesCount, valuePagesFor, valuePagesSql,
} from '@/lib/site-directory-value-pages'

const isValuePages = (sql: string) => sql.includes('ulp.credentials') && sql.includes('countIf')

beforeEach(() => {
  calls.length = 0
  answer = sql => (sql.includes('system.projection_parts') ? [{ parts: 15, with_projection: 15 }] : [{ n: '42' }])
})
afterEach(() => vi.restoreAllMocks())

describe('valuePagesSql', () => {
  const { sql, params } = valuePagesSql('corp.example')

  test('asks for the rows of the site and every subdomain by the reversed-domain key, in PREWHERE, as the paths and the split do', () => {
    expect(params).toEqual({ host: 'corp.example' })
    expect(sql).toContain("PREWHERE reverse(domain) = reverse({host:String}) OR startsWith(reverse(domain), reverse(concat('.', {host:String})))")
    expect(sql).toContain('FROM ulp.credentials')
  })

  test('counts rows whose path matches the value pattern and not the auth pattern', () => {
    expect(sql).toContain(`match(`)
    expect(sql).toContain(VALUE_PAGE_PATTERN)
    expect(sql).toContain(AUTH_PATH_PATTERN)
    expect(sql).toContain('countIf(')
    expect(sql).toMatch(/countIf\(match\([^)]+\), '.*'\) AND NOT match\([^)]+\), '.*'\)\) AS n/)
  })

  test('the value pattern matches a balance, portfolio, holdings, wallet, funds or account overview path, as a whole segment', () => {
    const value = new RegExp(VALUE_PAGE_PATTERN)
    for (const path of ['/balance', '/balances/', '/portfolio', '/holdings', '/assets', '/wallet', '/wallets/x', '/my-wallet', '/funds', '/positions', '/account/balance', '/account/overview']) {
      expect(path, path).toMatch(value)
    }
    for (const path of ['/balanceofpower', '/portfolioreview', '/login', '/account/settings']) expect(path, path).not.toMatch(value)
  })

  test('the auth pattern matches a login, sign-up, checkout or other auth-flow path (excluded even when it also matches the value pattern)', () => {
    const auth = new RegExp(AUTH_PATH_PATTERN)
    for (const path of ['/login', '/sign-in', '/signup', '/wallet/sign-up', '/register', '/checkout', '/reset-password', '/2fa']) expect(path, path).toMatch(auth)
    expect('/wallet/balance').not.toMatch(auth)
  })

  test('is held to the same time limit and memory cap as the paths and the split, and waits for the whole answer', () => {
    expect(sql).toContain(`max_execution_time = ${VALUE_PAGES_QUERY_SECONDS}`)
    expect(sql).toContain("timeout_overflow_mode = 'throw'")
    expect(sql).toContain('http_wait_end_of_query = 1')
    expect(sql).toContain('max_memory_usage = 3000000000')
    expect(sql).toContain('max_projection_rows_to_use_projection_index = 200000000')
  })

  test('has no host in its text: the host is a parameter', () => {
    expect(sql).not.toContain('corp.example')
  })
})

describe('parseValuePagesCount', () => {
  test('reads the count off the one row ClickHouse answers with', () => {
    expect(parseValuePagesCount([{ n: '42' }])).toBe(42)
  })

  test('a site with no rows at all answers with no row, which is zero, not an error', () => {
    expect(parseValuePagesCount([])).toBe(0)
  })
})

describe('valuePagesFor', () => {
  test('refuses when the reversed-domain key is not on every part, without sending the value pages query', async () => {
    answer = sql => (sql.includes('system.projection_parts') ? [{ parts: 15, with_projection: 14 }] : [{ n: '42' }])
    await expect(valuePagesFor('corp.example')).rejects.toMatchObject({ name: 'ValuePagesError', kind: 'unavailable' })
    expect(calls.some(c => isValuePages(c.sql))).toBe(false)
  })

  test('says "too broad" for a timeout or a memory limit, and passes any other error on', async () => {
    answer = sql => (sql.includes('system.projection_parts') ? [{ parts: 15, with_projection: 15 }] : new Error('Code: 159. DB::Exception: Timeout exceeded: elapsed 20.1 seconds'))
    await expect(valuePagesFor('corp.example')).rejects.toMatchObject({ kind: 'too_broad' })
    answer = sql => (sql.includes('system.projection_parts') ? [{ parts: 15, with_projection: 15 }] : new Error('Code: 241. DB::Exception: Memory limit (for query) exceeded'))
    await expect(valuePagesFor('corp.example')).rejects.toBeInstanceOf(ValuePagesError)
    answer = sql => (sql.includes('system.projection_parts') ? [{ parts: 15, with_projection: 15 }] : new Error('connection refused'))
    await expect(valuePagesFor('corp.example')).rejects.toThrow('connection refused')
  })

  test('answers the count on an ordinary read, asking only once', async () => {
    expect(await valuePagesFor('corp.example')).toBe(42)
    expect(calls.filter(c => isValuePages(c.sql))).toHaveLength(1)
    expect(calls.find(c => isValuePages(c.sql))!.params).toEqual({ host: 'corp.example' })
  })
})
