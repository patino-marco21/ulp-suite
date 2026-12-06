import { vi, describe, test, expect, beforeEach } from 'vitest'

vi.mock('@/lib/auth', () => ({ validateRequest: vi.fn() }))

import { NextRequest } from 'next/server'
import { validateRequest, type JWTPayload } from '@/lib/auth'
import { dbRun } from '@/lib/sqlite'
import { recordSites } from '@/lib/site-directory'
import { getSiteCategory } from '@/lib/site-categories'
import { POST, PUT } from '@/app/api/lookup/categories/route'

const admin: JWTPayload = { userId: '1', username: 'Admin', email: 'admin@example.test', role: 'admin' }

const send = (handler: (request: NextRequest) => Promise<Response>, method: 'POST' | 'PUT', body: unknown) =>
  handler(new NextRequest('http://localhost/api/lookup/categories', { method, body: typeof body === 'string' ? body : JSON.stringify(body) }))

const addSites = (...hosts: string[]) =>
  recordSites({
    results: Object.fromEntries(hosts.map(host => [host, { host, found: true, count: 5, host_count: 5, subdomain_count: 0, subdomains: 0, top_subdomains: [] }])),
    windowed: false,
    fingerprint: 'fp-1',
  })

beforeEach(() => {
  vi.mocked(validateRequest).mockResolvedValue(admin)
  dbRun('DELETE FROM site_directory')
  dbRun('DELETE FROM site_marks')
  dbRun('DELETE FROM site_categories')
})

describe.each([
  ['PUT', PUT, { host: 'corp.example', category: 'notes' }],
  ['POST', POST, { category: 'notes', query: { q: 'corp' }, expect: 1 }],
] as const)('%s /api/lookup/categories', (method, handler, validBody) => {
  test('needs a session: 401 without one, and nothing is written', async () => {
    addSites('corp.example')
    vi.mocked(validateRequest).mockResolvedValue(null)
    const res = await send(handler, method, validBody)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ success: false, error: 'Unauthorized' })
    expect(getSiteCategory('corp.example')).toBeNull()
  })

  test('refuses a body that is not JSON (400)', async () => {
    const res = await send(handler, method, '{not json')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ success: false, error: 'Invalid JSON body' })
  })
})

describe('the two verbs', () => {
  test('PUT sets one site\'s category in the name of whoever asked, and null clears it', async () => {
    const res = await send(PUT, 'PUT', { host: 'corp.example', category: 'notes' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, host: 'corp.example', category: 'notes' })
    expect(getSiteCategory('corp.example')).toBe('notes')
    const cleared = await send(PUT, 'PUT', { host: 'corp.example', category: null })
    expect(await cleared.json()).toEqual({ success: true, host: 'corp.example', category: null })
    expect(getSiteCategory('corp.example')).toBeNull()
  })

  test('POST puts every site of a query in a category when the number the person saw is right, and answers 409 and writes nothing when it is not', async () => {
    addSites('a-coin.example', 'b-coin.example', 'other.example')
    const stale = await send(POST, 'POST', { category: 'mining', query: { q: 'coin' }, expect: 5 })
    expect(stale.status).toBe(409)
    expect(getSiteCategory('a-coin.example')).toBeNull()
    const ok = await send(POST, 'POST', { category: 'mining', query: { q: 'coin' }, expect: 2 })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ success: true, changed: 2, category: 'mining' })
    expect(getSiteCategory('b-coin.example')).toBe('mining')
    expect(getSiteCategory('other.example')).toBeNull()
  })

  test('refuses what is not a category or not a site (400)', async () => {
    expect((await send(PUT, 'PUT', { host: 'corp.example', category: 'nonsense' })).status).toBe(400)
    expect((await send(PUT, 'PUT', { host: 'https://corp.example/x', category: 'notes' })).status).toBe(400)
    expect((await send(POST, 'POST', { category: 'nonsense', query: { q: 'x' }, expect: 0 })).status).toBe(400)
    expect((await send(POST, 'POST', { category: 'notes', query: {}, expect: 0 })).status).toBe(400)
  })
})
