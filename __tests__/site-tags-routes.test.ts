import { vi, describe, test, expect, beforeEach } from 'vitest'

vi.mock('@/lib/auth', () => ({ validateRequest: vi.fn() }))

import { NextRequest } from 'next/server'
import { validateRequest, type JWTPayload } from '@/lib/auth'
import { dbRun } from '@/lib/sqlite'
import { recordSites } from '@/lib/site-directory'
import { getSiteTags } from '@/lib/site-tags'
import { POST, PUT } from '@/app/api/lookup/tags/route'

const admin: JWTPayload = { userId: '1', username: 'Admin', email: 'admin@example.test', role: 'admin' }

const send = (handler: (request: NextRequest) => Promise<Response>, method: 'POST' | 'PUT', body: unknown) =>
  handler(new NextRequest('http://localhost/api/lookup/tags', { method, body: typeof body === 'string' ? body : JSON.stringify(body) }))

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
  dbRun('DELETE FROM site_tags')
})

describe('/api/lookup/tags', () => {
  test('answers 401 to a request with no session, on both methods', async () => {
    vi.mocked(validateRequest).mockResolvedValue(null)
    expect((await send(PUT, 'PUT', { host: 'a.example', add: ['status_closed'] })).status).toBe(401)
    expect((await send(POST, 'POST', { add: ['status_closed'], hosts: ['a.example'] })).status).toBe(401)
  })

  test('PUT adds and takes off the tags of one site and says what it has after', async () => {
    addSites('a.example')
    const added = await send(PUT, 'PUT', { host: 'a.example', add: ['status_closed', 'tool_tax'] })
    expect(added.status).toBe(200)
    expect(await added.json()).toMatchObject({ success: true, host: 'a.example', tags: ['tool_tax', 'status_closed'] })
    const off = await send(PUT, 'PUT', { host: 'a.example', remove: ['tool_tax'] })
    expect((await off.json()).tags).toEqual(['status_closed'])
    expect(getSiteTags('a.example')).toEqual(['status_closed'])
  })

  test('PUT refuses a site that is not in the directory (404), an unknown tag, a body that is not JSON', async () => {
    expect((await send(PUT, 'PUT', { host: 'ghost.example', add: ['status_closed'] })).status).toBe(404)
    addSites('a.example')
    expect((await send(PUT, 'PUT', { host: 'a.example', add: ['nonsense'] })).status).toBe(400)
    expect((await send(PUT, 'PUT', 'not json')).status).toBe(400)
  })

  test('POST tags the sites named, or a narrowed list if `expect` is right (else 409 and nothing changes)', async () => {
    addSites('a.example', 'b.example')
    const named = await send(POST, 'POST', { add: ['status_closed'], hosts: ['a.example'] })
    expect(await named.json()).toMatchObject({ success: true, changed: 1 })
    const stale = await send(POST, 'POST', { add: ['tool_tax'], query: { tags: ['status_closed'] }, expect: 2 })
    expect(stale.status).toBe(409)
    expect(getSiteTags('a.example')).toEqual(['status_closed'])
    const right = await send(POST, 'POST', { add: ['tool_tax'], query: { tags: ['status_closed'] }, expect: 1 })
    expect(right.status).toBe(200)
    expect(getSiteTags('a.example')).toEqual(['tool_tax', 'status_closed'])
    expect(getSiteTags('b.example')).toEqual([])
  })

  test('POST never tags the whole directory in one request', async () => {
    addSites('a.example')
    expect((await send(POST, 'POST', { add: ['status_closed'], query: {}, expect: 1 })).status).toBe(400)
  })
})
