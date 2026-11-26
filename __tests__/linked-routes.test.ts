import { vi, describe, test, expect, beforeEach } from 'vitest'

vi.mock('@/lib/auth', () => ({ validateRequest: vi.fn().mockResolvedValue({ id: 1, role: 'analyst' }) }))

const ch = vi.hoisted(() => ({ calls: 0, rows: [] as unknown[], fail: null as Error | null }))
vi.mock('@/lib/clickhouse', () => ({
  executeQuery: vi.fn(async () => {
    ch.calls++
    if (ch.fail) throw ch.fail
    return ch.rows
  }),
}))

import { NextRequest } from 'next/server'
import { validateRequest } from '@/lib/auth'
import { POST as associate } from '@/app/api/lookup/associate/route'
import { POST as password } from '@/app/api/lookup/password/route'
import { POST as counted } from '@/app/api/lookup/counted/route'
import { POST as rows } from '@/app/api/lookup/rows/route'

const PW = 'Sup3rSecretPw'
const post = (handler: (r: NextRequest) => Promise<Response>, url: string, body: unknown) =>
  handler(new NextRequest(`http://localhost${url}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))
const callAssociate = (body: unknown) => post(associate, '/api/lookup/associate', body)
const callPassword = (body: unknown) => post(password, '/api/lookup/password', body)
const callCounted = (body: unknown) => post(counted, '/api/lookup/counted', body)
const callRows = (body: unknown) => post(rows, '/api/lookup/rows', body)

beforeEach(() => {
  ch.calls = 0
  ch.rows = []
  ch.fail = null
  vi.mocked(validateRequest).mockResolvedValue({ id: 1, role: 'analyst' } as never)
})

describe.each([
  ['associate', callAssociate, { login: 'alice_w' }],
  ['password', callPassword, { password: PW }],
  ['counted', callCounted, { login: 'alice_w' }],
  ['rows', callRows, { login: 'alice_w' }],
])('POST /api/lookup/%s', (_name, call, validBody) => {
  test('a caller who is not signed in is refused with 401 and nothing is queried', async () => {
    vi.mocked(validateRequest).mockResolvedValueOnce(null)
    const res = await call(validBody)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ success: false, error: 'Unauthorized' })
    expect(ch.calls).toBe(0)
  })

  test('a body that is not JSON is a 400 and nothing is queried', async () => {
    const res = await call('{nope')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ success: false, error: 'The request body must be valid JSON' })
    expect(ch.calls).toBe(0)
  })
})

describe('POST /api/lookup/associate', () => {
  test('answers a login for a signed-in user, in the shape the v1 route uses', async () => {
    const res = await callAssociate({ login: 'alice_w', site: 'example-site.test' })
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json).toMatchObject({ success: true, count: 1 })
    expect(json.results[0]).toMatchObject({ login: 'alice_w', want: 'email', candidates: [], errors: [] })
  })

  test('a password the caller supplied is never in the answer', async () => {
    const res = await callAssociate({ login: 'alice_w', password: PW, site: 'example-site.test' })
    expect(JSON.stringify(await res.json())).not.toContain(PW)
  })
})

describe('POST /api/lookup/password', () => {
  test('answers the logins that use the password and never echoes it', async () => {
    ch.rows = [{ login: 'alice@mail.test', login_type: 'email', sites: 1, domains: ['example-site.test'], rows: 1 }]
    const res = await callPassword({ password: PW, type: 'email' })
    expect(res.status).toBe(200)
    const text = JSON.stringify(await res.json())
    expect(text).toContain('alice@mail.test')
    expect(text).not.toContain(PW)
  })

  test('a timeout is a 408 and another failure a 500 that does not carry the password', async () => {
    ch.fail = new Error('Code: 159. DB::Exception: Timeout exceeded')
    expect((await callPassword({ password: PW })).status).toBe(408)
    ch.fail = new Error(`Code: 62. Syntax error near ${PW}`)
    const res = await callPassword({ password: PW })
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toContain(PW)
  })
})
