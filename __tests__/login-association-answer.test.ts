import { vi, describe, test, expect, afterEach } from 'vitest'

vi.mock('@/lib/clickhouse', () => ({
  executeQuery: vi.fn(async () => {
    throw new Error('the default runner must not be used in these tests')
  }),
}))

import { answerAssociate, answerPasswordLookup, INVALID_JSON } from '@/lib/login-association-answer'
import type { QueryRunner } from '@/lib/login-association'

const PW = 'Sup3rSecretPw'
const empty: QueryRunner = async () => []

afterEach(() => vi.restoreAllMocks())

describe('INVALID_JSON', () => {
  test('is a 400 that says the body must be JSON', () => {
    expect(INVALID_JSON).toEqual({ status: 400, json: { success: false, error: 'The request body must be valid JSON' } })
  })
})

describe('answerAssociate', () => {
  test('a body that is not an object is one item that is not a login: 400 naming item 1, nothing queried', async () => {
    const run = vi.fn(empty)
    const reply = await answerAssociate(null, run)
    expect(reply.status).toBe(400)
    expect(reply.json.error).toMatch(/^item 1:/)
    expect(run).not.toHaveBeenCalled()
  })

  test('an empty items list and more logins than the limit are 400s', async () => {
    expect((await answerAssociate({ items: [] }, empty)).status).toBe(400)
    const many = { items: Array.from({ length: 11 }, (_, i) => ({ login: `u${i}` })) }
    const reply = await answerAssociate(many, empty)
    expect(reply.status).toBe(400)
    expect(reply.json.error).toMatch(/At most 10 logins/)
  })

  test('a bad imported window is a 400', async () => {
    const reply = await answerAssociate({ login: 'alice_w', imported_after: 'not a date' }, empty)
    expect(reply.status).toBe(400)
    expect(reply.json.success).toBe(false)
  })

  test('answers one login through the runner it is given, in snake_case', async () => {
    const run = vi.fn(empty)
    const reply = await answerAssociate({ login: 'alice_w' }, run)
    expect(reply.status).toBe(200)
    expect(reply.json).toMatchObject({ success: true, count: 1 })
    expect((reply.json.results as Array<Record<string, unknown>>)[0]).toMatchObject({
      login: 'alice_w', want: 'email', anchored: false, too_common: false, candidates: [], errors: [],
    })
    expect(run).toHaveBeenCalled()
  })

  test('when every login fails because ClickHouse is unreachable it answers 503', async () => {
    const down: QueryRunner = async () => {
      throw Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:8123'), { code: 'ECONNREFUSED' })
    }
    const reply = await answerAssociate({ items: [{ login: 'a1' }, { login: 'b2' }] }, down)
    expect(reply.status).toBe(503)
    expect(reply.json).toEqual({ success: false, error: 'ClickHouse is not reachable' })
  })
})

describe('answerPasswordLookup', () => {
  test('no password is a 400 and nothing is queried', async () => {
    const run = vi.fn(empty)
    const reply = await answerPasswordLookup({}, run)
    expect(reply.status).toBe(400)
    expect(run).not.toHaveBeenCalled()
  })

  test('answers the rows of the lookup in snake_case', async () => {
    const run: QueryRunner = async () => [{ login: 'alice@mail.test', login_type: 'email', sites: 2, domains: ['a.test', 'b.test'], rows: 3 }]
    const reply = await answerPasswordLookup({ password: PW }, run)
    expect(reply.status).toBe(200)
    expect(reply.json).toMatchObject({
      success: true, count: 1, has_more: false, partial: false,
      results: [{ login: 'alice@mail.test', login_type: 'email', sites: 2, domains: ['a.test', 'b.test'], rows: 3 }],
    })
  })

  test('a timeout is a 408 that asks for a domain', async () => {
    const slow: QueryRunner = async () => {
      throw new Error('Code: 159. DB::Exception: Timeout exceeded')
    }
    const reply = await answerPasswordLookup({ password: PW }, slow)
    expect(reply.status).toBe(408)
    expect(reply.json).toMatchObject({ success: false, timed_out: true })
  })

  test('any other failure is a 500 that carries no part of the password, in the answer or the log', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const broken: QueryRunner = async () => {
      throw new Error(`Code: 62. DB::Exception: Syntax error near ${PW}`)
    }
    const reply = await answerPasswordLookup({ password: PW }, broken)
    expect(reply.status).toBe(500)
    expect(JSON.stringify(reply.json)).not.toContain(PW)
    expect(JSON.stringify(spy.mock.calls)).not.toContain(PW)
  })
})
