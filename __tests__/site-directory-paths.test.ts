import { vi, describe, test, expect, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/auth', () => ({ validateRequest: vi.fn() }))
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

import { NextRequest } from 'next/server'
import { validateRequest, type JWTPayload } from '@/lib/auth'
import { dbGet, dbRun } from '@/lib/sqlite'
import { getSite } from '@/lib/site-directory'
import { POST } from '@/app/api/lookup/directory/paths/route'
import { LEFT_OUT_KEY, NO_PATH_KEY, PATHS_QUERY_SECONDS, PathsError, parsePaths, pathsFor, pathsSql } from '@/lib/site-directory-paths'
import { PATHS_SHOWN } from '@/lib/site-directory-input'

const analyst: JWTPayload = { userId: '2', username: 'Ana', email: 'ana@example.test', role: 'analyst' }
const rowOf = (host: string) => dbGet('SELECT * FROM site_directory WHERE host = ?', [host]) as Record<string, any> | undefined
const post = (body: unknown) => POST(new NextRequest('http://localhost/api/lookup/directory/paths', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))
const isPaths = (sql: string) => sql.includes('ulp.credentials') && sql.includes('multiIf')
const isValuePages = (sql: string) => sql.includes('ulp.credentials') && sql.includes('countIf')

// What ClickHouse's JSON gives: 64-bit integers as strings, the two markers first, then the paths, most rows first, `total` on every row.
const grouped = [
  { k: NO_PATH_KEY, n: '20', total: '1000' },
  { k: LEFT_OUT_KEY, n: '4', total: '1000' },
  { k: 'corp.example/login', n: '700', total: '1000' },
  { k: 'app.corp.example/signin', n: '250', total: '1000' },
  { k: 'corp.example/account', n: '26', total: '1000' },
]

beforeEach(() => {
  calls.length = 0
  answer = sql => {
    if (sql.includes('system.projection_parts')) return [{ parts: 15, with_projection: 15 }]
    if (isValuePages(sql)) return [{ n: '42' }]
    return grouped
  }
  vi.mocked(validateRequest).mockResolvedValue(analyst)
  dbRun('DELETE FROM site_directory')
  dbRun(`INSERT INTO site_directory (host, row_count) VALUES ('corp.example', 1000)`)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('pathsSql', () => {
  const { sql, params } = pathsSql('corp.example')

  test('asks for the rows of the site and every subdomain by the reversed-domain key, in PREWHERE, as the split does', () => {
    expect(params).toEqual({ host: 'corp.example' })
    expect(sql).toContain("PREWHERE reverse(domain) = reverse({host:String}) OR startsWith(reverse(domain), reverse(concat('.', {host:String})))")
    expect(sql).toContain('FROM ulp.credentials')
  })

  test('makes host/path of the url: no scheme, no www., no query string or fragment, no trailing slash, lower case', () => {
    expect(sql).toContain('lower(replaceRegexpOne(replaceRegexpOne(url,')
    expect(sql).toContain('(?i:[a-z][a-z0-9+.-]*://)?(?i:www\\\\.)?([^/?#]*)([^?#]*)')
    expect(sql).toContain("'(.)/+$'")
  })

  test('names the rows with no path and the rows to leave out, groups, puts those two first, then the paths most rows first, ten of them', () => {
    expect(sql).toContain(`position(u, '/') = 0, '${NO_PATH_KEY}'`)
    expect(sql).toContain(`'${LEFT_OUT_KEY}'`)
    expect(sql).toContain('GROUP BY k')
    expect(sql).toContain(`ORDER BY k IN ('${NO_PATH_KEY}', '${LEFT_OUT_KEY}') DESC, n DESC`)
    expect(sql).toContain(`LIMIT ${PATHS_SHOWN + 2}`)
    expect(sql).toContain('sum(count()) OVER () AS total')
  })

  test('is held to the time limit and to a memory cap, and waits for the whole answer so a failure is an error and not half a list', () => {
    expect(sql).toContain(`max_execution_time = ${PATHS_QUERY_SECONDS}`)
    expect(sql).toContain("timeout_overflow_mode = 'throw'")
    expect(sql).toContain('http_wait_end_of_query = 1')
    expect(sql).toContain('max_memory_usage = 3000000000')
    expect(sql).toContain('max_projection_rows_to_use_projection_index = 200000000')
  })

  test('has no host in its text: the host is a parameter', () => {
    expect(sql).not.toContain('corp.example')
  })
})

describe('parsePaths', () => {
  test('takes the two counts from the markers, the rows with a path from what is left of the total, and the paths in order', () => {
    expect(parsePaths(grouped)).toEqual({
      items: [{ path: 'corp.example/login', count: 700 }, { path: 'app.corp.example/signin', count: 250 }, { path: 'corp.example/account', count: 26 }],
      with_path: 976,
      no_path: 20,
      left_out: 4,
    })
  })

  test('a site where every row is the host alone has no paths and says how many rows that is', () => {
    expect(parsePaths([{ k: NO_PATH_KEY, n: '50', total: '50' }])).toEqual({ items: [], with_path: 0, no_path: 50, left_out: 0 })
  })

  test('a site with no rows is all zeros', () => {
    expect(parsePaths([])).toEqual({ items: [], with_path: 0, no_path: 0, left_out: 0 })
  })

  test('never lists more than ten paths, and never a marker as a path', () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ k: `corp.example/p${i}`, n: String(100 - i), total: '1500' }))
    const parsed = parsePaths([{ k: NO_PATH_KEY, n: '5', total: '1500' }, ...many])
    expect(parsed.items).toHaveLength(PATHS_SHOWN)
    expect(parsed.items.map(i => i.path)).not.toContain(NO_PATH_KEY)
  })

  test('the rows with a path are never negative', () => {
    expect(parsePaths([{ k: NO_PATH_KEY, n: '9', total: '3' }]).with_path).toBe(0)
  })
})

describe('pathsFor', () => {
  test('refuses when the reversed-domain key is not on every part, without sending the paths query', async () => {
    answer = sql => (sql.includes('system.projection_parts') ? [{ parts: 15, with_projection: 14 }] : grouped)
    await expect(pathsFor('corp.example')).rejects.toMatchObject({ name: 'PathsError', kind: 'unavailable' })
    expect(calls.some(c => isPaths(c.sql))).toBe(false)
  })

  test('says "too broad" for a timeout or a memory limit, and passes any other error on', async () => {
    answer = sql => (sql.includes('system.projection_parts') ? [{ parts: 15, with_projection: 15 }] : new Error('Code: 159. DB::Exception: Timeout exceeded: elapsed 20.1 seconds'))
    await expect(pathsFor('corp.example')).rejects.toMatchObject({ kind: 'too_broad' })
    answer = sql => (sql.includes('system.projection_parts') ? [{ parts: 15, with_projection: 15 }] : new Error('Code: 241. DB::Exception: Memory limit (for query) exceeded'))
    await expect(pathsFor('corp.example')).rejects.toBeInstanceOf(PathsError)
    answer = sql => (sql.includes('system.projection_parts') ? [{ parts: 15, with_projection: 15 }] : new Error('connection refused'))
    await expect(pathsFor('corp.example')).rejects.toThrow('connection refused')
  })
})

describe('POST /api/lookup/directory/paths', () => {
  test('needs a session (401) and a JSON body (400)', async () => {
    vi.mocked(validateRequest).mockResolvedValue(null)
    expect((await post({ host: 'corp.example' })).status).toBe(401)
    vi.mocked(validateRequest).mockResolvedValue(analyst)
    expect((await post('{not json')).status).toBe(400)
    expect(calls).toHaveLength(0)
  })

  test('refuses what is not a site as the counts name it (400) and a site that is not in the directory (404), before any read', async () => {
    expect((await post({ host: 'https://www.corp.example/login' })).status).toBe(400)
    expect((await post({})).status).toBe(400)
    expect((await post({ host: 'ghost.example' })).status).toBe(404)
    expect(calls).toHaveLength(0)
  })

  test('reads the paths, stores them with the time, and answers with the site as the list sends it', async () => {
    const res = await post({ host: 'corp.example' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.site.paths).toMatchObject({
      items: [{ path: 'corp.example/login', count: 700 }, { path: 'app.corp.example/signin', count: 250 }, { path: 'corp.example/account', count: 26 }],
      with_path: 976, no_path: 20, left_out: 4,
    })
    expect(body.site.paths.at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    expect(rowOf('corp.example')).toMatchObject({ paths_with: 976, paths_none: 20, paths_junk: 4 })
    expect(getSite('corp.example')!.paths!.items).toHaveLength(3)
    expect(calls.filter(c => isPaths(c.sql))).toHaveLength(1)
    expect(calls.find(c => isPaths(c.sql))!.params).toEqual({ host: 'corp.example' })
  })

  test('also reads and stores the value pages count, right after the paths, with the same host', async () => {
    const res = await post({ host: 'corp.example' })
    const body = await res.json()
    expect(body.site.value_pages).toMatchObject({ count: 42 })
    expect(body.site.value_pages.at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    expect(rowOf('corp.example')).toMatchObject({ value_pages: 42 })
    expect(getSite('corp.example')!.value_pages).toMatchObject({ count: 42 })
    expect(calls.filter(c => isValuePages(c.sql))).toHaveLength(1)
    expect(calls.find(c => isValuePages(c.sql))!.params).toEqual({ host: 'corp.example' })
  })

  test('a value pages read that fails (too broad, or the index rebuilding) does not fail the paths read: it is logged and left as it was', async () => {
    answer = sql => {
      if (sql.includes('system.projection_parts')) return [{ parts: 15, with_projection: 15 }]
      if (isValuePages(sql)) return new Error('Timeout exceeded')
      return grouped
    }
    const res = await post({ host: 'corp.example' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.site.paths).not.toBeNull()
    expect(body.site.value_pages).toBeNull()
    expect(console.error).toHaveBeenCalledWith('site directory value pages error:', expect.anything())
  })

  test('a second read replaces the first, and a failed read keeps what was stored', async () => {
    await post({ host: 'corp.example' })
    answer = sql => (sql.includes('system.projection_parts') ? [{ parts: 15, with_projection: 15 }] : [{ k: 'corp.example/new', n: '5', total: '5' }])
    await post({ host: 'corp.example' })
    expect(getSite('corp.example')!.paths!.items).toEqual([{ path: 'corp.example/new', count: 5 }])
    answer = sql => (sql.includes('system.projection_parts') ? [{ parts: 15, with_projection: 15 }] : new Error('Timeout exceeded'))
    const res = await post({ host: 'corp.example' })
    expect(res.status).toBe(504)
    expect(getSite('corp.example')!.paths!.items).toEqual([{ path: 'corp.example/new', count: 5 }])
  })

  test('answers 504 for a site that is too broad and 503 while the index is rebuilt, with a sentence that says so', async () => {
    answer = sql => (sql.includes('system.projection_parts') ? [{ parts: 15, with_projection: 15 }] : new Error('Timeout exceeded'))
    const broad = await post({ host: 'corp.example' })
    expect(broad.status).toBe(504)
    expect((await broad.json()).error).toMatch(/too broad to read the paths/)
    answer = sql => (sql.includes('system.projection_parts') ? [{ parts: 15, with_projection: 14 }] : grouped)
    const down = await post({ host: 'corp.example' })
    expect(down.status).toBe(503)
    expect((await down.json()).error).toMatch(/index that finds subdomains is being rebuilt/)
  })

  test('answers 500 and logs for any other error', async () => {
    answer = sql => (sql.includes('system.projection_parts') ? [{ parts: 15, with_projection: 15 }] : new Error('connection refused'))
    const res = await post({ host: 'corp.example' })
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('Reading the paths failed')
    expect(console.error).toHaveBeenCalled()
  })

  test('a site with no paths stored yet has none in the list, and one whose paths are empty has an empty list', async () => {
    expect(getSite('corp.example')!.paths).toBeNull()
    answer = sql => (sql.includes('system.projection_parts') ? [{ parts: 15, with_projection: 15 }] : [{ k: NO_PATH_KEY, n: '50', total: '50' }])
    await post({ host: 'corp.example' })
    expect(getSite('corp.example')!.paths).toMatchObject({ items: [], with_path: 0, no_path: 50, left_out: 0 })
  })
})
