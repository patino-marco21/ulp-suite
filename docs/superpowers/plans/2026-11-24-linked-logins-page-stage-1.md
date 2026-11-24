# Linked Logins page, stage 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `/linked` page that runs the login association lookup (a pasted list, in chunks of 10) and the password lookup through session-authenticated routes, with a "Find linked" pivot from a password row to login mode.

**Architecture:** The bodies of the two v1 lookups move into `lib/login-association-answer.ts` (`answerAssociate`, `answerPasswordLookup`, each returning `{ status, json }` as `answerSiteCounts` does). The v1 routes keep their API-key check and call them; two new session routes under `/api/lookup/` call them after `validateRequest`. The page is thin: pure logic lives in `lib/linked-input.ts`, the UI in three components. No SQL changes. Cluster expansion is stage 2 and is not in this plan.

**Tech Stack:** Next.js (app router, client components), TypeScript, Vitest, Tailwind + the repo's `components/ui`, lucide-react.

Spec: `docs/superpowers/specs/2026-11-24-linked-logins-page-design.md`.

## Global Constraints

- The repo is public: tests, docs and comments use made-up logins, sites and passwords only (`alice_w`, `mail.test`, `example-site.test`, `Sup3rSecretPw`).
- A password is sent in a POST body only. It is never put in a URL, `localStorage`, `sessionStorage`, a log line, an error text or a response.
- `LINKED_MAX_PER_LIST` = 200 logins per run; requests of `ASSOCIATE_LIMITS.maxItems` (10); the session routes allow any signed-in user (`validateRequest`), the v1 routes keep `['admin', 'analyst']` API keys.
- The SQL, the DDL, the import path and `PARSER_REVISION` are not touched.
- Intake and uploads are `.txt` only: the page's file input accepts `.txt` and nothing else.
- Use `console.warn`/`console.error` for anything that must reach `docker logs` (the production build strips `console.log`).
- Commit messages end with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Work on branch `feat/linked-logins-page` in the primary checkout (`/home/cole/Desktop/ulp-suite`); run `docker compose` only from there if it is ever needed.

## File Structure

| File | Responsibility |
|---|---|
| `lib/login-association-answer.ts` (create) | `answerAssociate`, `answerPasswordLookup`, `INVALID_JSON`: checks and answers shared by the v1 and session routes |
| `app/api/v1/lookup/associate/route.ts`, `.../password/route.ts` (modify) | API-key check + request log, then the shared function |
| `app/api/lookup/associate/route.ts`, `.../password/route.ts` (create) | `validateRequest`, then the shared function |
| `lib/linked-input.ts` (create) | Pure page logic: list parsing, chunking, request bodies, filters, CSV, pivot target |
| `components/segmented-toggle.tsx` (create) | Small radio-style toggle used by the three panels |
| `components/linked-login-results.tsx` (create) | One collapsible result block per login |
| `components/linked-login-panel.tsx` (create) | Login mode: form, chunked run, results |
| `components/linked-password-panel.tsx` (create) | Password mode: form, results, "Find linked" |
| `app/linked/page.tsx` (create) | Header, mode switch, holds the pivot prefill |
| `components/app-sidebar.tsx` (modify) | "Linked Logins" entry in the Search group |
| `__tests__/login-association-answer.test.ts`, `linked-routes.test.ts`, `linked-input.test.ts`, `linked-page.test.ts` (create) | Tests |
| `README.md`, `app/docs/page.tsx`, the spec (modify) | Docs |

---

### Task 1: Shared answer functions, v1 routes switched over

**Files:**
- Create: `lib/login-association-answer.ts`
- Create: `__tests__/login-association-answer.test.ts`
- Modify: `app/api/v1/lookup/associate/route.ts` (whole file)
- Modify: `app/api/v1/lookup/password/route.ts` (whole file)

**Interfaces:**
- Produces:
  - `export interface AnswerReply { status: number; json: Record<string, unknown> }`
  - `export const INVALID_JSON: AnswerReply` (status 400, `{ success: false, error: 'The request body must be valid JSON' }`)
  - `export async function answerAssociate(body: unknown, run?: QueryRunner): Promise<AnswerReply>`
  - `export async function answerPasswordLookup(body: unknown, run?: QueryRunner): Promise<AnswerReply>`
  - `QueryRunner` is the existing type from `@/lib/login-association`; `run` defaults to the real ClickHouse.

- [ ] **Step 1: Write the failing test**

Create `__tests__/login-association-answer.test.ts`:

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run __tests__/login-association-answer.test.ts`
Expected: FAIL, "Failed to resolve import '@/lib/login-association-answer'".

- [ ] **Step 3: Write the shared module**

Create `lib/login-association-answer.ts`:

```ts
/**
 * The bodies of the login association and password lookups, checked and answered (design:
 * docs/superpowers/specs/2026-11-24-linked-logins-page-design.md). POST /api/v1/lookup/associate and /password sign a caller in with an API key,
 * POST /api/lookup/associate and /password with the session; what they say is written once here, as lib/site-counts.ts does for the site counts.
 * The SQL and the confidence rules are in lib/login-association.ts.
 */

import { executeQuery } from '@/lib/clickhouse'
import {
  ASSOCIATE_LIMITS, associateLogin, lookupPassword, parseAssociateItem, parsePasswordLookup,
  type AssociateItem, type AssociateResult, type QueryRunner,
} from '@/lib/login-association'
import { importedRangeEchoIfSet, parseImportedRange } from '@/lib/imported-range'

export interface AnswerReply {
  status: number
  json: Record<string, unknown>
}

/** What a route answers when `request.json()` throws. */
export const INVALID_JSON: AnswerReply = { status: 400, json: { success: false, error: 'The request body must be valid JSON' } }

/** Logins of one request looked up at the same time. */
const CONCURRENCY = 3

const defaultRun: QueryRunner = (sql, params) => executeQuery(sql, params)

async function mapPool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      for (;;) {
        const i = next++
        if (i >= items.length) return
        out[i] = await fn(items[i])
      }
    }),
  )
  return out
}

const toJson = (r: AssociateResult) => ({
  login: r.login,
  want: r.want,
  anchored: r.anchored,
  too_common: r.tooCommon,
  login_sites: r.loginSites,
  candidates_total: r.candidatesTotal,
  candidates: r.candidates,
  errors: r.errors,
})

/**
 * Body: { login, site?, password?, want? } or { items: [...] } (up to 10 logins), and once at the top of either form imported_after / imported_before.
 * Answer: { success, count, results: [{ login, want, anchored, too_common, login_sites, candidates_total, candidates, errors }], imported_after?, imported_before? }.
 */
export async function answerAssociate(body: unknown, run: QueryRunner = defaultRun): Promise<AnswerReply> {
  const top: Record<string, unknown> = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {}
  const window = parseImportedRange({ imported_after: top.imported_after, imported_before: top.imported_before })
  if (!window.ok) return { status: 400, json: { success: false, error: window.error } }

  const raw: unknown[] = Array.isArray(top.items) ? top.items : [body]
  if (raw.length === 0) return { status: 400, json: { success: false, error: 'items must not be empty' } }
  if (raw.length > ASSOCIATE_LIMITS.maxItems) {
    return { status: 400, json: { success: false, error: `At most ${ASSOCIATE_LIMITS.maxItems} logins per request` } }
  }
  const items: AssociateItem[] = []
  for (const [i, r] of raw.entries()) {
    const parsed = parseAssociateItem(r)
    if (!parsed.ok) return { status: 400, json: { success: false, error: `item ${i + 1}: ${parsed.error}` } }
    items.push(parsed.item)
  }

  const results = await mapPool(items, CONCURRENCY, item => associateLogin(item, run, { range: window.range }))

  // Every login failed because ClickHouse could not be reached: say so instead of returning a list of empty answers.
  if (results.every(r => r.candidates.length === 0 && r.errors.length > 0 && r.errors.every(e => e.endsWith('connection failed')))) {
    return { status: 503, json: { success: false, error: 'ClickHouse is not reachable' } }
  }

  return { status: 200, json: { success: true, count: results.length, results: results.map(toJson), ...importedRangeEchoIfSet(window.range) } }
}

/**
 * Body: { password, type?, limit?, domain?, imported_after?, imported_before? }.
 * Answer: { success, count, has_more, partial, results: [{ login, login_type, sites, domains, rows }], imported_after?, imported_before? }.
 */
export async function answerPasswordLookup(body: unknown, run: QueryRunner = defaultRun): Promise<AnswerReply> {
  const parsed = parsePasswordLookup(body)
  if (!parsed.ok) return { status: 400, json: { success: false, error: parsed.error } }

  try {
    const out = await lookupPassword(parsed.lookup, run)
    return {
      status: 200,
      json: {
        success: true,
        count: out.results.length,
        has_more: out.hasMore,
        partial: out.partial,
        results: out.results.map(r => ({ login: r.login, login_type: r.loginType, sites: r.sites, domains: r.domains, rows: r.rows })),
        ...(parsed.lookup.range ? importedRangeEchoIfSet(parsed.lookup.range) : {}),
      },
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    if (/TIMEOUT_EXCEEDED|timeout/i.test(msg)) {
      return { status: 408, json: { success: false, timed_out: true, error: 'Query timed out: narrow it with the domain parameter' } }
    }
    // The message can quote the query, and the query carries the password: log nothing from it.
    console.error('lookup/password failed')
    return { status: 500, json: { success: false, error: 'Lookup failed' } }
  }
}
```

- [ ] **Step 4: Run the new test to verify it passes**

Run: `npx vitest run __tests__/login-association-answer.test.ts`
Expected: PASS, 10 tests.

- [ ] **Step 5: Switch the v1 associate route to the shared function**

Replace the whole of `app/api/v1/lookup/associate/route.ts` with:

```ts
/**
 * Login association API v1
 * POST /api/v1/lookup/associate   { "login": "name", "site": "example.com", "password": "...", "want": "email" }
 *                                 { "items": [ { "login": ... }, ... ] }     (up to 10 logins)
 *   optional, once at the top of either form: "imported_after" / "imported_before" (UTC; exclusive / inclusive; lib/imported-range.ts)
 *
 * Which other logins (e-mail by default, or username / phone with "want") belong to the same account as a login: the account's own password, on the
 * site the login is known from (optional "site") and anywhere else, is the identity; the handle alone is weak evidence. Every candidate comes with
 * a confidence (high / medium / low) and the evidence behind it. Heuristics, not proof. Design, signals and measurements:
 * docs/superpowers/specs/2026-10-18-login-association-design.md and lib/login-association.ts. A login takes a few seconds; up to three are probed at once.
 * With a window, a candidate qualifies only when a row that produced it was added in the window; the login's own rows and its anchor are always read from
 * the whole table, and the answer repeats the effective window.
 *
 * The checks and the answer are in lib/login-association-answer.ts, shared with the Linked Logins page's session route (POST /api/lookup/associate).
 */

import { NextRequest, NextResponse } from 'next/server'
import { withApiKeyAuth, addRateLimitHeaders, logApiRequest } from '@/lib/api-key-auth'
import { answerAssociate, INVALID_JSON } from '@/lib/login-association-answer'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const authResult = await withApiKeyAuth(request, ['admin', 'analyst'])
  if (!authResult.success) {
    return NextResponse.json({ success: false, error: authResult.error }, { status: authResult.status || 401 })
  }

  await logApiRequest(authResult.apiKey!, request, 'v1/lookup/associate')

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(INVALID_JSON.json, { status: INVALID_JSON.status })
  }

  const reply = await answerAssociate(body)
  const response = NextResponse.json(reply.json, { status: reply.status })
  return reply.status === 200 ? addRateLimitHeaders(response, authResult.rateLimit) : response
}
```

- [ ] **Step 6: Switch the v1 password route to the shared function**

Replace the whole of `app/api/v1/lookup/password/route.ts` with:

```ts
/**
 * Password lookup API v1
 * POST /api/v1/lookup/password   { "password": "...", "type": "email", "limit": 100, "domain": "example.com",
 *                                   "imported_after": "2026-10-05T14:37:00Z", "imported_before": "2026-10-06T00:00:00Z" }
 *
 * The logins that use exactly this password (case-sensitive), one row per login with how many sites and which (up to 5) it was seen on. "type" is
 * email (default), username, phone or any; "domain" narrows to one site. A POST body, not a query string, so the password stays out of URLs and access logs;
 * it is never logged or returned. The scan reads at most 100,000 matching rows: a more common password answers from the first rows in domain order and says
 * "partial": true (narrow it with "domain"). An exact match is pruned by the bloom filter on password, so a rare password answers in well under a second.
 * imported_after (exclusive) / imported_before (inclusive), both optional, UTC (lib/imported-range.ts): only the rows added in that window count; the answer
 * repeats the effective window.
 *
 * The checks and the answer are in lib/login-association-answer.ts, shared with the Linked Logins page's session route (POST /api/lookup/password).
 */

import { NextRequest, NextResponse } from 'next/server'
import { withApiKeyAuth, addRateLimitHeaders, logApiRequest } from '@/lib/api-key-auth'
import { answerPasswordLookup, INVALID_JSON } from '@/lib/login-association-answer'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const authResult = await withApiKeyAuth(request, ['admin', 'analyst'])
  if (!authResult.success) {
    return NextResponse.json({ success: false, error: authResult.error }, { status: authResult.status || 401 })
  }

  await logApiRequest(authResult.apiKey!, request, 'v1/lookup/password')

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(INVALID_JSON.json, { status: INVALID_JSON.status })
  }

  const reply = await answerPasswordLookup(body)
  const response = NextResponse.json(reply.json, { status: reply.status })
  return reply.status === 200 ? addRateLimitHeaders(response, authResult.rateLimit) : response
}
```

- [ ] **Step 7: Run the existing v1 route and library tests, unchanged, to prove the refactor**

Run: `npx vitest run __tests__/v1-lookup-associate-route.test.ts __tests__/v1-lookup-password-route.test.ts __tests__/login-association.test.ts __tests__/login-association-answer.test.ts`
Expected: PASS, all of them (46 + 26 + 10 = 82 tests), with no edit to the three existing test files. If a v1 test fails, fix `lib/login-association-answer.ts` (the behaviour must stay the same), never the test.

- [ ] **Step 8: Typecheck**

Run: `npm run typecheck`
Expected: no output (exit 0).

- [ ] **Step 9: Run the live probe once, because the routes were refactored**

Run: `LA_LIVE=1 npx vitest run __tests__/login-association.live.test.ts`
Expected: PASS, 12 probes found, only counts and timings printed (read-only; it reads the running ClickHouse container). If `docker inspect` fails because of the global Docker config, rerun with a scoped `DOCKER_CONFIG` pointing at an empty directory; do not edit the global config. If the container is not running, say so in the report and skip this step; the route tests above still stand.

- [ ] **Step 10: Commit**

```bash
git add lib/login-association-answer.ts __tests__/login-association-answer.test.ts app/api/v1/lookup/associate/route.ts app/api/v1/lookup/password/route.ts
git commit -m "$(cat <<'EOF'
refactor(lookup): the association and password lookups answer from one shared module

The v1 routes keep the API-key check and the request log; the checks, the pool and the answer move to lib/login-association-answer.ts so a session route can share them.

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Session routes

**Files:**
- Create: `app/api/lookup/associate/route.ts`
- Create: `app/api/lookup/password/route.ts`
- Test: `__tests__/linked-routes.test.ts`

**Interfaces:**
- Consumes: `answerAssociate`, `answerPasswordLookup`, `INVALID_JSON` from Task 1; `validateRequest` from `@/lib/auth`.
- Produces: `POST /api/lookup/associate` and `POST /api/lookup/password` with the same bodies and answers as the v1 routes, signed in by the session (401 `{ success: false, error: 'Unauthorized' }` otherwise).

- [ ] **Step 1: Write the failing test**

Create `__tests__/linked-routes.test.ts`:

```ts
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

const PW = 'Sup3rSecretPw'
const post = (handler: (r: NextRequest) => Promise<Response>, url: string, body: unknown) =>
  handler(new NextRequest(`http://localhost${url}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))
const callAssociate = (body: unknown) => post(associate, '/api/lookup/associate', body)
const callPassword = (body: unknown) => post(password, '/api/lookup/password', body)

beforeEach(() => {
  ch.calls = 0
  ch.rows = []
  ch.fail = null
  vi.mocked(validateRequest).mockResolvedValue({ id: 1, role: 'analyst' } as never)
})

describe.each([
  ['associate', callAssociate, { login: 'alice_w' }],
  ['password', callPassword, { password: PW }],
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run __tests__/linked-routes.test.ts`
Expected: FAIL, "Failed to resolve import '@/app/api/lookup/associate/route'".

- [ ] **Step 3: Write the associate session route**

Create `app/api/lookup/associate/route.ts`:

```ts
/**
 * Internal login association API (the Linked Logins page)
 * POST /api/lookup/associate
 *
 * Session-authenticated endpoint (same JWT auth as the dashboard). The body, the checks and the answer are those of POST /api/v1/lookup/associate and
 * live in lib/login-association-answer.ts: { login, site?, password?, want? } or { items: [...] } (up to 10), imported_after / imported_before at the top.
 */

import { NextRequest, NextResponse } from "next/server"
import { validateRequest } from "@/lib/auth"
import { answerAssociate, INVALID_JSON } from "@/lib/login-association-answer"

export const dynamic = "force-dynamic"

export async function POST(request: NextRequest) {
  const user = await validateRequest(request)
  if (!user) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(INVALID_JSON.json, { status: INVALID_JSON.status })
  }

  const reply = await answerAssociate(body)
  return NextResponse.json(reply.json, { status: reply.status })
}
```

- [ ] **Step 4: Write the password session route**

Create `app/api/lookup/password/route.ts`:

```ts
/**
 * Internal password lookup API (the Linked Logins page)
 * POST /api/lookup/password
 *
 * Session-authenticated endpoint (same JWT auth as the dashboard). The body, the checks and the answer are those of POST /api/v1/lookup/password and
 * live in lib/login-association-answer.ts. The password is read from the body only: it is never logged, never echoed and never put in a URL.
 */

import { NextRequest, NextResponse } from "next/server"
import { validateRequest } from "@/lib/auth"
import { answerPasswordLookup, INVALID_JSON } from "@/lib/login-association-answer"

export const dynamic = "force-dynamic"

export async function POST(request: NextRequest) {
  const user = await validateRequest(request)
  if (!user) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(INVALID_JSON.json, { status: INVALID_JSON.status })
  }

  const reply = await answerPasswordLookup(body)
  return NextResponse.json(reply.json, { status: reply.status })
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx vitest run __tests__/linked-routes.test.ts`
Expected: PASS, 8 tests (2 shared checks x 2 routes, plus 4).

- [ ] **Step 6: Typecheck and commit**

Run: `npm run typecheck`
Expected: no output (exit 0).

```bash
git add app/api/lookup/associate/route.ts app/api/lookup/password/route.ts __tests__/linked-routes.test.ts
git commit -m "$(cat <<'EOF'
feat(lookup): session routes for the association and password lookups

POST /api/lookup/associate and /password sign in with the session and answer through the shared module, as /api/lookup/counts does for the site counts.

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: The page's pure logic

**Files:**
- Create: `lib/linked-input.ts`
- Test: `__tests__/linked-input.test.ts`

**Interfaces:**
- Consumes: `csvCell` from `@/lib/csv-safe` (the formula-guarded CSV cell).
- Produces (all exported from `lib/linked-input.ts`):
  - constants `LINKED_MAX_PER_LIST = 200`, `LINKED_REQUEST_SIZE = 10`, `LINKED_MAX_LOGIN_LENGTH = 256`, `LINKED_MAX_FILE_BYTES = 2 * 1024 * 1024`, `PASSWORD_DEFAULT_LIMIT = 100`, `PASSWORD_MAX_LIMIT = 1000`, `PASSWORD_MAX_LENGTH = 256`
  - types `WantedLogin`, `PasswordType`, `Confidence`, `ConfidenceFilter`, `LinkedCandidate`, `AssociateResultJson`, `LinkedRow`, `PasswordRowJson`, `FindLinkedTarget`, `AssociateOptions`, `PasswordOptions`
  - `parseLoginList(raw: string): { logins: string[]; skipped: number }`
  - `splitChunks<T>(items: readonly T[], size: number): T[][]`
  - `cleanSite(raw: string): { ok: true; site: string } | { ok: false }` (an empty string is `{ ok: true, site: '' }`)
  - `accountPasswordFor(logins: string[], password: string): string` (the password only when exactly one login)
  - `buildAssociateBody(logins: string[], o: AssociateOptions): Record<string, unknown>`
  - `buildPasswordBody(o: PasswordOptions): Record<string, unknown>`
  - `clampLimit(raw: string): number`
  - `filterCandidates(c: LinkedCandidate[], f: ConfidenceFilter): LinkedCandidate[]`
  - `confidenceCounts(rows: LinkedRow[]): Record<ConfidenceFilter, number>`
  - `linkedCsv(rows: LinkedRow[], filter: ConfidenceFilter): string`
  - `findLinkedTarget(row: PasswordRowJson): FindLinkedTarget`

- [ ] **Step 1: Write the failing test**

Create `__tests__/linked-input.test.ts`:

```ts
import { describe, test, expect } from 'vitest'
import { ASSOCIATE_LIMITS, PASSWORD_LOOKUP_LIMITS, parseAssociateItem, parsePasswordLookup } from '@/lib/login-association'
import {
  LINKED_MAX_LOGIN_LENGTH, LINKED_MAX_PER_LIST, LINKED_REQUEST_SIZE, PASSWORD_DEFAULT_LIMIT, PASSWORD_MAX_LENGTH, PASSWORD_MAX_LIMIT,
  accountPasswordFor, buildAssociateBody, buildPasswordBody, cleanSite, clampLimit, confidenceCounts, filterCandidates, findLinkedTarget,
  linkedCsv, parseLoginList, splitChunks,
  type AssociateResultJson, type LinkedRow,
} from '@/lib/linked-input'

const PW = 'Sup3rSecretPw'

const result = (login: string, candidates: AssociateResultJson['candidates'], extra: Partial<AssociateResultJson> = {}): LinkedRow => ({
  login,
  result: { login, want: 'email', anchored: false, too_common: false, login_sites: [], candidates_total: candidates.length, candidates, errors: [], ...extra },
})

describe('the limits agree with the server', () => {
  test('the page asks for what the library accepts', () => {
    expect(LINKED_REQUEST_SIZE).toBe(ASSOCIATE_LIMITS.maxItems)
    expect(LINKED_MAX_LOGIN_LENGTH).toBe(ASSOCIATE_LIMITS.maxLoginLength)
    expect(PASSWORD_MAX_LENGTH).toBe(ASSOCIATE_LIMITS.maxPasswordLength)
    expect(PASSWORD_MAX_LENGTH).toBe(PASSWORD_LOOKUP_LIMITS.maxPasswordLength)
    expect(PASSWORD_MAX_LIMIT).toBe(PASSWORD_LOOKUP_LIMITS.maxLimit)
    expect(PASSWORD_DEFAULT_LIMIT).toBe(PASSWORD_LOOKUP_LIMITS.defaultLimit)
    expect(LINKED_MAX_PER_LIST).toBe(200)
  })
})

describe('parseLoginList', () => {
  test('one login per line, comma or semicolon, trimmed, empty ones dropped, a repeat kept once', () => {
    const { logins, skipped } = parseLoginList('alice_w\n  bob@mail.test ,carol;\r\n\nalice_w\n')
    expect(logins).toEqual(['alice_w', 'bob@mail.test', 'carol'])
    expect(skipped).toBe(0)
  })

  test('zero-width characters that ride along on a paste are removed', () => {
    expect(parseLoginList('﻿alice_w​\n').logins).toEqual(['alice_w'])
  })

  test('a login that is too long or holds a control character is skipped and counted, not sent', () => {
    const long = 'x'.repeat(LINKED_MAX_LOGIN_LENGTH + 1)
    const { logins, skipped } = parseLoginList(`ok_one\n${long}\nwith\ttab\nok_two`)
    expect(logins).toEqual(['ok_one', 'ok_two'])
    expect(skipped).toBe(2)
  })
})

describe('splitChunks', () => {
  test('cuts a list into requests of the size given, the last one shorter', () => {
    expect(splitChunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(splitChunks([], 10)).toEqual([])
  })
})

describe('cleanSite', () => {
  test.each([
    ['', ''],
    ['  Example-Site.TEST ', 'example-site.test'],
    ['https://www.example-site.test/login?x=1', 'example-site.test'],
    ['example-site.test:8443', 'example-site.test'],
  ])('%j becomes %j', (raw, site) => {
    expect(cleanSite(raw)).toEqual({ ok: true, site })
  })

  test('something that is not a host is refused', () => {
    expect(cleanSite('not a host')).toEqual({ ok: false })
    expect(cleanSite('a@b.test')).toEqual({ ok: false })
  })
})

describe('accountPasswordFor', () => {
  test('the account password goes with a run of exactly one login, never with a list', () => {
    expect(accountPasswordFor(['alice_w'], PW)).toBe(PW)
    expect(accountPasswordFor(['alice_w', 'bob'], PW)).toBe('')
    expect(accountPasswordFor([], PW)).toBe('')
  })
})

describe('buildAssociateBody', () => {
  const base = { want: 'email' as const, site: '', password: '', after: null, before: null }

  test('one item per login, with only what was set', () => {
    expect(buildAssociateBody(['alice_w', 'bob'], base)).toEqual({ items: [{ login: 'alice_w', want: 'email' }, { login: 'bob', want: 'email' }] })
  })

  test('carries the site, the password and the window when they are set', () => {
    const body = buildAssociateBody(['alice_w'], { want: 'username', site: 'example-site.test', password: PW, after: '2026-11-01T00:00:00Z', before: '2026-11-08T00:00:00Z' })
    expect(body).toEqual({
      items: [{ login: 'alice_w', want: 'username', site: 'example-site.test', password: PW }],
      imported_after: '2026-11-01T00:00:00Z',
      imported_before: '2026-11-08T00:00:00Z',
    })
  })

  test('every item it builds is one the server accepts', () => {
    const body = buildAssociateBody(['alice_w'], { want: 'phone', site: 'example-site.test', password: PW, after: null, before: null })
    for (const item of body.items as unknown[]) expect(parseAssociateItem(item).ok).toBe(true)
  })
})

describe('buildPasswordBody and clampLimit', () => {
  test('sends the password in the body with the type, the limit and only the optional parts that are set', () => {
    expect(buildPasswordBody({ password: PW, type: 'email', limit: 100, domain: '', after: null, before: null })).toEqual({ password: PW, type: 'email', limit: 100 })
    expect(buildPasswordBody({ password: PW, type: 'any', limit: 5, domain: 'example-site.test', after: '2026-11-01T00:00:00Z', before: null })).toEqual({
      password: PW, type: 'any', limit: 5, domain: 'example-site.test', imported_after: '2026-11-01T00:00:00Z',
    })
  })

  test('the body it builds is one the server accepts', () => {
    const body = buildPasswordBody({ password: PW, type: 'username', limit: 1000, domain: 'example-site.test', after: null, before: null })
    expect(parsePasswordLookup(body).ok).toBe(true)
  })

  test('the limit field is kept inside 1..1000 and falls back to the default', () => {
    expect(clampLimit('')).toBe(PASSWORD_DEFAULT_LIMIT)
    expect(clampLimit('abc')).toBe(PASSWORD_DEFAULT_LIMIT)
    expect(clampLimit('0')).toBe(PASSWORD_DEFAULT_LIMIT)
    expect(clampLimit('250.9')).toBe(250)
    expect(clampLimit('5000')).toBe(PASSWORD_MAX_LIMIT)
  })
})

describe('confidence filter', () => {
  const rows: LinkedRow[] = [
    result('alice_w', [
      { login: 'alice@mail.test', confidence: 'high', evidence: 'same password as the username on example-site.test' },
      { login: 'a.w@mail.test', confidence: 'low', evidence: 'the handle alone' },
    ]),
    result('bob', []),
    { login: 'carol', failed: 'Unauthorized' },
  ]

  test('narrows candidates to one confidence, or leaves them all', () => {
    const cands = (rows[0] as { result: AssociateResultJson }).result.candidates
    expect(filterCandidates(cands, 'all')).toHaveLength(2)
    expect(filterCandidates(cands, 'high').map(c => c.login)).toEqual(['alice@mail.test'])
    expect(filterCandidates(cands, 'medium')).toEqual([])
  })

  test('counts the candidates of all the answers by confidence, skipping failed rows', () => {
    expect(confidenceCounts(rows)).toEqual({ all: 2, high: 1, medium: 0, low: 1 })
  })
})

describe('linkedCsv', () => {
  const rows: LinkedRow[] = [
    result('alice_w', [
      { login: 'alice@mail.test', confidence: 'high', evidence: 'same password, "quoted"' },
      { login: 'a.w@mail.test', confidence: 'low', evidence: 'handle alone' },
    ], { anchored: true }),
    result('=cmd|calc', []),
    { login: 'carol', failed: 'Lookup failed (500)' },
  ]

  test('one line per candidate, one line for a login with none, one for a failed login; the header first', () => {
    const lines = linkedCsv(rows, 'all').split('\n')
    expect(lines[0]).toBe('login,want,anchored,too_common,candidate,confidence,evidence,error')
    expect(lines).toHaveLength(5)
    expect(lines[1]).toBe('"alice_w",email,true,false,"alice@mail.test",high,"same password, ""quoted""",""')
    expect(lines[4]).toBe('"carol",,,,,,,"Lookup failed (500)"')
  })

  test('follows the confidence filter, and a login left with nothing still has its line', () => {
    // With `high`: alice_w keeps her one high candidate, the formula login keeps its empty line, carol keeps her failed line.
    const lines = linkedCsv(rows, 'high').split('\n')
    expect(lines).toHaveLength(4)
    expect(lines.filter(l => l.includes('a.w@mail.test'))).toHaveLength(0)
    expect(lines[1]).toBe('"alice_w",email,true,false,"alice@mail.test",high,"same password, ""quoted""",""')
    expect(lines[2]).toBe(`"'=cmd|calc",email,false,false,"",,"",""`)
  })

  test('a login that starts like a spreadsheet formula is guarded', () => {
    expect(linkedCsv(rows, 'all')).toContain(`"'=cmd|calc"`)
  })
})

describe('findLinkedTarget', () => {
  test('an e-mail login looks for its username, anything else for its e-mail address', () => {
    expect(findLinkedTarget({ login: 'alice@mail.test', login_type: 'email', sites: 2, domains: ['a.test', 'b.test'], rows: 2 }).want).toBe('username')
    expect(findLinkedTarget({ login: 'alice_w', login_type: 'username', sites: 2, domains: ['a.test', 'b.test'], rows: 2 }).want).toBe('email')
    expect(findLinkedTarget({ login: '+15550100', login_type: 'phone', sites: 1, domains: ['a.test'], rows: 1 }).want).toBe('email')
  })

  test('the site is set only when the login was seen on exactly one site', () => {
    expect(findLinkedTarget({ login: 'alice_w', login_type: 'username', sites: 1, domains: ['example-site.test'], rows: 1 }).site).toBe('example-site.test')
    expect(findLinkedTarget({ login: 'alice_w', login_type: 'username', sites: 7, domains: ['a.test', 'b.test', 'c.test', 'd.test', 'e.test'], rows: 9 }).site).toBe('')
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run __tests__/linked-input.test.ts`
Expected: FAIL, "Failed to resolve import '@/lib/linked-input'".

- [ ] **Step 3: Write the module**

Create `lib/linked-input.ts`:

```ts
/**
 * What the Linked Logins page sends and shows (design: docs/superpowers/specs/2026-11-24-linked-logins-page-design.md): the pasted list turned into
 * requests, the answers narrowed by confidence, the CSV, and the pivot from a password row to a login lookup. The page (a client component) and the tests
 * share this file; it imports nothing that reaches the server, so the limits below are copies, and __tests__/linked-input.test.ts fails when they drift
 * from lib/login-association.ts.
 */

import { csvCell } from '@/lib/csv-safe'

/** Logins one run takes: 20 requests of 10, a few minutes at a few seconds a login. */
export const LINKED_MAX_PER_LIST = 200
/** Logins per request (ASSOCIATE_LIMITS.maxItems). */
export const LINKED_REQUEST_SIZE = 10
export const LINKED_MAX_LOGIN_LENGTH = 256
export const LINKED_MAX_FILE_BYTES = 2 * 1024 * 1024
export const PASSWORD_DEFAULT_LIMIT = 100
export const PASSWORD_MAX_LIMIT = 1000
export const PASSWORD_MAX_LENGTH = 256

export type WantedLogin = 'email' | 'username' | 'phone'
export type PasswordType = WantedLogin | 'any'
export type Confidence = 'high' | 'medium' | 'low'
export type ConfidenceFilter = 'all' | Confidence

export interface LinkedCandidate {
  login: string
  confidence: Confidence
  evidence: string
}

/** One answer of POST /api/lookup/associate (snake_case, as the route writes it). */
export interface AssociateResultJson {
  login: string
  want: WantedLogin
  anchored: boolean
  too_common: boolean
  login_sites: string[]
  candidates_total: number
  candidates: LinkedCandidate[]
  errors: string[]
}

/** A login of the run: answered, or failed with the reason (its chunk's request failed). */
export type LinkedRow = { login: string; result: AssociateResultJson } | { login: string; failed: string }

/** One row of POST /api/lookup/password. */
export interface PasswordRowJson {
  login: string
  login_type: string
  sites: number
  domains: string[]
  rows: number
}

// ── The pasted list ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Zero-width characters and the byte-order mark ride along when a list is copied from a web page or a spreadsheet. */
const INVISIBLE = /[​-‍⁠﻿]/g
const CONTROL = /[\u0000-\u001f\u007f]/

/**
 * The logins of a pasted list: one per line, comma or semicolon, trimmed, empty ones dropped, an exact repeat kept once. A login the server would
 * refuse (longer than the limit, or with a control character) is left out and counted in `skipped`, so one bad line cannot fail a request of ten.
 */
export function parseLoginList(raw: string): { logins: string[]; skipped: number } {
  const seen = new Set<string>()
  const logins: string[] = []
  let skipped = 0
  for (const piece of raw.replace(INVISIBLE, '').split(/[\r\n,;]+/)) {
    const login = piece.trim()
    if (!login || seen.has(login)) continue
    seen.add(login)
    if (login.length > LINKED_MAX_LOGIN_LENGTH || CONTROL.test(login)) {
      skipped++
      continue
    }
    logins.push(login)
  }
  return { logins, skipped }
}

export function splitChunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

const HOST = /^[a-z0-9._-]{1,253}$/

/** A site as the `domain` column stores it: lowercase, no scheme, path, port or leading www. An empty field is no site. */
export function cleanSite(raw: string): { ok: true; site: string } | { ok: false } {
  const text = raw.trim()
  if (text === '') return { ok: true, site: '' }
  const host = text
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .split(/[/?#]/)[0]
    .replace(/:\d+$/, '')
    .replace(/[A-Z]+/g, m => m.toLowerCase())
    .replace(/^www\./, '')
  return HOST.test(host) ? { ok: true, site: host } : { ok: false }
}

// ── Requests ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The account's password makes sense for one login; sent with a list it would be tried against every name. */
export function accountPasswordFor(logins: string[], password: string): string {
  return logins.length === 1 ? password : ''
}

export interface AssociateOptions {
  want: WantedLogin
  /** Already cleaned (cleanSite); '' for none. */
  site: string
  password: string
  /** The imported window as UTC instants, or null for an open end. */
  after: string | null
  before: string | null
}

export function buildAssociateBody(logins: string[], o: AssociateOptions): Record<string, unknown> {
  return {
    items: logins.map(login => ({
      login,
      want: o.want,
      ...(o.site ? { site: o.site } : {}),
      ...(o.password ? { password: o.password } : {}),
    })),
    ...(o.after ? { imported_after: o.after } : {}),
    ...(o.before ? { imported_before: o.before } : {}),
  }
}

export interface PasswordOptions {
  password: string
  type: PasswordType
  limit: number
  /** Already cleaned (cleanSite); '' for none. */
  domain: string
  after: string | null
  before: string | null
}

export function buildPasswordBody(o: PasswordOptions): Record<string, unknown> {
  return {
    password: o.password,
    type: o.type,
    limit: o.limit,
    ...(o.domain ? { domain: o.domain } : {}),
    ...(o.after ? { imported_after: o.after } : {}),
    ...(o.before ? { imported_before: o.before } : {}),
  }
}

/** The limit field as a number the route accepts: a whole number in 1..1000, the default when the field is empty or not a number. */
export function clampLimit(raw: string): number {
  const n = Math.trunc(Number(raw))
  if (!Number.isFinite(n) || n < 1) return PASSWORD_DEFAULT_LIMIT
  return Math.min(n, PASSWORD_MAX_LIMIT)
}

// ── Answers ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export function filterCandidates(candidates: LinkedCandidate[], filter: ConfidenceFilter): LinkedCandidate[] {
  return filter === 'all' ? candidates : candidates.filter(c => c.confidence === filter)
}

/** Candidates of every answered login, by confidence (a failed login has none). */
export function confidenceCounts(rows: LinkedRow[]): Record<ConfidenceFilter, number> {
  const out: Record<ConfidenceFilter, number> = { all: 0, high: 0, medium: 0, low: 0 }
  for (const row of rows) {
    if ('failed' in row) continue
    for (const c of row.result.candidates) {
      out.all++
      out[c.confidence]++
    }
  }
  return out
}

const CSV_HEADER = 'login,want,anchored,too_common,candidate,confidence,evidence,error'

/** The answers as a file, what the confidence chips show: a line per candidate, one for a login left with none, one for a login that failed. */
export function linkedCsv(rows: LinkedRow[], filter: ConfidenceFilter): string {
  const lines: string[] = []
  for (const row of rows) {
    if ('failed' in row) {
      lines.push([csvCell(row.login), '', '', '', '', '', '', csvCell(row.failed)].join(','))
      continue
    }
    const r = row.result
    const head = [csvCell(r.login), r.want, String(r.anchored), String(r.too_common)]
    const error = csvCell(r.errors.join('; '))
    const shown = filterCandidates(r.candidates, filter)
    if (shown.length === 0) {
      lines.push([...head, csvCell(''), '', csvCell(''), error].join(','))
    } else {
      for (const c of shown) lines.push([...head, csvCell(c.login), c.confidence, csvCell(c.evidence), error].join(','))
    }
  }
  return [CSV_HEADER, ...lines].join('\n')
}

// ── The pivot ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface FindLinkedTarget {
  login: string
  /** The only site the login was seen on, or '' when it was seen on several. */
  site: string
  want: WantedLogin
}

/** "Find linked" on a password row: an e-mail login looks for the username that goes with it, any other login for an e-mail address. */
export function findLinkedTarget(row: PasswordRowJson): FindLinkedTarget {
  return {
    login: row.login,
    site: row.sites === 1 && row.domains.length === 1 ? row.domains[0] : '',
    want: row.login_type === 'email' ? 'username' : 'email',
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run __tests__/linked-input.test.ts`
Expected: PASS (every test). If the CSV line assertions differ from the exact strings by a quote or a comma, correct the test's expected string to what `linkedCsv` produces only after checking that the output is a valid CSV line (one field per header column, cells quoted by `csvCell`); never loosen an assertion to `toContain`.

- [ ] **Step 5: Typecheck and commit**

Run: `npm run typecheck`
Expected: no output (exit 0).

```bash
git add lib/linked-input.ts __tests__/linked-input.test.ts
git commit -m "$(cat <<'EOF'
feat(linked): the pure logic of the Linked Logins page

List parsing, request bodies, the confidence filter, the CSV and the pivot target, with a test that fails when the limits drift from the library's.

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: The page, its components and the sidebar entry

**Files:**
- Create: `components/segmented-toggle.tsx`
- Create: `components/linked-login-results.tsx`
- Create: `components/linked-login-panel.tsx`
- Create: `components/linked-password-panel.tsx`
- Create: `app/linked/page.tsx`
- Modify: `components/app-sidebar.tsx` (the lucide import on line 3 and the Search group)
- Test: `__tests__/linked-page.test.ts`

**Interfaces:**
- Consumes: everything `lib/linked-input.ts` exports (Task 3); `/api/lookup/associate` and `/api/lookup/password` (Task 2); `ImportedWindowFilter`, `EMPTY_IMPORTED_WINDOW`, `ImportedWindowValue` from `@/components/imported-window-filter`; `localToUtcIso` from `@/lib/imported-window`; `useToast` from `@/hooks/use-toast`; `useAuth` from `@/hooks/useAuth`.
- Produces: the `/linked` page; `SegmentedToggle<T extends string>` (props `value`, `options`, `onChange`, `label`, `disabled?`); `LinkedLoginBlock` (props `row: LinkedRow`, `filter: ConfidenceFilter`, `onCopy(text, label)`); `LinkedLoginPanel` (prop `initial?: FindLinkedTarget`); `LinkedPasswordPanel` (prop `onFindLinked(target: FindLinkedTarget)`).

- [ ] **Step 1: Write the failing page test**

Create `__tests__/linked-page.test.ts` (it reads the page's source, as `site-counts-page.test.ts` does, because the app's client components cannot be rendered under the node test environment):

```ts
import { describe, test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const page = read('app/linked/page.tsx')
const loginPanel = read('components/linked-login-panel.tsx')
const passwordPanel = read('components/linked-password-panel.tsx')
const results = read('components/linked-login-results.tsx')
const sidebar = read('components/app-sidebar.tsx')

describe('Linked Logins page', () => {
  test('is in the Search group of the sidebar, below Site Directory, open to every signed-in user, and points at /linked', () => {
    const entry = sidebar.match(/\{\s*title:\s*"Linked Logins"[^}]*\}/)
    expect(entry).toBeTruthy()
    expect(entry![0]).toContain('url: "/linked"')
    expect(entry![0]).not.toContain('adminOnly')
    const searchGroup = sidebar.match(/title: "Search",[\s\S]*?items: \[([\s\S]*?)\]/)
    expect(searchGroup![1]).toContain('"Linked Logins"')
    expect(searchGroup![1].indexOf('"Linked Logins"')).toBeGreaterThan(searchGroup![1].indexOf('"Site Directory"'))
  })

  test('requires a signed-in user and has the two modes', () => {
    expect(page).toContain('useAuth(true)')
    expect(page).toContain('LinkedLoginPanel')
    expect(page).toContain('LinkedPasswordPanel')
    expect(page).toContain('onFindLinked')
  })

  test('login mode asks the session route in requests of the size the library names, with progress and a Stop', () => {
    expect(loginPanel).toContain('"/api/lookup/associate"')
    expect(loginPanel).toContain('splitChunks(logins, LINKED_REQUEST_SIZE)')
    expect(loginPanel).toContain('AbortController')
    expect(loginPanel).toContain('Stopped after ')
    expect(loginPanel).toContain('linkedCsv(rows, filter)')
  })

  test('the file input takes a .txt and nothing else', () => {
    expect(loginPanel).toContain('accept=".txt,text/plain"')
    expect(loginPanel).toMatch(/endsWith\("\.txt"\)/)
  })

  test('the account password is offered for a single login only, and is a masked field', () => {
    expect(loginPanel).toContain('accountPasswordFor(logins, password)')
    expect(loginPanel).toContain('logins.length === 1')
    expect(loginPanel).toContain('type="password"')
  })

  test('password mode asks the session route with the password in the body, masked, with a reveal', () => {
    expect(passwordPanel).toContain('"/api/lookup/password"')
    expect(passwordPanel).toContain('buildPasswordBody(')
    expect(passwordPanel).toContain('type={reveal ? "text" : "password"}')
    expect(passwordPanel).toContain('findLinkedTarget(')
    expect(passwordPanel).toContain('res.status === 408')
  })

  test('no password goes into the address bar or into browser storage', () => {
    for (const source of [page, loginPanel, passwordPanel, results]) {
      expect(source).not.toContain('localStorage')
      expect(source).not.toContain('sessionStorage')
      expect(source).not.toContain('URLSearchParams')
      expect(source).not.toContain('router.push')
      expect(source).not.toContain('window.history')
    }
    expect(passwordPanel).not.toMatch(/fetch\(`/)
    expect(passwordPanel).not.toContain('?password=')
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run __tests__/linked-page.test.ts`
Expected: FAIL, ENOENT reading `app/linked/page.tsx`.

- [ ] **Step 3: Write the toggle**

Create `components/segmented-toggle.tsx`:

```tsx
"use client"

interface SegmentedToggleProps<T extends string> {
  value: T
  options: ReadonlyArray<{ value: T; label: string }>
  onChange: (next: T) => void
  /** What the group chooses, for screen readers. */
  label: string
  disabled?: boolean
}

export function SegmentedToggle<T extends string>({ value, options, onChange, label, disabled }: SegmentedToggleProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="flex items-center gap-1 p-0.5 bg-muted rounded-md">
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          className={`flex-1 text-xs py-1.5 rounded transition-colors disabled:opacity-50 ${
            value === option.value ? "bg-background shadow-sm font-medium" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
```

- [ ] **Step 4: Write the result block**

Create `components/linked-login-results.tsx`:

```tsx
"use client"

import { useState } from "react"
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Copy, XCircle } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { filterCandidates, type Confidence, type ConfidenceFilter, type LinkedRow } from "@/lib/linked-input"

const CONFIDENCE_CLASS: Record<Confidence, string> = {
  high: "bg-green-500/10 text-green-500 border-green-500/30",
  medium: "bg-amber-500/10 text-amber-500 border-amber-500/30",
  low: "bg-muted text-muted-foreground border-border",
}

interface LinkedLoginBlockProps {
  row: LinkedRow
  filter: ConfidenceFilter
  onCopy: (text: string, label: string) => void
}

/** One login of the run: its candidates with the confidence and the evidence, the notes the answer carries, or why the lookup failed. */
export function LinkedLoginBlock({ row, filter, onCopy }: LinkedLoginBlockProps) {
  const [open, setOpen] = useState(false)

  if ("failed" in row) {
    return (
      <div className="border border-destructive/30 rounded-lg px-4 py-2.5 flex items-center gap-3">
        <XCircle className="h-4 w-4 shrink-0 text-destructive" />
        <span className="flex-1 font-mono text-xs truncate">{row.login}</span>
        <span className="text-xs text-destructive shrink-0">{row.failed}</span>
      </div>
    )
  }

  const r = row.result
  const shown = filterCandidates(r.candidates, filter)
  const hasDetail = shown.length > 0 || r.errors.length > 0 || r.login_sites.length > 0

  return (
    <div className="border rounded-lg overflow-hidden">
      <button
        type="button"
        onClick={() => hasDetail && setOpen(o => !o)}
        className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${hasDetail ? "hover:bg-muted/40 cursor-pointer" : "cursor-default"}`}
      >
        {shown.length > 0
          ? <CheckCircle2 className="h-4 w-4 shrink-0 text-green-500" />
          : <XCircle className="h-4 w-4 shrink-0 text-muted-foreground" />}
        <span className="flex-1 font-mono text-xs truncate">{r.login}</span>
        {r.too_common && <Badge variant="outline" className="text-[10px] shrink-0">too common</Badge>}
        {r.anchored && <Badge variant="outline" className="text-[10px] shrink-0">anchored</Badge>}
        {r.errors.length > 0 && (
          <Badge variant="outline" className="text-[10px] shrink-0 text-amber-500 border-amber-500/40">
            <AlertTriangle className="mr-1 h-2.5 w-2.5" />{r.errors.length} step{r.errors.length === 1 ? "" : "s"} failed
          </Badge>
        )}
        {shown.length > 0
          ? <Badge variant="secondary" className="text-xs shrink-0">{shown.length} linked</Badge>
          : <span className="text-xs text-muted-foreground shrink-0">none found</span>}
        {hasDetail && (open
          ? <ChevronUp className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          : <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />)}
      </button>

      {open && hasDetail && (
        <div className="border-t">
          {r.login_sites.length > 0 && (
            <div className="px-4 py-1.5 text-[11px] text-muted-foreground bg-muted/20 border-b">
              Known from {r.login_sites.join(", ")}
            </div>
          )}
          {shown.map((c, i) => (
            <div key={`${i}-${c.login}`} className="flex items-start gap-3 px-4 py-2 border-t first:border-t-0 hover:bg-muted/20">
              <Badge variant="outline" className={`text-[10px] shrink-0 mt-0.5 ${CONFIDENCE_CLASS[c.confidence]}`}>{c.confidence}</Badge>
              <div className="flex-1 min-w-0">
                <div className="font-mono text-xs break-all">{c.login}</div>
                <div className="text-[11px] text-muted-foreground mt-0.5">{c.evidence}</div>
              </div>
              <Button size="icon" variant="ghost" className="h-5 w-5 shrink-0" title="Copy login" onClick={() => onCopy(c.login, "Login")}>
                <Copy className="h-3 w-3" />
              </Button>
            </div>
          ))}
          {r.candidates_total > r.candidates.length && (
            <div className="px-4 py-1.5 text-[10px] text-muted-foreground border-t bg-muted/20">
              Showing the {r.candidates.length} strongest of {r.candidates_total} candidates
            </div>
          )}
          {r.errors.length > 0 && (
            <div className="px-4 py-1.5 text-[11px] text-amber-500 border-t bg-amber-500/5">
              Did not finish: {r.errors.join("; ")}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 5: Write the login panel**

Create `components/linked-login-panel.tsx`:

```tsx
"use client"

import { useRef, useState } from "react"
import { AlertTriangle, Download, Loader2, Search, Square, Upload, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/hooks/use-toast"
import { localToUtcIso } from "@/lib/imported-window"
import { ImportedWindowFilter, EMPTY_IMPORTED_WINDOW, type ImportedWindowValue } from "@/components/imported-window-filter"
import { SegmentedToggle } from "@/components/segmented-toggle"
import { LinkedLoginBlock } from "@/components/linked-login-results"
import {
  LINKED_MAX_FILE_BYTES, LINKED_MAX_PER_LIST, LINKED_REQUEST_SIZE, PASSWORD_MAX_LENGTH,
  accountPasswordFor, buildAssociateBody, cleanSite, confidenceCounts, linkedCsv, parseLoginList, splitChunks,
  type AssociateResultJson, type ConfidenceFilter, type FindLinkedTarget, type LinkedRow, type WantedLogin,
} from "@/lib/linked-input"

const WANT_OPTIONS = [
  { value: "email", label: "E-mail" },
  { value: "username", label: "Username" },
  { value: "phone", label: "Phone" },
] as const satisfies ReadonlyArray<{ value: WantedLogin; label: string }>

const CHIPS: ReadonlyArray<{ key: ConfidenceFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "high", label: "High" },
  { key: "medium", label: "Medium" },
  { key: "low", label: "Low" },
]

interface LinkedLoginPanelProps {
  /** A login to start from (the "Find linked" button of a password row). Nothing runs until the person presses the button. */
  initial?: FindLinkedTarget
}

export function LinkedLoginPanel({ initial }: LinkedLoginPanelProps) {
  const { toast } = useToast()

  const [rawInput, setRawInput] = useState(initial?.login ?? "")
  const [fileName, setFileName] = useState<string | null>(null)
  const [want, setWant] = useState<WantedLogin>(initial?.want ?? "email")
  const [siteInput, setSiteInput] = useState(initial?.site ?? "")
  const [password, setPassword] = useState("")
  const [importedWindow, setImportedWindow] = useState<ImportedWindowValue>(EMPTY_IMPORTED_WINDOW)
  const [running, setRunning] = useState(false)
  const [stopped, setStopped] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [rows, setRows] = useState<LinkedRow[]>([])
  // A way of looking at the answers: running again resets it, narrowing does not call the server.
  const [filter, setFilter] = useState<ConfidenceFilter>("all")
  const fileRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  const { logins, skipped } = parseLoginList(rawInput)
  const overLimit = logins.length > LINKED_MAX_PER_LIST
  const site = cleanSite(siteInput)
  const siteValue = site.ok ? site.site : ""
  const importedAfterIso = localToUtcIso(importedWindow.after)
  const importedBeforeIso = localToUtcIso(importedWindow.before)
  const counts = confidenceCounts(rows)
  const canRun = logins.length > 0 && !overLimit && site.ok && !running

  async function readFile(file: File) {
    if (running) return
    if (!file.name.toLowerCase().endsWith(".txt")) {
      toast({ title: "Only a .txt file", description: "Paste the logins or choose a plain .txt list.", variant: "destructive" })
      return
    }
    if (file.size > LINKED_MAX_FILE_BYTES) {
      toast({ title: "That file is too big for a list of logins", description: `Up to ${LINKED_MAX_FILE_BYTES / 1024 / 1024} MB.`, variant: "destructive" })
      return
    }
    setRawInput(await file.text())
    setFileName(file.name)
    setRows([])
  }

  async function runLookup() {
    if (!canRun) return
    const controller = new AbortController()
    abortRef.current = controller
    setRunning(true)
    setStopped(false)
    setRows([])
    setFilter("all")
    setProgress({ done: 0, total: logins.length })
    const options = {
      want,
      site: siteValue,
      password: accountPasswordFor(logins, password),
      after: importedAfterIso,
      before: importedBeforeIso,
    }
    try {
      let done = 0
      for (const chunk of splitChunks(logins, LINKED_REQUEST_SIZE)) {
        let batch: LinkedRow[]
        try {
          const res = await fetch("/api/lookup/associate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(buildAssociateBody(chunk, options)),
            signal: controller.signal,
          })
          const json = await res.json()
          if (!res.ok || !json.success) throw new Error(json.error || `Lookup failed (${res.status})`)
          batch = (json.results as AssociateResultJson[]).map(result => ({ login: result.login, result }))
        } catch (err) {
          if (controller.signal.aborted) break
          const message = err instanceof Error ? err.message : "Lookup failed"
          batch = chunk.map(login => ({ login, failed: message }))
        }
        done += chunk.length
        setRows(prev => [...prev, ...batch])
        setProgress({ done, total: logins.length })
      }
    } finally {
      setStopped(controller.signal.aborted)
      setRunning(false)
      abortRef.current = null
    }
  }

  function copy(text: string, label: string) {
    navigator.clipboard.writeText(text)
    toast({ title: `${label} copied` })
  }

  function downloadCsv() {
    const blob = new Blob([linkedCsv(rows, filter)], { type: "text/csv" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `linked-logins-${Date.now()}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex flex-1 overflow-hidden">
      {/* ── Left panel: input ── */}
      <div className="w-80 shrink-0 border-r flex flex-col p-4 gap-3 overflow-auto">
        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Look for the linked</label>
          <SegmentedToggle label="Kind of login to find" value={want} options={WANT_OPTIONS} onChange={setWant} disabled={running} />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Logins (one per line, max {LINKED_MAX_PER_LIST})
          </label>
          <Textarea
            value={rawInput}
            onChange={e => { setRawInput(e.target.value); setFileName(null) }}
            placeholder={"alice_w\nbob.example@mail.test\n+15550100\n..."}
            className="resize-none font-mono text-xs min-h-[180px]"
            spellCheck={false}
            disabled={running}
          />
          <div className="flex items-center justify-between">
            <span className={`text-[10px] ${overLimit ? "text-destructive font-medium" : "text-muted-foreground"}`}>
              {logins.length} / {LINKED_MAX_PER_LIST} logins{overLimit && " — too many"}
              {skipped > 0 && ` · ${skipped} skipped (too long or odd characters)`}
            </span>
            {rawInput && !running && (
              <button
                type="button"
                onClick={() => { setRawInput(""); setFileName(null); setRows([]) }}
                className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-0.5"
              >
                <X className="h-2.5 w-2.5" />Clear
              </button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".txt,text/plain"
            className="hidden"
            onChange={e => {
              const file = e.target.files?.[0]
              if (file) void readFile(file)
              e.target.value = ""
            }}
          />
          <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={running}>
            <Upload className="mr-1.5 h-3.5 w-3.5" />
            {fileName ? fileName : "Upload a .txt list"}
          </Button>
        </div>

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Site the logins are known from (optional)</label>
          <Input
            value={siteInput}
            onChange={e => setSiteInput(e.target.value)}
            placeholder="example.com"
            className="font-mono text-xs"
            spellCheck={false}
            disabled={running}
          />
          {!site.ok && <p className="text-[10px] text-destructive">That is not a site name. Use a host such as example.com.</p>}
        </div>

        {logins.length === 1 && (
          <div className="space-y-1">
            <label className="text-[10px] uppercase tracking-wider text-muted-foreground">A password the account is known to use (optional)</label>
            <Input
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              maxLength={PASSWORD_MAX_LENGTH}
              className="font-mono text-xs"
              disabled={running}
            />
            <p className="text-[10px] text-muted-foreground">Sent in the request body only. Never logged, never shown again.</p>
          </div>
        )}

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Only imported in a window (optional)</label>
          <div><ImportedWindowFilter value={importedWindow} onChange={setImportedWindow} /></div>
        </div>

        {overLimit && (
          <div className="flex items-start gap-2 rounded-md bg-destructive/10 border border-destructive/20 p-2">
            <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0 mt-0.5" />
            <p className="text-[11px] text-destructive">Remove {logins.length - LINKED_MAX_PER_LIST} login{logins.length - LINKED_MAX_PER_LIST === 1 ? "" : "s"} to continue.</p>
          </div>
        )}

        {running ? (
          <Button variant="outline" className="w-full" onClick={() => abortRef.current?.abort()}>
            <Square className="mr-2 h-4 w-4" />Stop
          </Button>
        ) : (
          <Button className="w-full" onClick={runLookup} disabled={!canRun}>
            <Search className="mr-2 h-4 w-4" />Find linked logins{logins.length > 0 ? ` for ${logins.length}` : ""}
          </Button>
        )}
      </div>

      {/* ── Right panel: results ── */}
      <div className="flex-1 overflow-auto p-4">
        {rows.length === 0 && !running && (
          <div className="flex h-full items-center justify-center text-muted-foreground text-sm">
            Paste logins on the left and press Find linked logins
          </div>
        )}

        {(rows.length > 0 || running) && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="secondary">
                  {running ? `Checked ${progress.done} of ${progress.total}` : `${rows.length} checked`}
                </Badge>
                {running && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                {stopped && <Badge variant="outline">Stopped after {progress.done} of {progress.total}</Badge>}
                {CHIPS.map(chip => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setFilter(chip.key)}
                    aria-pressed={filter === chip.key}
                    className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${
                      filter === chip.key ? "bg-primary/10 border-primary/40 font-medium" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {chip.label} {counts[chip.key]}
                  </button>
                ))}
              </div>
              {rows.length > 0 && (
                <Button size="sm" variant="outline" onClick={downloadCsv}>
                  <Download className="mr-1.5 h-3.5 w-3.5" />Export CSV
                </Button>
              )}
            </div>

            <div className="flex flex-col gap-2">
              {rows.map((row, i) => (
                <LinkedLoginBlock key={`${i}-${row.login}`} row={row} filter={filter} onCopy={copy} />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
```

- [ ] **Step 6: Write the password panel**

Create `components/linked-password-panel.tsx`:

```tsx
"use client"

import { useState } from "react"
import { AlertTriangle, Eye, EyeOff, Link2, Loader2, Search } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import { localToUtcIso } from "@/lib/imported-window"
import { ImportedWindowFilter, EMPTY_IMPORTED_WINDOW, type ImportedWindowValue } from "@/components/imported-window-filter"
import { SegmentedToggle } from "@/components/segmented-toggle"
import {
  PASSWORD_DEFAULT_LIMIT, PASSWORD_MAX_LENGTH, PASSWORD_MAX_LIMIT, buildPasswordBody, cleanSite, clampLimit, findLinkedTarget,
  type FindLinkedTarget, type PasswordRowJson, type PasswordType,
} from "@/lib/linked-input"

const TYPE_OPTIONS = [
  { value: "email", label: "E-mail" },
  { value: "username", label: "Username" },
  { value: "phone", label: "Phone" },
  { value: "any", label: "Any" },
] as const satisfies ReadonlyArray<{ value: PasswordType; label: string }>

type PasswordResult =
  | { kind: "rows"; rows: PasswordRowJson[]; hasMore: boolean; partial: boolean }
  | { kind: "timeout" }

interface LinkedPasswordPanelProps {
  /** "Find linked" on a row: the page switches to login mode with this login filled in. */
  onFindLinked: (target: FindLinkedTarget) => void
}

export function LinkedPasswordPanel({ onFindLinked }: LinkedPasswordPanelProps) {
  const { toast } = useToast()

  const [password, setPassword] = useState("")
  const [reveal, setReveal] = useState(false)
  const [type, setType] = useState<PasswordType>("email")
  const [domainInput, setDomainInput] = useState("")
  const [limitInput, setLimitInput] = useState(String(PASSWORD_DEFAULT_LIMIT))
  const [importedWindow, setImportedWindow] = useState<ImportedWindowValue>(EMPTY_IMPORTED_WINDOW)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<PasswordResult | null>(null)

  const domain = cleanSite(domainInput)
  const canRun = password !== "" && domain.ok && !loading

  async function runLookup() {
    if (!canRun || !domain.ok) return
    setLoading(true)
    setResult(null)
    try {
      const res = await fetch("/api/lookup/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPasswordBody({
          password,
          type,
          limit: clampLimit(limitInput),
          domain: domain.site,
          after: localToUtcIso(importedWindow.after),
          before: localToUtcIso(importedWindow.before),
        })),
      })
      const json = await res.json()
      if (res.status === 408) {
        setResult({ kind: "timeout" })
        return
      }
      if (!res.ok || !json.success) throw new Error(json.error || `Lookup failed (${res.status})`)
      setResult({ kind: "rows", rows: json.results as PasswordRowJson[], hasMore: Boolean(json.has_more), partial: Boolean(json.partial) })
    } catch (err) {
      toast({ title: "Lookup failed", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-1 overflow-hidden">
      {/* ── Left panel: input ── */}
      <div className="w-80 shrink-0 border-r flex flex-col p-4 gap-3 overflow-auto">
        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Password (exact, case-sensitive)</label>
          <div className="flex items-center gap-1">
            <Input
              type={reveal ? "text" : "password"}
              autoComplete="new-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              maxLength={PASSWORD_MAX_LENGTH}
              className="font-mono text-xs"
              spellCheck={false}
              onKeyDown={e => { if (e.key === "Enter") void runLookup() }}
            />
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" title={reveal ? "Hide" : "Show"} onClick={() => setReveal(r => !r)}>
              {reveal ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </div>
          <p className="text-[10px] text-muted-foreground">Sent in the request body only. Never logged, never put in the address, never shown again.</p>
        </div>

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Kind of login</label>
          <SegmentedToggle label="Kind of login" value={type} options={TYPE_OPTIONS} onChange={setType} disabled={loading} />
        </div>

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Only on this site (optional)</label>
          <Input value={domainInput} onChange={e => setDomainInput(e.target.value)} placeholder="example.com" className="font-mono text-xs" spellCheck={false} />
          {!domain.ok && <p className="text-[10px] text-destructive">That is not a site name. Use a host such as example.com.</p>}
        </div>

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Logins to show (1 to {PASSWORD_MAX_LIMIT})</label>
          <Input type="number" min={1} max={PASSWORD_MAX_LIMIT} value={limitInput} onChange={e => setLimitInput(e.target.value)} className="text-xs" />
        </div>

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Only imported in a window (optional)</label>
          <div><ImportedWindowFilter value={importedWindow} onChange={setImportedWindow} /></div>
        </div>

        <Button className="w-full" onClick={runLookup} disabled={!canRun}>
          {loading
            ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Looking up…</>
            : <><Search className="mr-2 h-4 w-4" />Find logins</>}
        </Button>
      </div>

      {/* ── Right panel: results ── */}
      <div className="flex-1 overflow-auto p-4">
        {!result && !loading && (
          <div className="flex h-full items-center justify-center text-muted-foreground text-sm">
            Enter a password on the left and press Find logins
          </div>
        )}
        {loading && (
          <div className="flex h-full items-center justify-center gap-2 text-muted-foreground text-sm">
            <Loader2 className="h-5 w-5 animate-spin" />Looking for the logins that use it…
          </div>
        )}

        {result?.kind === "timeout" && (
          <div className="flex items-start gap-2 rounded-md bg-amber-500/10 border border-amber-500/30 p-3">
            <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
            <p className="text-sm">This password is too common to scan in time. Narrow it with a site and try again.</p>
          </div>
        )}

        {result?.kind === "rows" && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="secondary">{result.rows.length} login{result.rows.length === 1 ? "" : "s"}</Badge>
              {result.hasMore && <Badge variant="outline">more exist than the limit shows</Badge>}
            </div>
            {result.partial && (
              <div className="flex items-start gap-2 rounded-md bg-amber-500/10 border border-amber-500/30 p-3">
                <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                <p className="text-sm">
                  The scan stopped at 100,000 matching rows, so this is the start of a longer list. Narrow it with a site to see the rest.
                </p>
              </div>
            )}
            {result.rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">No login uses this password.</p>
            ) : (
              <div className="border rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40">
                    <tr className="text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-1.5 font-medium">Login</th>
                      <th className="px-3 py-1.5 font-medium">Type</th>
                      <th className="px-3 py-1.5 font-medium text-right">Sites</th>
                      <th className="px-3 py-1.5 font-medium">Seen on</th>
                      <th className="px-3 py-1.5 font-medium text-right">Rows</th>
                      <th className="px-3 py-1.5 w-28" />
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((row, i) => (
                      <tr key={`${i}-${row.login}`} className="border-t hover:bg-muted/20">
                        <td className="px-3 py-1.5 font-mono max-w-[220px] truncate" title={row.login}>{row.login}</td>
                        <td className="px-3 py-1.5 text-muted-foreground">{row.login_type || "—"}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{row.sites}</td>
                        <td className="px-3 py-1.5 font-mono max-w-[240px] truncate text-muted-foreground" title={row.domains.join(", ")}>{row.domains.join(", ")}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{row.rows}</td>
                        <td className="px-3 py-1.5">
                          <Button size="sm" variant="ghost" className="h-6 text-[11px]" onClick={() => onFindLinked(findLinkedTarget(row))}>
                            <Link2 className="mr-1 h-3 w-3" />Find linked
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
```

- [ ] **Step 7: Write the page**

Create `app/linked/page.tsx`:

```tsx
"use client"
export const dynamic = "force-dynamic"

import { useState } from "react"
import { Link2 } from "lucide-react"
import { useAuth } from "@/hooks/useAuth"
import { SegmentedToggle } from "@/components/segmented-toggle"
import { LinkedLoginPanel } from "@/components/linked-login-panel"
import { LinkedPasswordPanel } from "@/components/linked-password-panel"
import type { FindLinkedTarget } from "@/lib/linked-input"

type Mode = "login" | "password"

const MODES = [
  { value: "login", label: "Login → linked identities" },
  { value: "password", label: "Password → logins" },
] as const satisfies ReadonlyArray<{ value: Mode; label: string }>

export default function LinkedLoginsPage() {
  useAuth(true)
  const [mode, setMode] = useState<Mode>("login")
  // "Find linked" hands a login to a fresh login panel: the key remounts it, so its fields start from the login.
  const [prefill, setPrefill] = useState<{ key: number; initial?: FindLinkedTarget }>({ key: 0 })

  function findLinked(target: FindLinkedTarget) {
    setPrefill(p => ({ key: p.key + 1, initial: target }))
    setMode("login")
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b px-6 py-5 flex flex-col gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Link2 className="h-5 w-5 text-primary" />
            Linked Logins
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Which other logins belong to the same account, and which logins use a password. Heuristics with the evidence shown, not proof.
          </p>
        </div>
        <div className="max-w-md">
          <SegmentedToggle label="Lookup" value={mode} options={MODES} onChange={setMode} />
        </div>
      </div>

      {/* Both panels stay mounted, so switching modes keeps what was typed and found. */}
      <div className={mode === "login" ? "contents" : "hidden"}>
        <LinkedLoginPanel key={prefill.key} initial={prefill.initial} />
      </div>
      <div className={mode === "password" ? "contents" : "hidden"}>
        <LinkedPasswordPanel onFindLinked={findLinked} />
      </div>
    </div>
  )
}
```

- [ ] **Step 8: Add the sidebar entry**

In `components/app-sidebar.tsx`, change the lucide import on line 3 by adding `Link2` after `Library`:

```tsx
import { Upload, Database, Settings, Users, LucideIcon, Key, BookOpen, ClipboardList, FileText, Radio, ShieldAlert, Search, Shield, Inbox, Bookmark, BarChart3, Library, Link2 } from "lucide-react"
```

and in the Search group add the entry directly after Site Directory:

```tsx
      { title: "Site Directory", url: "/directory",  icon: Library },
      { title: "Linked Logins", url: "/linked", icon: Link2 },
```

- [ ] **Step 9: Run the page test, typecheck and lint**

Run: `npx vitest run __tests__/linked-page.test.ts`
Expected: PASS, 7 tests.

Run: `npm run typecheck`
Expected: no output (exit 0). If `as const satisfies` is rejected by the repo's TypeScript version, drop the `satisfies` clause and annotate the constant as `ReadonlyArray<{ value: WantedLogin; label: string }>` (and likewise for `TYPE_OPTIONS` and `MODES`); the generic `SegmentedToggle` still infers its type.

Run: `npm run lint`
Expected: no errors in the new files (warnings that already exist elsewhere are not this task's).

- [ ] **Step 10: Commit**

```bash
git add components/segmented-toggle.tsx components/linked-login-results.tsx components/linked-login-panel.tsx components/linked-password-panel.tsx app/linked/page.tsx components/app-sidebar.tsx __tests__/linked-page.test.ts
git commit -m "$(cat <<'EOF'
feat(linked): the Linked Logins page

Login mode runs a pasted list through /api/lookup/associate in requests of ten with a Stop, shows each login's candidates with their confidence and evidence, and exports the CSV; password mode shows the logins that use a password and hands one to login mode. The password stays in the request body.

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Docs, spec status, full check

**Files:**
- Modify: `README.md` (the Features list after the "Site directory" bullet; the end of "Login association and password lookup")
- Modify: `app/docs/page.tsx` (the associate description)
- Modify: `docs/superpowers/specs/2026-11-24-linked-logins-page-design.md` (status line and the pivot sentence)

**Interfaces:** none.

- [ ] **Step 1: README: the feature bullet**

In `README.md`, after the "Site directory" bullet (the line that ends with ``(`lib/site-directory.ts`, page `/directory`)``), add a new bullet on the next line:

```markdown
- **Linked logins** — the login association and password lookups as a page (`/linked`, no API key needed): paste up to 200 logins, or upload a `.txt` list, and see which e-mail, username or phone belongs to the same account, each candidate with a confidence (high, medium, low) and the evidence behind it, narrowed by confidence chips and exported as CSV; or enter a password and see the logins that use it, with a button that takes a login to the first lookup. The list runs in requests of 10 with a Stop button. These are heuristics, not proof (`lib/login-association.ts`, `lib/login-association-answer.ts`, `POST /api/lookup/associate` and `/password`, the same bodies as the v1 routes)
```

- [ ] **Step 2: README: the paragraph in the association section**

In `README.md`, change the end of the "Login association and password lookup" section. Find:

```markdown
`docs/superpowers/specs/2026-10-18-login-association-design.md`.

### Imported window (`imported_after` / `imported_before`)
```

and replace it with:

```markdown
`docs/superpowers/specs/2026-10-18-login-association-design.md`.

The Linked Logins page (`/linked`) runs both lookups from the app without an API key: it signs in with the session and calls `POST /api/lookup/associate` and `POST /api/lookup/password`, which take the same bodies and answer the same way as the v1 routes (the checks are shared in `lib/login-association-answer.ts`). The page sends a pasted list in requests of 10, three logins at a time on the server, so a list of 200 takes a few minutes; the Stop button ends a run early and keeps what has been answered. A password typed on the page travels in the request body only, is masked, and is never logged, stored in the browser or put in the address. Design: `docs/superpowers/specs/2026-11-24-linked-logins-page-design.md`.

### Imported window (`imported_after` / `imported_before`)
```

- [ ] **Step 3: In-app API docs: one sentence**

In `app/docs/page.tsx`, in the associate section's description, find the exact text

```
(high, medium or low) and the evidence behind it. These are heuristics, not proof.
```

and replace it with

```
(high, medium or low) and the evidence behind it. These are heuristics, not proof. The Linked Logins page (<code>/linked</code>) runs this lookup and the password lookup in the app, with no key.
```

- [ ] **Step 4: Spec: status and the one decision the spec did not state**

In `docs/superpowers/specs/2026-11-24-linked-logins-page-design.md`:

Replace the start of the Status line, `Status: **design approved 2026-11-24, not built.**`, with `Status: **stage 1 built on 2026-11-24 (branch feat/linked-logins-page); stage 2 not built.**`

In the "Password mode" bullet that begins `- Each login row has **Find linked**`, append this sentence at its end: ` The lookup asks for the other kind of login: a username for an e-mail login, an e-mail address for any other.`

- [ ] **Step 5: Run the whole gate**

Run: `npm run typecheck`
Expected: no output (exit 0).

Run: `npm test`
Expected: every test passes (the three new files and the unchanged existing ones; live tests are skipped without their env flags).

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add README.md app/docs/page.tsx docs/superpowers/specs/2026-11-24-linked-logins-page-design.md
git commit -m "$(cat <<'EOF'
docs(linked): README, in-app docs and spec status for the Linked Logins page

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
EOF
)"
```

- [ ] **Step 7: Report**

Report the commits (`git log --oneline main..HEAD`), the test counts, and the following open items for the owner, without doing them:
- The page has not been looked at in a browser: `next dev` cannot hydrate this app (CSP), so a visual check needs a candidate image built and rehearsed (`docker-compose.rehearsal.yml` with `REHEARSAL_APP_IMAGE`). Offer it.
- Merge to main, push and deploy (tag the running image first) are the owner's call.
- Stage 2 (cluster expansion) starts with its measurement note.
