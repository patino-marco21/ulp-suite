# Linked Logins overview, slice 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the stage 1 Linked Logins page into one box that recognizes what is pasted (Auto "look for", phones, odd lines, a Password chip), add a "Run the rest" button, and add the counted group of the overview (exposure, sites, passwords it uses, and a counted summary for a password), opened per row in a dialog.

**Architecture:** A new `lib/login-counted.ts` holds the counted SQL (one capped scan per login, measured) and its aggregation; `answerCounted` in `lib/login-association-answer.ts` shapes the answer for one new session route, `POST /api/lookup/counted`. `lib/linked-input.ts` gains input recognition. The two stage 1 panels merge into one `components/linked-panel.tsx`; a dialog component shows the card. Slice 2 (inferred group) and slice 3 (hops) are not in this plan.

**Tech Stack:** Next.js (app router, client components), TypeScript, Vitest, ClickHouse, Tailwind + the repo's `components/ui`, lucide-react.

Spec: `docs/superpowers/specs/2026-11-24-linked-logins-page-design.md` (section "The overview"). Measurement: `.scratch/linked-logins-page/measurement-counted.md` (git-ignored; its numbers are in the spec).

## Global Constraints

- The repo is public: tests, docs and comments use made-up logins, sites and passwords only (`alice_w`, `mail.test`, `example-site.test`, `Sup3rSecretPw`). Live tests print counts and timings only.
- A password is sent in a POST body only. It is never logged, never echoed in an error, never put in a URL, `localStorage` or `sessionStorage`. The password field is NOT masked (the owner's call: the app runs on one local machine); nothing else about passwords changes.
- Counted queries: ONE scan per login, `GROUP BY domain, password` with the library's settings and a SQL `LIMIT 500` (`max_rows_to_group_by = 500`, `group_by_overflow_mode = 'break'`). The LIMIT is required: without it a common handle returned 53,127 groups (7.3 MB). A login with 500 or more groups is `capped` and its numbers are lower bounds ("at least").
- A password summary scans at most 100,000 matching rows (the password lookup's own cap) and says "at least" when it hits it.
- The counted group is all-time: the imported-window filter does not apply to it, and the card says so.
- `LINKED_MAX_PER_LIST` = 200 logins per run; requests of 10 (`ASSOCIATE_LIMITS.maxItems`); the session routes allow any signed-in user.
- Intake and uploads are `.txt` only.
- Use `console.warn`/`console.error` for anything that must reach `docker logs`.
- ClickHouse changes are proven on the real ClickHouse: the live test in Task 4 and the deploy smoke in Task 7 are part of the gate, not optional.
- Commit messages end with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Work on branch `feat/linked-logins-page` in the primary checkout (`/home/cole/Desktop/ulp-suite`). Docker commands use a scoped `DOCKER_CONFIG` directory holding `{}` in `config.json` (the global Docker config is broken). `docker compose` runs from the primary checkout only.

## File Structure

| File | Responsibility |
|---|---|
| `lib/linked-input.ts` (rewrite) | Pure page logic: input recognition (`parseInputList`, `classifyLogin`, `cleanPhone`, `autoWant`), request bodies, rest-of-run, filters, CSV, pivot, the counted JSON types |
| `lib/login-association.ts` (modify, 2 words) | Export `SET` and `capped` so the counted SQL shares the library's settings |
| `lib/login-counted.ts` (create) | The counted SQL and aggregation for a login and for a password |
| `lib/login-association-answer.ts` (modify) | `answerCounted` |
| `app/api/lookup/counted/route.ts` (create) | Session route |
| `components/linked-login-results.tsx` (modify) | Row block gains an Overview button |
| `components/linked-password-results.tsx` (create) | Password mode results: counted summary + logins table |
| `components/linked-overview-card.tsx` (create) | The overview dialog (counted group) |
| `components/linked-panel.tsx` (create) | The one panel: box, chip, options, runs, results |
| `components/linked-login-panel.tsx`, `components/linked-password-panel.tsx` (delete) | Replaced by the one panel |
| `app/linked/page.tsx` (rewrite) | Header and the panel |
| `__tests__/linked-input.test.ts`, `login-counted.test.ts`, `login-counted-answer.test.ts`, `linked-routes.test.ts`, `login-counted.live.test.ts`, `linked-page.test.ts` | Tests |
| `README.md`, the spec | Docs |

---

### Task 1: Input recognition and request building in `lib/linked-input.ts`

**Files:**
- Modify (full rewrite): `lib/linked-input.ts`
- Modify (full rewrite): `__tests__/linked-input.test.ts`

**Interfaces:**
- Produces (new or changed, all exported from `lib/linked-input.ts`):
  - types `LoginKind = 'email' | 'username' | 'phone'`, `WantChoice = 'auto' | WantedLogin`, `InputMode = 'auto' | 'password'`, `LoginEntry { login: string; kind: LoginKind }`, `ParsedInput { entries: LoginEntry[]; skippedSites: string[]; skipped: number }`
  - `classifyLogin(login: string): LoginKind`, `cleanPhone(raw: string): string`, `parseInputList(raw: string): ParsedInput`, `kindCounts(entries): Record<LoginKind, number>`, `describeKinds(c: Record<LoginKind, number>): string`, `autoWant(kind: LoginKind): WantedLogin`, `loginKey(login: string): string`
  - `accountPasswordFor(entries: LoginEntry[], password: string): string` (was `string[]`)
  - `buildAssociateBody(entries: LoginEntry[], o: AssociateOptions)` with `AssociateOptions.want: WantChoice` (was `WantedLogin`, and `string[]`)
  - `remainingEntries(entries: LoginEntry[], rows: LinkedRow[]): LoginEntry[]`, `keepAnswered(rows: LinkedRow[]): LinkedRow[]`
  - `formatDay(ts: string | null): string`
  - counted JSON types `CountedSiteJson`, `CountedPasswordJson`, `CountedLoginJson`, `CountedPasswordSiteJson`, `CountedPasswordSummaryJson`
  - removed: `parseLoginList` (replaced by `parseInputList`)
  - unchanged: `splitChunks`, `cleanSite`, `buildPasswordBody`, `clampLimit`, `filterCandidates`, `confidenceCounts`, `linkedCsv`, `findLinkedTarget` and all constants.

- [ ] **Step 1: Write the failing test (replace the whole file)**

Replace `__tests__/linked-input.test.ts` with:

```ts
import { describe, test, expect } from 'vitest'
import { ASSOCIATE_LIMITS, PASSWORD_LOOKUP_LIMITS, parseAssociateItem, parsePasswordLookup } from '@/lib/login-association'
import {
  LINKED_MAX_LOGIN_LENGTH, LINKED_MAX_PER_LIST, LINKED_REQUEST_SIZE, PASSWORD_DEFAULT_LIMIT, PASSWORD_MAX_LENGTH, PASSWORD_MAX_LIMIT,
  accountPasswordFor, autoWant, buildAssociateBody, buildPasswordBody, classifyLogin, cleanPhone, cleanSite, clampLimit, confidenceCounts,
  describeKinds, filterCandidates, findLinkedTarget, formatDay, keepAnswered, kindCounts, linkedCsv, loginKey, parseInputList,
  remainingEntries, splitChunks,
  type AssociateResultJson, type LinkedRow, type LoginEntry,
} from '@/lib/linked-input'

const PW = 'Sup3rSecretPw'

const result = (login: string, candidates: AssociateResultJson['candidates'], extra: Partial<AssociateResultJson> = {}): LinkedRow => ({
  login,
  result: { login, want: 'email', anchored: false, too_common: false, login_sites: [], candidates_total: candidates.length, candidates, errors: [], ...extra },
})
const entry = (login: string, kind: LoginEntry['kind'] = 'username'): LoginEntry => ({ login, kind })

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

describe('classifyLogin and cleanPhone', () => {
  test.each([
    ['alice@mail.test', 'email'],
    ['alice_w', 'username'],
    ['john.smith', 'username'],
    ['+1 (555) 010-0100', 'phone'],
    ['555-010-0100', 'phone'],
    ['00155501000', 'phone'],
    ['12345', 'username'],
  ])('%j is a %s', (login, kind) => {
    expect(classifyLogin(login)).toBe(kind)
  })

  test('a phone is cleaned of spaces, dashes, dots and brackets, keeping the digits and a leading +', () => {
    expect(cleanPhone('+1 (555) 010-0100')).toBe('+15550100100')
    expect(cleanPhone('555.010.0100')).toBe('5550100100')
    expect(cleanPhone('00155501000')).toBe('00155501000')
  })
})

describe('parseInputList', () => {
  test('one login per line, trimmed, empty ones dropped, a repeat (ignoring ASCII case) kept once', () => {
    const { entries, skipped, skippedSites } = parseInputList('alice_w\n  bob@mail.test \n\nALICE_W\ncarol\n')
    expect(entries).toEqual([entry('alice_w'), entry('bob@mail.test', 'email'), entry('carol')])
    expect(skipped).toBe(0)
    expect(skippedSites).toEqual([])
  })

  test('commas and semicolons separate logins on one line, unless the line carries a password after a colon', () => {
    expect(parseInputList('alice_w, bob; carol').entries.map(e => e.login)).toEqual(['alice_w', 'bob', 'carol'])
    expect(parseInputList('alice_w:pa,ss').entries.map(e => e.login)).toEqual(['alice_w'])
  })

  test('mailto:, <angle brackets> and quotes are removed', () => {
    expect(parseInputList('mailto:alice@mail.test\n<bob@mail.test>\n"carol@mail.test"').entries.map(e => e.login)).toEqual([
      'alice@mail.test', 'bob@mail.test', 'carol@mail.test',
    ])
  })

  test('a password after a colon is dropped and never kept', () => {
    const { entries } = parseInputList(`alice@mail.test:${PW}\nalice_w:${PW}`)
    expect(entries).toEqual([entry('alice@mail.test', 'email'), entry('alice_w')])
    expect(JSON.stringify(entries)).not.toContain(PW)
  })

  test('phones are recognized and cleaned', () => {
    expect(parseInputList('+1 (555) 010-0100\n555-010-0100').entries).toEqual([entry('+15550100100', 'phone'), entry('5550100100', 'phone')])
  })

  test('a line that is only a site or a URL is skipped and listed; a dotted username is not a site', () => {
    const { entries, skippedSites } = parseInputList('https://www.corp.example/login\nwww.corp.example\ncorp.example/login\njohn.smith')
    expect(entries).toEqual([entry('john.smith')])
    expect(skippedSites).toEqual(['https://www.corp.example/login', 'www.corp.example', 'corp.example/login'])
  })

  test('zero-width characters that ride along on a paste are removed', () => {
    expect(parseInputList('﻿alice_w​\n').entries).toEqual([entry('alice_w')])
  })

  test('a login that is too long or holds a control character is skipped and counted, not sent', () => {
    const long = 'x'.repeat(LINKED_MAX_LOGIN_LENGTH + 1)
    const { entries, skipped } = parseInputList(`ok_one\n${long}\nwith\ttab\nok_two`)
    expect(entries.map(e => e.login)).toEqual(['ok_one', 'ok_two'])
    expect(skipped).toBe(2)
  })
})

describe('kinds, Auto and the rest of a run', () => {
  const entries = [entry('alice@mail.test', 'email'), entry('bob'), entry('carol'), entry('+15550100100', 'phone')]

  test('counts and describes what was recognized', () => {
    const c = kindCounts(entries)
    expect(c).toEqual({ email: 1, username: 2, phone: 1 })
    expect(describeKinds(c)).toBe('1 e-mail · 2 usernames · 1 phone')
    expect(describeKinds({ email: 0, username: 0, phone: 0 })).toBe('')
  })

  test('Auto looks for the username of an e-mail login and for an e-mail address for anything else', () => {
    expect(autoWant('email')).toBe('username')
    expect(autoWant('username')).toBe('email')
    expect(autoWant('phone')).toBe('email')
  })

  test('the rest of a run is every login without a good answer: failed ones and ones never reached', () => {
    const rows: LinkedRow[] = [result('alice@mail.test', []), { login: 'bob', failed: 'Lookup failed (500)' }]
    expect(remainingEntries(entries, rows).map(e => e.login)).toEqual(['bob', 'carol', '+15550100100'])
    expect(keepAnswered(rows).map(r => r.login)).toEqual(['alice@mail.test'])
    expect(remainingEntries(entries, [result('ALICE@mail.test', [])]).map(e => e.login)).not.toContain('alice@mail.test')
  })

  test('loginKey folds ASCII case only', () => {
    expect(loginKey('Alice@Mail.TEST')).toBe('alice@mail.test')
    expect(loginKey('ÉLISE')).toBe('Élise')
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
    expect(accountPasswordFor([entry('alice_w')], PW)).toBe(PW)
    expect(accountPasswordFor([entry('alice_w'), entry('bob')], PW)).toBe('')
    expect(accountPasswordFor([], PW)).toBe('')
  })
})

describe('buildAssociateBody', () => {
  const base = { want: 'email' as const, site: '', password: '', after: null, before: null }

  test('one item per login, with only what was set', () => {
    expect(buildAssociateBody([entry('alice_w'), entry('bob')], base)).toEqual({ items: [{ login: 'alice_w', want: 'email' }, { login: 'bob', want: 'email' }] })
  })

  test('Auto asks per login: the username of an e-mail login, an e-mail address for any other', () => {
    const body = buildAssociateBody([entry('alice@mail.test', 'email'), entry('bob'), entry('+15550100100', 'phone')], { ...base, want: 'auto' })
    expect(body.items).toEqual([
      { login: 'alice@mail.test', want: 'username' },
      { login: 'bob', want: 'email' },
      { login: '+15550100100', want: 'email' },
    ])
  })

  test('carries the site, the password and the window when they are set', () => {
    const body = buildAssociateBody([entry('alice_w')], { want: 'username', site: 'example-site.test', password: PW, after: '2026-11-01T00:00:00Z', before: '2026-11-08T00:00:00Z' })
    expect(body).toEqual({
      items: [{ login: 'alice_w', want: 'username', site: 'example-site.test', password: PW }],
      imported_after: '2026-11-01T00:00:00Z',
      imported_before: '2026-11-08T00:00:00Z',
    })
  })

  test('every item it builds is one the server accepts', () => {
    const body = buildAssociateBody([entry('alice@mail.test', 'email'), entry('+15550100100', 'phone')], { want: 'auto', site: 'example-site.test', password: PW, after: null, before: null })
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

describe('findLinkedTarget and formatDay', () => {
  test('an e-mail login looks for its username, anything else for its e-mail address', () => {
    expect(findLinkedTarget({ login: 'alice@mail.test', login_type: 'email', sites: 2, domains: ['a.test', 'b.test'], rows: 2 }).want).toBe('username')
    expect(findLinkedTarget({ login: 'alice_w', login_type: 'username', sites: 2, domains: ['a.test', 'b.test'], rows: 2 }).want).toBe('email')
    expect(findLinkedTarget({ login: '+15550100', login_type: 'phone', sites: 1, domains: ['a.test'], rows: 1 }).want).toBe('email')
  })

  test('the site is set only when the login was seen on exactly one site', () => {
    expect(findLinkedTarget({ login: 'alice_w', login_type: 'username', sites: 1, domains: ['example-site.test'], rows: 1 }).site).toBe('example-site.test')
    expect(findLinkedTarget({ login: 'alice_w', login_type: 'username', sites: 7, domains: ['a.test', 'b.test', 'c.test', 'd.test', 'e.test'], rows: 9 }).site).toBe('')
  })

  test('a timestamp is shown as its day, and nothing as a dash', () => {
    expect(formatDay('2026-11-02 10:12:13')).toBe('2026-11-02')
    expect(formatDay(null)).toBe('—')
    expect(formatDay('')).toBe('—')
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run __tests__/linked-input.test.ts`
Expected: FAIL, the new names (`parseInputList`, `classifyLogin`, ...) are not exported by `@/lib/linked-input`.

- [ ] **Step 3: Rewrite the module**

Replace `lib/linked-input.ts` with:

```ts
/**
 * What the Linked Logins page sends and shows (design: docs/superpowers/specs/2026-11-24-linked-logins-page-design.md): the pasted text turned into
 * logins of a recognized kind, the requests, the answers narrowed by confidence, the CSV, and the pivot from a password row to a login lookup. The page
 * (a client component) and the tests share this file; it imports nothing that reaches the server, so the limits below are copies, and
 * __tests__/linked-input.test.ts fails when they drift from lib/login-association.ts.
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
/** Lines that were only a site, listed above the results (the rest are counted in the note). */
export const LINKED_MAX_SKIPPED_SHOWN = 20

export type WantedLogin = 'email' | 'username' | 'phone'
export type PasswordType = WantedLogin | 'any'
export type Confidence = 'high' | 'medium' | 'low'
export type ConfidenceFilter = 'all' | Confidence
export type LoginKind = 'email' | 'username' | 'phone'
/** What to look for: Auto decides per login, the others fix it for the whole run. */
export type WantChoice = 'auto' | WantedLogin
/** How the box is read: as logins (kinds recognized), or as one password. */
export type InputMode = 'auto' | 'password'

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

/** POST /api/lookup/counted with { login }. When `capped`, every number is a lower bound. */
export interface CountedSiteJson {
  domain: string
  rows: number
  login_types: string[]
  passwords: number
  first_at: string
  last_at: string
}
export interface CountedPasswordJson {
  password: string
  sites: number
  rows: number
  domains: string[]
}
export interface CountedLoginJson {
  success: true
  kind: 'login'
  login: string
  capped: boolean
  rows: number
  sites: number
  passwords: number
  first_at: string | null
  last_at: string | null
  top_sites: CountedSiteJson[]
  password_list: CountedPasswordJson[]
}

/** POST /api/lookup/counted with { password }. */
export interface CountedPasswordSiteJson {
  domain: string
  rows: number
  logins: number
}
export interface CountedPasswordSummaryJson {
  success: true
  kind: 'password'
  capped: boolean
  rows: number
  logins: number
  sites: number
  first_at: string | null
  last_at: string | null
  top_sites: CountedPasswordSiteJson[]
}

// ── Recognizing what was pasted ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface LoginEntry {
  login: string
  kind: LoginKind
}

export interface ParsedInput {
  entries: LoginEntry[]
  /** Lines that were only a site or a URL: listed above the results, never looked up. */
  skippedSites: string[]
  /** Lines the server would refuse (longer than the limit, or with a control character). */
  skipped: number
}

/** Zero-width characters and the byte-order mark ride along when a list is copied from a web page or a spreadsheet. */
const INVISIBLE = /[​-‍⁠﻿]/g
const CONTROL = /[\u0000-\u001f\u007f]/
const PHONE = /^(\+|00)?\d{7,15}$/
const PHONE_SEPARATORS = /[\s().-]/g

/** ASCII-only case folding, as ClickHouse's lower() does: a login is matched ignoring ASCII case and nothing else. */
export function loginKey(login: string): string {
  return login.replace(/[A-Z]+/g, m => m.toLowerCase())
}

/** An `@` between two non-empty parts is an e-mail; seven to fifteen digits (a leading + or 00, separators allowed) is a phone; anything else a username. */
export function classifyLogin(login: string): LoginKind {
  if (/^[^\s@]+@[^\s@]+$/.test(login)) return 'email'
  if (PHONE.test(login.replace(PHONE_SEPARATORS, ''))) return 'phone'
  return 'username'
}

/** A phone as the table holds it: separators removed, the digits and a leading + kept. */
export function cleanPhone(raw: string): string {
  const text = raw.trim()
  return (text.startsWith('+') ? '+' : '') + text.replace(/[^\d]/g, '')
}

/** `mailto:`, <angle brackets> and quotes around a login. */
function unwrap(piece: string): string {
  let s = piece.trim().replace(/^mailto:/i, '')
  const m = /^[<"'](.*)[>"']$/.exec(s)
  if (m) s = m[1].trim()
  return s
}

/** A line that is only a site: a scheme://, a www. host, or a host with a path. A bare `corp.example` could be a username, so it is kept. */
function looksLikeSite(s: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^www\./i.test(s) || /^[a-z0-9-]+(\.[a-z0-9-]+)+\/\S*$/i.test(s)
}

/** `login:password` is the login: the password part is dropped here and never kept or sent. */
function dropPassword(s: string): string {
  const m = /^([^\s:]+):\S.*$/.exec(s)
  return m ? m[1] : s
}

/**
 * The logins of a pasted text, each with the kind it was recognized as. One per line; commas and semicolons also separate logins on a line that
 * carries no colon (a colon means a password follows, and the password may hold commas). Blank lines and repeats (ignoring ASCII case) are dropped.
 */
export function parseInputList(raw: string): ParsedInput {
  const seen = new Set<string>()
  const entries: LoginEntry[] = []
  const sites: string[] = []
  let skipped = 0
  for (const line of raw.replace(INVISIBLE, '').split(/[\r\n]+/)) {
    for (const piece of line.includes(':') ? [line] : line.split(/[,;]+/)) {
      let s = unwrap(piece)
      if (!s) continue
      if (looksLikeSite(s)) {
        if (!sites.includes(s)) sites.push(s)
        continue
      }
      s = dropPassword(s)
      const kind = classifyLogin(s)
      const login = kind === 'phone' ? cleanPhone(s) : s
      const key = loginKey(login)
      if (seen.has(key)) continue
      seen.add(key)
      if (login.length > LINKED_MAX_LOGIN_LENGTH || CONTROL.test(login)) {
        skipped++
        continue
      }
      entries.push({ login, kind })
    }
  }
  return { entries, skippedSites: sites, skipped }
}

export function kindCounts(entries: LoginEntry[]): Record<LoginKind, number> {
  const out: Record<LoginKind, number> = { email: 0, username: 0, phone: 0 }
  for (const e of entries) out[e.kind]++
  return out
}

/** "3 e-mails · 5 usernames · 1 phone", without the kinds that are absent. */
export function describeKinds(c: Record<LoginKind, number>): string {
  const parts: string[] = []
  if (c.email) parts.push(`${c.email} e-mail${c.email === 1 ? '' : 's'}`)
  if (c.username) parts.push(`${c.username} username${c.username === 1 ? '' : 's'}`)
  if (c.phone) parts.push(`${c.phone} phone${c.phone === 1 ? '' : 's'}`)
  return parts.join(' · ')
}

/** Auto: an e-mail login looks for the username that goes with it, any other login for an e-mail address. */
export function autoWant(kind: LoginKind): WantedLogin {
  return kind === 'email' ? 'username' : 'email'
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
export function accountPasswordFor(entries: LoginEntry[], password: string): string {
  return entries.length === 1 ? password : ''
}

export interface AssociateOptions {
  want: WantChoice
  /** Already cleaned (cleanSite); '' for none. */
  site: string
  password: string
  /** The imported window as UTC instants, or null for an open end. */
  after: string | null
  before: string | null
}

export function buildAssociateBody(entries: LoginEntry[], o: AssociateOptions): Record<string, unknown> {
  return {
    items: entries.map(e => ({
      login: e.login,
      want: o.want === 'auto' ? autoWant(e.kind) : o.want,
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

/** The answers worth keeping after an interrupted run: the failed ones are dropped, so a second run replaces them. */
export function keepAnswered(rows: LinkedRow[]): LinkedRow[] {
  return rows.filter(r => !('failed' in r))
}

/** The logins of the list that have no good answer yet: the ones that failed and the ones never reached (after a Stop, or the laptop suspending). */
export function remainingEntries(entries: LoginEntry[], rows: LinkedRow[]): LoginEntry[] {
  const answered = new Set(keepAnswered(rows).map(r => loginKey(r.login)))
  return entries.filter(e => !answered.has(loginKey(e.login)))
}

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

/** 'YYYY-MM-DD HH:MM:SS' as its day; a dash for nothing. */
export function formatDay(ts: string | null): string {
  return ts ? ts.slice(0, 10) : '—'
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
Expected: PASS. If one `parseInputList` expectation differs, fix the module only when the test states the owner's rule (the rules are in the spec, section "The overview"); never loosen an assertion to `toContain`.

- [ ] **Step 5: Commit (the page will not typecheck until Task 5; commit only the library and its test)**

```bash
git add lib/linked-input.ts __tests__/linked-input.test.ts
git commit -m "$(cat <<'EOF'
feat(linked): the box recognizes what is pasted

E-mail, username and phone by shape, phones cleaned, mailto:/<>/quotes removed, a trailing :password dropped, lines that are only a site skipped and listed, Auto per login for what to look for, and the rest of an interrupted run.

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
EOF
)"
```

Note: until Task 5 the stage 1 panels still call `parseLoginList` and the old `buildAssociateBody`, so `npm run typecheck` fails between Task 1 and Task 5. Run only the test files named in each task until Task 5, and run the full gate at its end. Do not deploy between them.

---

### Task 2: The counted SQL and aggregation (`lib/login-counted.ts`)

**Files:**
- Modify: `lib/login-association.ts` (export `SET` and `capped`)
- Create: `lib/login-counted.ts`
- Test: `__tests__/login-counted.test.ts`

**Interfaces:**
- Consumes: `tokenClause`, `QueryRunner`, `SET`, `capped` from `@/lib/login-association`; `addressEquals` from `@/lib/address-lookup`.
- Produces (from `lib/login-counted.ts`):
  - `COUNTED_LIMITS` (`maxGroups: 500`, `topSites: 20`, `topPasswords: 20`, `domainsPerPassword: 3`, `passwordScanCap: 100_000`, `passwordTopSites: 10`)
  - types `CountedSite`, `CountedPassword`, `CountedLogin`, `CountedPasswordSummary`
  - `buildCountedLoginSql(login: string): { sql: string; params: Record<string, unknown> }`
  - `summarizeCountedLogin(login: string, rows: Row[]): CountedLogin` (pure)
  - `countLogin(login: string, run: QueryRunner): Promise<CountedLogin>`
  - `buildPasswordSummarySql(password: string): { summary: Query; top: Query }` where `Query = { sql: string; params: Record<string, unknown> }`
  - `countPassword(password: string, run: QueryRunner): Promise<CountedPasswordSummary>`

- [ ] **Step 1: Write the failing test**

Create `__tests__/login-counted.test.ts`:

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run __tests__/login-counted.test.ts`
Expected: FAIL, "Failed to resolve import '@/lib/login-counted'".

- [ ] **Step 3: Export the library's query settings**

In `lib/login-association.ts`, change the two declarations (find them by their text):

```ts
const SET = `SETTINGS max_execution_time = 30, timeout_overflow_mode = 'throw', http_wait_end_of_query = 1, max_threads = 4, use_query_cache = 0, optimize_use_projections = 0`
```
becomes
```ts
export const SET = `SETTINGS max_execution_time = 30, timeout_overflow_mode = 'throw', http_wait_end_of_query = 1, max_threads = 4, use_query_cache = 0, optimize_use_projections = 0`
```
and
```ts
const capped = (groups: number) => `${SET}, max_rows_to_group_by = ${groups}, group_by_overflow_mode = 'break'`
```
becomes
```ts
export const capped = (groups: number) => `${SET}, max_rows_to_group_by = ${groups}, group_by_overflow_mode = 'break'`
```

- [ ] **Step 4: Write the module**

Create `lib/login-counted.ts`:

```ts
/**
 * The counted group of the Linked Logins overview (design: docs/superpowers/specs/2026-11-24-linked-logins-page-design.md): what the table holds for one
 * login or one password, counted and never inferred. Measured on the live table (.scratch/linked-logins-page/measurement-counted.md):
 *   - ONE scan per login, grouped by (domain, password), with the association's own-rows settings AND a SQL LIMIT. The LIMIT is required: with the
 *     group cap alone a common handle returned 53,127 groups. Three separate queries (rows, sites, passwords) cost three scans.
 *   - a login under 500 groups is counted exactly (equal to a plain count on every probe, 0.3 to 2 s); 500 or more is `capped`, the association's own
 *     too-common rule, and its numbers are lower bounds. A count "to 100,000" needs a second scan (0.2 s for one handle, 14 s for another), so it is not made.
 *   - a password summary scans at most 100,000 matching rows, as the password lookup does (0.3 to 1 s, a very popular password included).
 * The imported window does not apply: everything here is all-time.
 */

import { addressEquals } from '@/lib/address-lookup'
import { SET, capped, tokenClause, type QueryRunner } from '@/lib/login-association'

type Row = Record<string, unknown>
type Query = { sql: string; params: Record<string, unknown> }

export const COUNTED_LIMITS = {
  /** Groups one login's scan may return; reaching it marks the login capped (the association's `maxGroups`). */
  maxGroups: 500,
  topSites: 20,
  topPasswords: 20,
  domainsPerPassword: 3,
  /** Matching rows a password summary reads at most (the password lookup's `scanCap`). */
  passwordScanCap: 100_000,
  passwordTopSites: 10,
} as const

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v))
// ClickHouse sends UInt64 as strings in JSON.
const num = (v: unknown) => Number(v) || 0

export interface CountedSite {
  domain: string
  rows: number
  loginTypes: string[]
  passwords: number
  firstAt: string
  lastAt: string
}

export interface CountedPassword {
  password: string
  sites: number
  rows: number
  domains: string[]
}

export interface CountedLogin {
  login: string
  /** 500 or more (site, password) groups: every number is a lower bound. */
  capped: boolean
  rows: number
  sites: number
  passwords: number
  firstAt: string | null
  lastAt: string | null
  topSites: CountedSite[]
  passwordList: CountedPassword[]
}

export function buildCountedLoginSql(login: string): Query {
  const tc = tokenClause(login)
  return {
    sql: `/* counted:login */ SELECT domain, password, count() AS rows, min(imported_at) AS first_at, max(imported_at) AS last_at, any(login_type) AS login_type
      FROM ulp.credentials WHERE ${tc.sql} AND ${addressEquals('n')}
      GROUP BY domain, password LIMIT ${COUNTED_LIMITS.maxGroups} ${capped(COUNTED_LIMITS.maxGroups)}`,
    params: { n: login, ...tc.params },
  }
}

export function summarizeCountedLogin(login: string, rows: Row[]): CountedLogin {
  const sites = new Map<string, { rows: number; types: Set<string>; passwords: Set<string>; first: string; last: string }>()
  const passwords = new Map<string, { rows: number; domains: Set<string> }>()
  let total = 0
  let first: string | null = null
  let last: string | null = null

  for (const r of rows) {
    const domain = str(r.domain)
    const password = str(r.password)
    const n = num(r.rows)
    const f = str(r.first_at)
    const l = str(r.last_at)
    const type = str(r.login_type)
    total += n
    if (f && (first === null || f < first)) first = f
    if (l && (last === null || l > last)) last = l

    const s = sites.get(domain) ?? { rows: 0, types: new Set<string>(), passwords: new Set<string>(), first: f, last: l }
    s.rows += n
    if (type) s.types.add(type)
    if (password) s.passwords.add(password)
    if (f && (!s.first || f < s.first)) s.first = f
    if (l && l > s.last) s.last = l
    sites.set(domain, s)

    if (password) {
      const p = passwords.get(password) ?? { rows: 0, domains: new Set<string>() }
      p.rows += n
      p.domains.add(domain)
      passwords.set(password, p)
    }
  }

  const topSites: CountedSite[] = [...sites.entries()]
    .map(([domain, s]) => ({ domain, rows: s.rows, loginTypes: [...s.types].sort(), passwords: s.passwords.size, firstAt: s.first, lastAt: s.last }))
    .sort((a, b) => b.rows - a.rows || a.domain.localeCompare(b.domain))
    .slice(0, COUNTED_LIMITS.topSites)
  const passwordList: CountedPassword[] = [...passwords.entries()]
    .map(([password, p]) => ({ password, sites: p.domains.size, rows: p.rows, domains: [...p.domains].sort().slice(0, COUNTED_LIMITS.domainsPerPassword) }))
    .sort((a, b) => b.sites - a.sites || b.rows - a.rows || a.password.localeCompare(b.password))
    .slice(0, COUNTED_LIMITS.topPasswords)

  return {
    login,
    capped: rows.length >= COUNTED_LIMITS.maxGroups,
    rows: total,
    sites: sites.size,
    passwords: passwords.size,
    firstAt: first,
    lastAt: last,
    topSites,
    passwordList,
  }
}

export async function countLogin(login: string, run: QueryRunner): Promise<CountedLogin> {
  const { sql, params } = buildCountedLoginSql(login)
  return summarizeCountedLogin(login, await run(sql, params))
}

// ── A password ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface CountedPasswordSummary {
  /** The scan stopped at 100,000 matching rows: every number is a lower bound. */
  capped: boolean
  rows: number
  logins: number
  sites: number
  firstAt: string | null
  lastAt: string | null
  topSites: Array<{ domain: string; rows: number; logins: number }>
}

export function buildPasswordSummarySql(password: string): { summary: Query; top: Query } {
  const inner = `SELECT lower(email) AS login, domain, imported_at FROM ulp.credentials WHERE password = {p:String} LIMIT {scan:UInt32}`
  const params = { p: password, scan: COUNTED_LIMITS.passwordScanCap }
  return {
    summary: {
      sql: `/* counted:password */ SELECT count() AS rows, uniqExact(login) AS logins, uniqExact(domain) AS sites, min(imported_at) AS first_at, max(imported_at) AS last_at
        FROM (${inner}) ${SET}`,
      params,
    },
    top: {
      sql: `/* counted:password-top */ SELECT domain, count() AS rows, uniqExact(login) AS logins FROM (${inner})
        GROUP BY domain ORDER BY rows DESC, domain ASC LIMIT {top:UInt32} ${SET}`,
      params: { ...params, top: COUNTED_LIMITS.passwordTopSites },
    },
  }
}

export async function countPassword(password: string, run: QueryRunner): Promise<CountedPasswordSummary> {
  const { summary, top } = buildPasswordSummarySql(password)
  const [totals, sites] = await Promise.all([run(summary.sql, summary.params), run(top.sql, top.params)])
  const t = totals[0] ?? {}
  const rows = num(t.rows)
  return {
    capped: rows >= COUNTED_LIMITS.passwordScanCap,
    rows,
    logins: num(t.logins),
    sites: num(t.sites),
    firstAt: str(t.first_at) || null,
    lastAt: str(t.last_at) || null,
    topSites: sites.map(r => ({ domain: str(r.domain), rows: num(r.rows), logins: num(r.logins) })),
  }
}
```

- [ ] **Step 5: Run the tests to verify they pass, and that the library still passes**

Run: `npx vitest run __tests__/login-counted.test.ts __tests__/login-association.test.ts __tests__/v1-lookup-associate-route.test.ts __tests__/v1-lookup-password-route.test.ts`
Expected: PASS (the two exports change nothing for the library's own tests).

- [ ] **Step 6: Commit**

```bash
git add lib/login-association.ts lib/login-counted.ts __tests__/login-counted.test.ts
git commit -m "$(cat <<'EOF'
feat(counted): what the table holds for one login or one password, counted

One capped scan per login (grouped by site and password, with the SQL LIMIT the measurement showed is required) and a capped password summary, with the aggregation in code. A login with 500 or more groups is capped and its numbers are lower bounds.

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: `answerCounted` and the session route

**Files:**
- Modify: `lib/login-association-answer.ts` (add import and `answerCounted`)
- Create: `app/api/lookup/counted/route.ts`
- Create: `__tests__/login-counted-answer.test.ts`
- Modify: `__tests__/linked-routes.test.ts` (the shared 401 and not-JSON checks gain the new route)

**Interfaces:**
- Consumes: `countLogin`, `countPassword` (Task 2); `parseAssociateItem`, `parsePasswordLookup` (existing).
- Produces: `answerCounted(body: unknown, run?: QueryRunner): Promise<AnswerReply>`. Body `{ login }` or `{ password }` (exactly one). Answers:
  - login: `{ success: true, kind: 'login', login, capped, rows, sites, passwords, first_at, last_at, top_sites: [{ domain, rows, login_types, passwords, first_at, last_at }], password_list: [{ password, sites, rows, domains }] }`
  - password: `{ success: true, kind: 'password', capped, rows, logins, sites, first_at, last_at, top_sites: [{ domain, rows, logins }] }`
  - 400 for neither or both fields or an invalid value, 408 `{ success: false, timed_out: true }` on a timeout, 500 `{ success: false, error: 'Counting failed' }` otherwise.
- Route: `POST /api/lookup/counted` (session).

- [ ] **Step 1: Write the failing test**

Create `__tests__/login-counted-answer.test.ts`:

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run __tests__/login-counted-answer.test.ts`
Expected: FAIL, `answerCounted` is not exported.

- [ ] **Step 3: Add `answerCounted`**

In `lib/login-association-answer.ts`, add this import after the existing `@/lib/imported-range` import:

```ts
import { countLogin, countPassword } from '@/lib/login-counted'
```

and append at the end of the file:

```ts
/**
 * The counted group of the overview (lib/login-counted.ts). Body: { login } or { password }, exactly one.
 * Answer for a login: { success, kind: 'login', login, capped, rows, sites, passwords, first_at, last_at, top_sites, password_list };
 * for a password: { success, kind: 'password', capped, rows, logins, sites, first_at, last_at, top_sites }. When `capped` the numbers are lower bounds.
 */
export async function answerCounted(body: unknown, run: QueryRunner = defaultRun): Promise<AnswerReply> {
  const o: Record<string, unknown> = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {}
  const hasLogin = o.login !== undefined && o.login !== null
  const hasPassword = o.password !== undefined && o.password !== null
  if (hasLogin === hasPassword) {
    return { status: 400, json: { success: false, error: 'Send either "login" or "password"' } }
  }

  try {
    if (hasLogin) {
      const parsed = parseAssociateItem({ login: o.login })
      if (!parsed.ok) return { status: 400, json: { success: false, error: parsed.error } }
      const c = await countLogin(parsed.item.login, run)
      return {
        status: 200,
        json: {
          success: true,
          kind: 'login',
          login: c.login,
          capped: c.capped,
          rows: c.rows,
          sites: c.sites,
          passwords: c.passwords,
          first_at: c.firstAt,
          last_at: c.lastAt,
          top_sites: c.topSites.map(s => ({
            domain: s.domain, rows: s.rows, login_types: s.loginTypes, passwords: s.passwords, first_at: s.firstAt, last_at: s.lastAt,
          })),
          password_list: c.passwordList.map(p => ({ password: p.password, sites: p.sites, rows: p.rows, domains: p.domains })),
        },
      }
    }

    const parsed = parsePasswordLookup({ password: o.password })
    if (!parsed.ok) return { status: 400, json: { success: false, error: parsed.error } }
    const s = await countPassword(parsed.lookup.password, run)
    return {
      status: 200,
      json: {
        success: true,
        kind: 'password',
        capped: s.capped,
        rows: s.rows,
        logins: s.logins,
        sites: s.sites,
        first_at: s.firstAt,
        last_at: s.lastAt,
        top_sites: s.topSites,
      },
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    if (/TIMEOUT_EXCEEDED|timeout/i.test(msg)) {
      return { status: 408, json: { success: false, timed_out: true, error: 'Query timed out: this one is too common to count in time' } }
    }
    // The message can quote the query, and the query carries the login or the password: log nothing from it.
    console.error('lookup/counted failed')
    return { status: 500, json: { success: false, error: 'Counting failed' } }
  }
}
```

- [ ] **Step 4: Write the route**

Create `app/api/lookup/counted/route.ts`:

```ts
/**
 * Internal counted-group API (the overview of the Linked Logins page)
 * POST /api/lookup/counted   { "login": "alice_w" }   or   { "password": "..." }
 *
 * Session-authenticated endpoint (same JWT auth as the dashboard). What the table holds for one login (rows, sites, passwords, first and last imported) or
 * one password (logins, sites, rows, top sites), counted and never inferred: lib/login-counted.ts, answered by lib/login-association-answer.ts. All-time; a
 * login with 500 or more (site, password) groups answers `capped: true` and its numbers are lower bounds. A password is read from the body only: it is never
 * logged, never echoed and never put in a URL.
 */

import { NextRequest, NextResponse } from "next/server"
import { validateRequest } from "@/lib/auth"
import { answerCounted, INVALID_JSON } from "@/lib/login-association-answer"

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

  const reply = await answerCounted(body)
  return NextResponse.json(reply.json, { status: reply.status })
}
```

- [ ] **Step 5: Add the route to the shared route tests**

In `__tests__/linked-routes.test.ts`, add the import next to the other two route imports:

```ts
import { POST as counted } from '@/app/api/lookup/counted/route'
```

add next to the other two `call...` helpers:

```ts
const callCounted = (body: unknown) => post(counted, '/api/lookup/counted', body)
```

and add a third entry to the `describe.each` table:

```ts
describe.each([
  ['associate', callAssociate, { login: 'alice_w' }],
  ['password', callPassword, { password: PW }],
  ['counted', callCounted, { login: 'alice_w' }],
])('POST /api/lookup/%s', (_name, call, validBody) => {
```

- [ ] **Step 6: Run the tests and typecheck the server side**

Run: `npx vitest run __tests__/login-counted-answer.test.ts __tests__/linked-routes.test.ts __tests__/login-association-answer.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add lib/login-association-answer.ts app/api/lookup/counted/route.ts __tests__/login-counted-answer.test.ts __tests__/linked-routes.test.ts
git commit -m "$(cat <<'EOF'
feat(counted): POST /api/lookup/counted

A session route that answers the counted group for a login or a password through the shared answer module. A timeout is a 408 and any other failure a 500 that names neither the login nor the password.

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: Prove the counted queries on the live table

**Files:**
- Create: `__tests__/login-counted.live.test.ts`

**Interfaces:**
- Consumes: `countLogin`, `countPassword`, `COUNTED_LIMITS` (Task 2); `addressEquals`.
- Produces: a read-only live test, skipped unless `LC_LIVE=1`. It prints counts and timings only.

- [ ] **Step 1: Write the live test**

Create `__tests__/login-counted.live.test.ts`:

```ts
import { execSync } from 'node:child_process'
import { describe, expect, test } from 'vitest'

/**
 * LIVE check of lib/login-counted.ts against the real ulp.credentials (the running ulpsuite_clickhouse container). READ-ONLY. Skipped unless LC_LIVE=1:
 *
 *   LC_LIVE=1 npx vitest run __tests__/login-counted.live.test.ts
 *
 * It needs no values of yours and prints none: probes are picked by hash from one slice of the primary key (domains q*), plus two generic handles and one
 * generic password the README already names. It proves, on the real table:
 *   - a login under 500 groups is counted EXACTLY: its rows equal a plain count of the address index alone, and it is not capped;
 *   - a common login is capped, returns at most 500 groups' worth of numbers and never hangs: a quick answer, well inside the 30 s limit;
 *   - a password summary of a rare password equals a plain count, and a very popular one stops at the scan cap and says so.
 * Only counts and timings are printed.
 */
const LIVE = process.env.LC_LIVE === '1'

if (LIVE) {
  const ip = execSync("docker inspect ulpsuite_clickhouse --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}'").toString().trim()
  process.env.CLICKHOUSE_HOST = `http://${ip}:8123`
  process.env.CLICKHOUSE_USER = 'default'
  process.env.CLICKHOUSE_PASSWORD = ''
  process.env.CLICKHOUSE_DATABASE = 'ulp'
}

describe.skipIf(!LIVE)('the counted group on the live table', () => {
  test('logins: exact when under 500 groups, capped and quick when common', async () => {
    const { executeQuery } = await import('@/lib/clickhouse')
    const { addressEquals } = await import('@/lib/address-lookup')
    const { countLogin, COUNTED_LIMITS } = await import('@/lib/login-counted')
    const run = (sql: string, params: Record<string, unknown>) => executeQuery(sql, params) as Promise<Array<Record<string, unknown>>>

    const rare = (await run(
      `SELECT email AS login FROM ulp.credentials WHERE domain >= 'q' AND domain < 'r' AND login_type = 'username' AND length(email) BETWEEN 8 AND 14
       ORDER BY cityHash64(email) LIMIT 3 SETTINGS max_execution_time = 60`, {})).map(r => String(r.login))
    const medium = (await run(
      `SELECT email AS login FROM ulp.credentials WHERE domain >= 'q' AND domain < 'r' AND login_type = 'username' AND length(email) BETWEEN 5 AND 12
       GROUP BY email HAVING count() BETWEEN 6 AND 12 ORDER BY cityHash64(email) LIMIT 3 SETTINGS max_execution_time = 60`, {})).map(r => String(r.login))
    expect(rare.length, 'the probe slice should hold rare logins').toBeGreaterThan(0)

    const stats = { exact: 0, cappedProbes: 0, maxMs: 0, maxCappedMs: 0 }
    for (const login of [...rare, ...medium]) {
      const t = Date.now()
      const c = await countLogin(login, run)
      const ms = Date.now() - t
      if (c.capped) {
        stats.cappedProbes++
        stats.maxCappedMs = Math.max(stats.maxCappedMs, ms)
        expect(c.rows).toBeGreaterThan(0)
        continue
      }
      stats.exact++
      stats.maxMs = Math.max(stats.maxMs, ms)
      const plain = await run(`SELECT count() AS n FROM ulp.credentials WHERE ${addressEquals('n')} SETTINGS max_execution_time = 30`, { n: login })
      expect(c.rows, 'an uncapped login is counted exactly').toBe(Number(plain[0].n))
      expect(c.sites).toBeLessThanOrEqual(c.rows)
    }

    for (const login of ['admin', 'john']) {
      const t = Date.now()
      const c = await countLogin(login, run)
      const ms = Date.now() - t
      stats.maxCappedMs = Math.max(stats.maxCappedMs, ms)
      expect(c.capped, `${login} is too common to count exactly`).toBe(true)
      expect(c.rows).toBeGreaterThan(0)
      expect(c.topSites.length).toBeLessThanOrEqual(COUNTED_LIMITS.topSites)
      expect(ms, 'a common login still answers well inside the 30 s limit').toBeLessThan(25_000)
    }
    console.warn(`counted logins live: ${JSON.stringify(stats)}`)
    expect(stats.exact).toBeGreaterThan(0)
  }, 240_000)

  test('passwords: exact for a rare one, capped for a very popular one', async () => {
    const { executeQuery } = await import('@/lib/clickhouse')
    const { countPassword, COUNTED_LIMITS } = await import('@/lib/login-counted')
    const run = (sql: string, params: Record<string, unknown>) => executeQuery(sql, params) as Promise<Array<Record<string, unknown>>>

    const rare = (await run(
      `SELECT password AS p FROM ulp.credentials WHERE domain >= 'q' AND domain < 'r' AND length(password) BETWEEN 10 AND 16
       ORDER BY cityHash64(password) LIMIT 3 SETTINGS max_execution_time = 60`, {})).map(r => String(r.p))
    expect(rare.length).toBeGreaterThan(0)

    const stats = { exact: 0, maxMs: 0 }
    for (const p of rare) {
      const t = Date.now()
      const s = await countPassword(p, run)
      stats.maxMs = Math.max(stats.maxMs, Date.now() - t)
      if (s.capped) continue
      const plain = await run('SELECT count() AS n FROM ulp.credentials WHERE password = {p:String} SETTINGS max_execution_time = 30', { p })
      expect(s.rows, 'an uncapped password is counted exactly').toBe(Number(plain[0].n))
      expect(s.logins).toBeLessThanOrEqual(s.rows)
      expect(s.sites).toBeLessThanOrEqual(s.rows)
      stats.exact++
    }

    const popular = await countPassword('123456', run)
    expect(popular.capped).toBe(true)
    expect(popular.rows).toBe(COUNTED_LIMITS.passwordScanCap)
    expect(popular.topSites.length).toBeLessThanOrEqual(COUNTED_LIMITS.passwordTopSites)
    console.warn(`counted passwords live: ${JSON.stringify(stats)}`)
    expect(stats.exact).toBeGreaterThan(0)
  }, 240_000)
})
```

- [ ] **Step 2: Run it against the live table**

Run: `LC_LIVE=1 timeout 400 npx vitest run __tests__/login-counted.live.test.ts`
Expected: PASS, 2 tests. The printed lines carry only counts and timings; the probe logins and passwords are never printed. If `docker inspect` fails because of the global Docker config, rerun with `DOCKER_CONFIG` pointing at a scratch directory holding `{}` in `config.json`. If a probe reveals a count that differs from a plain count, stop: that is a real bug in `lib/login-counted.ts`, report it, do not loosen the test.

- [ ] **Step 3: Confirm it is skipped without the flag, and commit**

Run: `npx vitest run __tests__/login-counted.live.test.ts`
Expected: 2 skipped.

```bash
git add __tests__/login-counted.live.test.ts
git commit -m "$(cat <<'EOF'
test(counted): live proof that an uncapped login or password is counted exactly and a common one is capped and quick

Read-only against the real table, skipped unless LC_LIVE=1, prints counts and timings only.

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: The one panel, the card and the page

**Files:**
- Modify (full rewrite): `components/linked-login-results.tsx` (adds an Overview button)
- Create: `components/linked-password-results.tsx`
- Create: `components/linked-overview-card.tsx`
- Create: `components/linked-panel.tsx`
- Modify (full rewrite): `app/linked/page.tsx`
- Delete: `components/linked-login-panel.tsx`, `components/linked-password-panel.tsx`
- Modify (full rewrite): `__tests__/linked-page.test.ts`

**Interfaces:**
- Consumes: everything in `lib/linked-input.ts` (Task 1); `POST /api/lookup/associate`, `/password`, `/counted`; `SegmentedToggle`, `ImportedWindowFilter`, `Dialog*` from `@/components/ui/dialog`.
- Produces: `LinkedLoginBlock({ row, filter, onCopy, onOverview })`; `LinkedPasswordResults({ view, summary, onOverview, onFindLinked })` with exported types `PasswordViewState` and `SummaryState`; `LinkedOverviewCard({ login, onClose })`; `LinkedPanel()`.

- [ ] **Step 1: Write the failing page test (replace the whole file)**

Replace `__tests__/linked-page.test.ts` with:

```ts
import { describe, test, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const page = read('app/linked/page.tsx')
const panel = read('components/linked-panel.tsx')
const loginResults = read('components/linked-login-results.tsx')
const passwordResults = read('components/linked-password-results.tsx')
const card = read('components/linked-overview-card.tsx')
const sidebar = read('components/app-sidebar.tsx')
const sources = [page, panel, loginResults, passwordResults, card]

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

  test('requires a signed-in user and mounts the one panel, with no mode switch', () => {
    expect(page).toContain('useAuth(true)')
    expect(page).toContain('<LinkedPanel')
    expect(page).not.toContain('LinkedPasswordPanel')
    expect(existsSync(join(root, 'components/linked-login-panel.tsx'))).toBe(false)
    expect(existsSync(join(root, 'components/linked-password-panel.tsx'))).toBe(false)
  })

  test('login runs ask the session route in requests of the size the library names, with progress, a Stop and a Run the rest', () => {
    expect(panel).toContain('"/api/lookup/associate"')
    expect(panel).toContain('splitChunks(list, LINKED_REQUEST_SIZE)')
    expect(panel).toContain('AbortController')
    expect(panel).toContain('Stopped after ')
    expect(panel).toContain('Run the rest')
    expect(panel).toContain('remainingEntries(entries, rows)')
    expect(panel).toContain('linkedCsv(rows, filter)')
  })

  test('the box is read by what is recognized: Auto by default, a Password mode, and Auto for what to look for', () => {
    expect(panel).toContain('parseInputList(rawInput)')
    expect(panel).toContain('useState<InputMode>("auto")')
    expect(panel).toContain('useState<WantChoice>("auto")')
    expect(panel).toContain('describeKinds(kinds)')
    expect(panel).toContain('skippedSites')
  })

  test('the file input takes a .txt and nothing else', () => {
    expect(panel).toContain('accept=".txt,text/plain"')
    expect(panel).toMatch(/endsWith\("\.txt"\)/)
  })

  test('password mode asks the session routes with the password in the body, and shows it as typed', () => {
    expect(panel).toContain('"/api/lookup/password"')
    expect(panel).toContain('buildPasswordBody(')
    expect(panel).toContain('"/api/lookup/counted"')
    expect(panel).not.toContain('type="password"')
    expect(passwordResults).toContain('onFindLinked')
  })

  test('the overview card asks the counted route, per row, on demand, and says it counts all time', () => {
    expect(card).toContain('"/api/lookup/counted"')
    expect(card).toContain('Counted from the table')
    expect(card).toContain('all time')
    expect(card).toContain('at least')
    expect(loginResults).toContain('onOverview')
    expect(passwordResults).toContain('onOverview')
  })

  test('nothing entered goes into the address bar or into browser storage', () => {
    for (const source of sources) {
      expect(source).not.toContain('localStorage')
      expect(source).not.toContain('sessionStorage')
      expect(source).not.toContain('URLSearchParams')
      expect(source).not.toContain('router.push')
      expect(source).not.toContain('window.history')
      expect(source).not.toMatch(/fetch\(`/)
      expect(source).not.toContain('?login=')
      expect(source).not.toContain('?password=')
    }
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run __tests__/linked-page.test.ts`
Expected: FAIL, ENOENT reading `components/linked-panel.tsx`.

- [ ] **Step 3: The login result block gains an Overview button**

Replace `components/linked-login-results.tsx` with:

```tsx
"use client"

import { useState } from "react"
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Copy, Layers, XCircle } from "lucide-react"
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
  /** Opens the overview card of this login (fetched on demand, so a list of 100 does not open 100). */
  onOverview: (login: string) => void
}

/** One login of the run: its candidates with the confidence and the evidence, the notes the answer carries, or why the lookup failed. */
export function LinkedLoginBlock({ row, filter, onCopy, onOverview }: LinkedLoginBlockProps) {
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
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => hasDetail && setOpen(o => !o)}
          className={`flex-1 min-w-0 flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${hasDetail ? "hover:bg-muted/40 cursor-pointer" : "cursor-default"}`}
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
        <Button type="button" size="sm" variant="ghost" className="h-7 mr-2 text-[11px] shrink-0" title="What the table holds for this login" onClick={() => onOverview(r.login)}>
          <Layers className="mr-1 h-3 w-3" />Overview
        </Button>
      </div>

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

- [ ] **Step 4: The password results (summary and table)**

Create `components/linked-password-results.tsx`:

```tsx
"use client"

import { AlertTriangle, Layers, Link2, Loader2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { formatDay, type CountedPasswordSummaryJson, type PasswordRowJson } from "@/lib/linked-input"

export type PasswordViewState =
  | { kind: "rows"; rows: PasswordRowJson[]; hasMore: boolean; partial: boolean }
  | { kind: "timeout" }

export type SummaryState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: CountedPasswordSummaryJson }

interface LinkedPasswordResultsProps {
  view: PasswordViewState
  summary: SummaryState
  onOverview: (login: string) => void
  onFindLinked: (row: PasswordRowJson) => void
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="text-sm font-medium tabular-nums">{value}</div>
    </div>
  )
}

/** What a password opens: the counted summary of everything that uses it, then the logins that use it. */
export function LinkedPasswordResults({ view, summary, onOverview, onFindLinked }: LinkedPasswordResultsProps) {
  return (
    <div className="flex flex-col gap-3">
      {summary.status === "loading" && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Counting…</div>
      )}
      {summary.status === "error" && <p className="text-xs text-amber-500">The counted summary did not finish: {summary.message}</p>}
      {summary.status === "ready" && (
        <div className="flex flex-col gap-2">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Counted from the table · every login and site, all time</div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            {(() => {
              const atLeast = summary.data.capped ? "at least " : ""
              return (
                <>
                  <Stat label="Rows" value={`${atLeast}${summary.data.rows.toLocaleString()}`} />
                  <Stat label="Logins" value={`${atLeast}${summary.data.logins.toLocaleString()}`} />
                  <Stat label="Sites" value={`${atLeast}${summary.data.sites.toLocaleString()}`} />
                  <Stat label="First imported" value={formatDay(summary.data.first_at)} />
                  <Stat label="Last imported" value={formatDay(summary.data.last_at)} />
                </>
              )
            })()}
          </div>
          {summary.data.capped && (
            <p className="text-[11px] text-muted-foreground">Very common: the count stopped at 100,000 matching rows, so these are lower bounds.</p>
          )}
          {summary.data.top_sites.length > 0 && (
            <div className="text-[11px] text-muted-foreground">
              Top sites: {summary.data.top_sites.map(s => `${s.domain || "(no site)"} (${s.rows.toLocaleString()})`).join(", ")}
            </div>
          )}
        </div>
      )}

      {view.kind === "timeout" && (
        <div className="flex items-start gap-2 rounded-md bg-amber-500/10 border border-amber-500/30 p-3">
          <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
          <p className="text-sm">This password is too common to scan in time. Narrow it with a site and try again.</p>
        </div>
      )}

      {view.kind === "rows" && (
        <>
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="secondary">{view.rows.length} login{view.rows.length === 1 ? "" : "s"}</Badge>
            {view.hasMore && <Badge variant="outline">more exist than the limit shows</Badge>}
          </div>
          {view.partial && (
            <div className="flex items-start gap-2 rounded-md bg-amber-500/10 border border-amber-500/30 p-3">
              <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
              <p className="text-sm">The scan stopped at 100,000 matching rows, so this is the start of a longer list. Narrow it with a site to see the rest.</p>
            </div>
          )}
          {view.rows.length === 0 ? (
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
                    <th className="px-3 py-1.5 w-48" />
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((row, i) => (
                    <tr key={`${i}-${row.login}`} className="border-t hover:bg-muted/20">
                      <td className="px-3 py-1.5 font-mono max-w-[220px] truncate" title={row.login}>{row.login}</td>
                      <td className="px-3 py-1.5 text-muted-foreground">{row.login_type || "—"}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{row.sites}</td>
                      <td className="px-3 py-1.5 font-mono max-w-[240px] truncate text-muted-foreground" title={row.domains.join(", ")}>{row.domains.join(", ")}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{row.rows}</td>
                      <td className="px-3 py-1.5 whitespace-nowrap">
                        <Button size="sm" variant="ghost" className="h-6 text-[11px]" onClick={() => onOverview(row.login)}>
                          <Layers className="mr-1 h-3 w-3" />Overview
                        </Button>
                        <Button size="sm" variant="ghost" className="h-6 text-[11px]" onClick={() => onFindLinked(row)}>
                          <Link2 className="mr-1 h-3 w-3" />Find linked
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}
```

- [ ] **Step 5: The overview card**

Create `components/linked-overview-card.tsx`:

```tsx
"use client"

import { useEffect, useState } from "react"
import { AlertTriangle, Copy, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"
import { formatDay, type CountedLoginJson } from "@/lib/linked-input"

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: CountedLoginJson }

interface LinkedOverviewCardProps {
  /** The login to show, or null when the card is closed. */
  login: string | null
  onClose: () => void
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="text-sm font-medium tabular-nums">{value}</div>
    </div>
  )
}

/** The counted group of one login: what the table holds, counted and never inferred. The inferred group comes in the next slice. */
export function LinkedOverviewCard({ login, onClose }: LinkedOverviewCardProps) {
  const { toast } = useToast()
  const [state, setState] = useState<State>({ status: "loading" })

  useEffect(() => {
    if (!login) return
    const controller = new AbortController()
    setState({ status: "loading" })
    fetch("/api/lookup/counted", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login }),
      signal: controller.signal,
    })
      .then(async res => {
        const json = await res.json()
        if (!res.ok || !json.success) throw new Error(res.status === 408 ? "This login is too common to count in time." : json.error || `Counting failed (${res.status})`)
        setState({ status: "ready", data: json as CountedLoginJson })
      })
      .catch(err => {
        if (controller.signal.aborted) return
        setState({ status: "error", message: err instanceof Error ? err.message : "Counting failed" })
      })
    return () => controller.abort()
  }, [login])

  function copy(text: string) {
    navigator.clipboard.writeText(text)
    toast({ title: "Copied" })
  }

  const data = state.status === "ready" ? state.data : null
  const atLeast = data?.capped ? "at least " : ""

  return (
    <Dialog open={login !== null} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-auto">
        <DialogHeader>
          <DialogTitle className="font-mono text-base break-all">{login}</DialogTitle>
          <DialogDescription>Counted from the table (all time). The imported-window filter does not apply here.</DialogDescription>
        </DialogHeader>

        {state.status === "loading" && (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Counting…</div>
        )}
        {state.status === "error" && <p className="py-4 text-sm text-destructive">{state.message}</p>}

        {data && (
          <div className="flex flex-col gap-5">
            {data.capped && (
              <div className="flex items-start gap-2 rounded-md bg-amber-500/10 border border-amber-500/30 p-3">
                <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                <p className="text-sm">
                  Too common to attribute to one person: 500 or more site and password combinations. Every number below is a lower bound, at least that many.
                </p>
              </div>
            )}

            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">Exposure and where it appears</h3>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                <Stat label="Rows" value={`${atLeast}${data.rows.toLocaleString()}`} />
                <Stat label="Sites" value={`${atLeast}${data.sites.toLocaleString()}`} />
                <Stat label="Passwords" value={`${atLeast}${data.passwords.toLocaleString()}`} />
                <Stat label="First imported" value={formatDay(data.first_at)} />
                <Stat label="Last imported" value={formatDay(data.last_at)} />
              </div>
              {data.rows === 0 ? (
                <p className="text-sm text-muted-foreground">The table holds nothing for this login.</p>
              ) : (
                <div className="border rounded-lg overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/40">
                      <tr className="text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                        <th className="px-3 py-1.5 font-medium">Site</th>
                        <th className="px-3 py-1.5 font-medium text-right">Rows</th>
                        <th className="px-3 py-1.5 font-medium">Seen as</th>
                        <th className="px-3 py-1.5 font-medium text-right">Passwords</th>
                        <th className="px-3 py-1.5 font-medium">Last imported</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.top_sites.map(s => (
                        <tr key={s.domain} className="border-t">
                          <td className="px-3 py-1.5 font-mono">{s.domain || "(no site)"}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{s.rows.toLocaleString()}</td>
                          <td className="px-3 py-1.5 text-muted-foreground">{s.login_types.join(", ") || "—"}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{s.passwords}</td>
                          <td className="px-3 py-1.5 text-muted-foreground">{formatDay(s.last_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {data.sites > data.top_sites.length && (
                    <div className="px-3 py-1.5 text-[10px] text-muted-foreground border-t bg-muted/20">Showing the {data.top_sites.length} sites with the most rows</div>
                  )}
                </div>
              )}
            </section>

            {data.password_list.length > 0 && (
              <section className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">Passwords it uses</h3>
                <div className="border rounded-lg overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/40">
                      <tr className="text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                        <th className="px-3 py-1.5 font-medium">Password</th>
                        <th className="px-3 py-1.5 font-medium text-right">Sites</th>
                        <th className="px-3 py-1.5 font-medium text-right">Rows</th>
                        <th className="px-3 py-1.5 font-medium">Seen on</th>
                        <th className="px-3 py-1.5 w-8" />
                      </tr>
                    </thead>
                    <tbody>
                      {data.password_list.map(p => (
                        <tr key={p.password} className="border-t">
                          <td className="px-3 py-1.5 font-mono break-all">{p.password}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{p.sites}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{p.rows}</td>
                          <td className="px-3 py-1.5 font-mono text-muted-foreground">{p.domains.join(", ")}{p.sites > p.domains.length ? ", …" : ""}</td>
                          <td className="px-3 py-1.5">
                            <Button size="icon" variant="ghost" className="h-5 w-5" title="Copy password" onClick={() => copy(p.password)}>
                              <Copy className="h-3 w-3" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
```

- [ ] **Step 6: The one panel**

Create `components/linked-panel.tsx`:

```tsx
"use client"

import { useRef, useState } from "react"
import { AlertTriangle, Download, Loader2, RotateCw, Search, Square, Upload, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/hooks/use-toast"
import { localToUtcIso } from "@/lib/imported-window"
import { ImportedWindowFilter, EMPTY_IMPORTED_WINDOW, type ImportedWindowValue } from "@/components/imported-window-filter"
import { SegmentedToggle } from "@/components/segmented-toggle"
import { LinkedLoginBlock } from "@/components/linked-login-results"
import { LinkedPasswordResults, type PasswordViewState, type SummaryState } from "@/components/linked-password-results"
import { LinkedOverviewCard } from "@/components/linked-overview-card"
import {
  LINKED_MAX_FILE_BYTES, LINKED_MAX_PER_LIST, LINKED_MAX_SKIPPED_SHOWN, LINKED_REQUEST_SIZE, PASSWORD_DEFAULT_LIMIT, PASSWORD_MAX_LIMIT,
  accountPasswordFor, buildAssociateBody, buildPasswordBody, cleanSite, clampLimit, confidenceCounts, describeKinds, findLinkedTarget, keepAnswered,
  kindCounts, linkedCsv, parseInputList, remainingEntries, splitChunks,
  type AssociateResultJson, type ConfidenceFilter, type CountedPasswordSummaryJson, type InputMode, type LinkedRow, type LoginEntry,
  type PasswordRowJson, type PasswordType, type WantChoice,
} from "@/lib/linked-input"

const JSON_HEADERS = { "Content-Type": "application/json" }

const WANT_OPTIONS = [
  { value: "auto", label: "Auto" },
  { value: "email", label: "E-mail" },
  { value: "username", label: "Username" },
  { value: "phone", label: "Phone" },
] as const satisfies ReadonlyArray<{ value: WantChoice; label: string }>

const TYPE_OPTIONS = [
  { value: "email", label: "E-mail" },
  { value: "username", label: "Username" },
  { value: "phone", label: "Phone" },
  { value: "any", label: "Any" },
] as const satisfies ReadonlyArray<{ value: PasswordType; label: string }>

const CHIPS: ReadonlyArray<{ key: ConfidenceFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "high", label: "High" },
  { key: "medium", label: "Medium" },
  { key: "low", label: "Low" },
]

/** One box for logins and passwords: what is pasted is recognized, a chip says what it was read as, and each login opens into its overview. */
export function LinkedPanel() {
  const { toast } = useToast()

  const [rawInput, setRawInput] = useState("")
  const [inputMode, setInputMode] = useState<InputMode>("auto")
  const [fileName, setFileName] = useState<string | null>(null)
  const [want, setWant] = useState<WantChoice>("auto")
  const [siteInput, setSiteInput] = useState("")
  const [accountPassword, setAccountPassword] = useState("")
  const [pwType, setPwType] = useState<PasswordType>("email")
  const [limitInput, setLimitInput] = useState(String(PASSWORD_DEFAULT_LIMIT))
  const [importedWindow, setImportedWindow] = useState<ImportedWindowValue>(EMPTY_IMPORTED_WINDOW)
  // login runs
  const [running, setRunning] = useState(false)
  const [stopped, setStopped] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [rows, setRows] = useState<LinkedRow[]>([])
  // A way of looking at the answers: running again resets it, narrowing does not call the server.
  const [filter, setFilter] = useState<ConfidenceFilter>("all")
  // a password run
  const [pwLoading, setPwLoading] = useState(false)
  const [pwView, setPwView] = useState<PasswordViewState | null>(null)
  const [pwSummary, setPwSummary] = useState<SummaryState>({ status: "idle" })
  // the overview card
  const [overviewLogin, setOverviewLogin] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  const isPassword = inputMode === "password"
  const parsed = parseInputList(rawInput)
  const entries = parsed.entries
  const kinds = kindCounts(entries)
  const password = rawInput.replace(/[\r\n]+$/, "")
  const passwordOneLine = !/[\r\n]/.test(password)
  const overLimit = entries.length > LINKED_MAX_PER_LIST
  const site = cleanSite(siteInput)
  const siteValue = site.ok ? site.site : ""
  const importedAfterIso = localToUtcIso(importedWindow.after)
  const importedBeforeIso = localToUtcIso(importedWindow.before)
  const counts = confidenceCounts(rows)
  const rest = remainingEntries(entries, rows)
  const canRunLogins = !isPassword && entries.length > 0 && !overLimit && site.ok && !running
  const canRunRest = !isPassword && !running && rows.length > 0 && rest.length > 0 && !overLimit && site.ok
  const canRunPassword = isPassword && password !== "" && passwordOneLine && site.ok && !pwLoading

  const modeOptions = [
    { value: "auto", label: describeKinds(kinds) || "Logins (recognized)" },
    { value: "password", label: "Password" },
  ] as const satisfies ReadonlyArray<{ value: InputMode; label: string }>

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

  /** Sends `list` in requests of ten, keeping `kept` (the answers of an earlier part of the same run) in front. */
  async function runEntries(list: LoginEntry[], kept: LinkedRow[]) {
    const controller = new AbortController()
    abortRef.current = controller
    setRunning(true)
    setStopped(false)
    setRows(kept)
    setFilter("all")
    setProgress({ done: 0, total: list.length })
    const options = {
      want,
      site: siteValue,
      password: accountPasswordFor(entries, accountPassword),
      after: importedAfterIso,
      before: importedBeforeIso,
    }
    try {
      let done = 0
      for (const chunk of splitChunks(list, LINKED_REQUEST_SIZE)) {
        let batch: LinkedRow[]
        try {
          const res = await fetch("/api/lookup/associate", {
            method: "POST",
            headers: JSON_HEADERS,
            body: JSON.stringify(buildAssociateBody(chunk, options)),
            signal: controller.signal,
          })
          const json = await res.json()
          if (!res.ok || !json.success) throw new Error(json.error || `Lookup failed (${res.status})`)
          batch = (json.results as AssociateResultJson[]).map(result => ({ login: result.login, result }))
        } catch (err) {
          if (controller.signal.aborted) break
          const message = err instanceof Error ? err.message : "Lookup failed"
          batch = chunk.map(entry => ({ login: entry.login, failed: message }))
        }
        done += chunk.length
        setRows(prev => [...prev, ...batch])
        setProgress({ done, total: list.length })
      }
    } finally {
      setStopped(controller.signal.aborted)
      setRunning(false)
      abortRef.current = null
    }
  }

  async function runPassword() {
    if (!canRunPassword || !site.ok) return
    setPwLoading(true)
    setPwView(null)
    setPwSummary({ status: "loading" })
    const domain = site.site
    // The counted summary runs beside the lookup, so the quick one is not held up by the slow one.
    void (async () => {
      try {
        const res = await fetch("/api/lookup/counted", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ password }) })
        const json = await res.json()
        if (!res.ok || !json.success) throw new Error(res.status === 408 ? "Too common to count in time." : json.error || `Counting failed (${res.status})`)
        setPwSummary({ status: "ready", data: json as CountedPasswordSummaryJson })
      } catch (err) {
        setPwSummary({ status: "error", message: err instanceof Error ? err.message : "Counting failed" })
      }
    })()
    try {
      const res = await fetch("/api/lookup/password", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify(buildPasswordBody({
          password,
          type: pwType,
          limit: clampLimit(limitInput),
          domain,
          after: importedAfterIso,
          before: importedBeforeIso,
        })),
      })
      const json = await res.json()
      if (res.status === 408) {
        setPwView({ kind: "timeout" })
        return
      }
      if (!res.ok || !json.success) throw new Error(json.error || `Lookup failed (${res.status})`)
      setPwView({ kind: "rows", rows: json.results as PasswordRowJson[], hasMore: Boolean(json.has_more), partial: Boolean(json.partial) })
    } catch (err) {
      toast({ title: "Lookup failed", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" })
    } finally {
      setPwLoading(false)
    }
  }

  /** "Find linked" on a password row: the login goes into the box, looked up for the other kind of login. Nothing runs until the button is pressed. */
  function findLinked(row: PasswordRowJson) {
    const target = findLinkedTarget(row)
    setInputMode("auto")
    setRawInput(target.login)
    setWant(target.want)
    setSiteInput(target.site)
    setFileName(null)
    setRows([])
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
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Read the box as</label>
          <SegmentedToggle label="How the box is read" value={inputMode} options={modeOptions} onChange={setInputMode} disabled={running || pwLoading} />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {isPassword ? "A password (one line)" : `E-mails, usernames or phones (one per line, max ${LINKED_MAX_PER_LIST})`}
          </label>
          <Textarea
            value={rawInput}
            onChange={e => { setRawInput(e.target.value); setFileName(null) }}
            placeholder={isPassword ? "the password, as typed" : "alice_w\nbob.example@mail.test\n+1 (555) 010-0100\n..."}
            className="resize-none font-mono text-xs min-h-[160px]"
            spellCheck={false}
            disabled={running}
          />
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[10px] ${overLimit ? "text-destructive font-medium" : "text-muted-foreground"}`}>
              {isPassword
                ? (passwordOneLine ? "" : "A password is one line.")
                : `${entries.length} / ${LINKED_MAX_PER_LIST}${overLimit ? " — too many" : ""}${parsed.skipped > 0 ? ` · ${parsed.skipped} skipped (too long or odd characters)` : ""}`}
            </span>
            {rawInput && !running && (
              <button
                type="button"
                onClick={() => { setRawInput(""); setFileName(null); setRows([]); setPwView(null); setPwSummary({ status: "idle" }) }}
                className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-0.5"
              >
                <X className="h-2.5 w-2.5" />Clear
              </button>
            )}
          </div>
          {!isPassword && (
            <>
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
            </>
          )}
        </div>

        {!isPassword && parsed.skippedSites.length > 0 && (
          <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-[11px]">
            <div className="font-medium">Not a login, skipped ({parsed.skippedSites.length})</div>
            <div className="font-mono text-muted-foreground break-all">
              {parsed.skippedSites.slice(0, LINKED_MAX_SKIPPED_SHOWN).join(", ")}{parsed.skippedSites.length > LINKED_MAX_SKIPPED_SHOWN ? ", …" : ""}
            </div>
          </div>
        )}

        {!isPassword && (
          <div className="space-y-1">
            <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Look for the linked</label>
            <SegmentedToggle label="Kind of login to find" value={want} options={WANT_OPTIONS} onChange={setWant} disabled={running} />
            {want === "auto" && <p className="text-[10px] text-muted-foreground">An e-mail looks for its username, anything else for an e-mail address.</p>}
          </div>
        )}

        {isPassword && (
          <>
            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Kind of login</label>
              <SegmentedToggle label="Kind of login that uses it" value={pwType} options={TYPE_OPTIONS} onChange={setPwType} disabled={pwLoading} />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Logins to show (1 to {PASSWORD_MAX_LIMIT})</label>
              <Input type="number" min={1} max={PASSWORD_MAX_LIMIT} value={limitInput} onChange={e => setLimitInput(e.target.value)} className="text-xs" />
            </div>
          </>
        )}

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {isPassword ? "Only on this site (optional)" : "Site the logins are known from (optional)"}
          </label>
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

        {!isPassword && entries.length === 1 && (
          <div className="space-y-1">
            <label className="text-[10px] uppercase tracking-wider text-muted-foreground">A password the account is known to use (optional)</label>
            <Input
              value={accountPassword}
              onChange={e => setAccountPassword(e.target.value)}
              className="font-mono text-xs"
              spellCheck={false}
              autoComplete="off"
              disabled={running}
            />
            <p className="text-[10px] text-muted-foreground">Sent in the request body only. Never logged.</p>
          </div>
        )}

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Only imported in a window (optional)</label>
          <div><ImportedWindowFilter value={importedWindow} onChange={setImportedWindow} /></div>
          <p className="text-[10px] text-muted-foreground">Applies to the lookups. The overview counts all time.</p>
        </div>

        {overLimit && (
          <div className="flex items-start gap-2 rounded-md bg-destructive/10 border border-destructive/20 p-2">
            <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0 mt-0.5" />
            <p className="text-[11px] text-destructive">Remove {entries.length - LINKED_MAX_PER_LIST} login{entries.length - LINKED_MAX_PER_LIST === 1 ? "" : "s"} to continue.</p>
          </div>
        )}

        {isPassword ? (
          <Button className="w-full" onClick={runPassword} disabled={!canRunPassword}>
            {pwLoading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Looking up…</> : <><Search className="mr-2 h-4 w-4" />Find logins</>}
          </Button>
        ) : running ? (
          <Button variant="outline" className="w-full" onClick={() => abortRef.current?.abort()}>
            <Square className="mr-2 h-4 w-4" />Stop
          </Button>
        ) : (
          <div className="flex flex-col gap-2">
            <Button className="w-full" onClick={() => runEntries(entries, [])} disabled={!canRunLogins}>
              <Search className="mr-2 h-4 w-4" />Find linked logins{entries.length > 0 ? ` for ${entries.length}` : ""}
            </Button>
            {canRunRest && (
              <Button variant="outline" className="w-full" onClick={() => runEntries(rest, keepAnswered(rows))}>
                <RotateCw className="mr-2 h-4 w-4" />Run the rest ({rest.length})
              </Button>
            )}
          </div>
        )}
      </div>

      {/* ── Right panel: results ── */}
      <div className="flex-1 overflow-auto p-4">
        {isPassword ? (
          <>
            {!pwView && !pwLoading && (
              <div className="flex h-full items-center justify-center text-muted-foreground text-sm">Enter a password on the left and press Find logins</div>
            )}
            {pwLoading && !pwView && (
              <div className="flex h-full items-center justify-center gap-2 text-muted-foreground text-sm">
                <Loader2 className="h-5 w-5 animate-spin" />Looking for the logins that use it…
              </div>
            )}
            {pwView && <LinkedPasswordResults view={pwView} summary={pwSummary} onOverview={setOverviewLogin} onFindLinked={findLinked} />}
          </>
        ) : (
          <>
            {rows.length === 0 && !running && (
              <div className="flex h-full items-center justify-center text-muted-foreground text-sm">Paste logins on the left and press Find linked logins</div>
            )}
            {(rows.length > 0 || running) && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="secondary">{running ? `Checked ${progress.done} of ${progress.total}` : `${rows.length} checked`}</Badge>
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
                    <LinkedLoginBlock key={`${i}-${row.login}`} row={row} filter={filter} onCopy={copy} onOverview={setOverviewLogin} />
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <LinkedOverviewCard login={overviewLogin} onClose={() => setOverviewLogin(null)} />
    </div>
  )
}
```

- [ ] **Step 7: The page, and delete the two old panels**

Replace `app/linked/page.tsx` with:

```tsx
"use client"
export const dynamic = "force-dynamic"

import { Link2 } from "lucide-react"
import { useAuth } from "@/hooks/useAuth"
import { LinkedPanel } from "@/components/linked-panel"

export default function LinkedLoginsPage() {
  useAuth(true)

  return (
    <div className="flex h-full flex-col">
      <div className="border-b px-6 py-5">
        <h1 className="text-xl font-bold flex items-center gap-2">
          <Link2 className="h-5 w-5 text-primary" />
          Linked Logins
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Enter an e-mail, a username, a phone or a password: see which other logins belong to the same account, and open any login for what the table holds on it.
          Heuristics show their evidence; they are not proof.
        </p>
      </div>
      <LinkedPanel />
    </div>
  )
}
```

Run:

```bash
git rm -q components/linked-login-panel.tsx components/linked-password-panel.tsx
```

- [ ] **Step 8: Run the page test, typecheck and lint**

Run: `npx vitest run __tests__/linked-page.test.ts`
Expected: PASS (7 tests).

Run: `npm run typecheck`
Expected: no output (exit 0). If `as const satisfies` with a computed `modeOptions` is rejected, annotate it as `ReadonlyArray<{ value: InputMode; label: string }>` instead (the label is computed per render, so it cannot be a const tuple of literals; if the compiler complains, that is the fix).

Run: `npm run lint`
Expected: `No ESLint warnings or errors`.

- [ ] **Step 9: Commit**

```bash
git add components/linked-login-results.tsx components/linked-password-results.tsx components/linked-overview-card.tsx components/linked-panel.tsx app/linked/page.tsx __tests__/linked-page.test.ts
git commit -m "$(cat <<'EOF'
feat(linked): one box, an Auto lookup, Run the rest, and the overview card

The two panels become one: what is pasted is recognized (e-mail, username, phone, or a password by the chip), each login opens into a card of what the table holds on it, a password opens a counted summary above its logins, and a button re-sends only the logins that failed or were never reached.

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: Docs, the full gate

**Files:**
- Modify: `README.md` (the "Linked logins" feature bullet and the paragraph after the association section)
- Modify: `docs/superpowers/specs/2026-11-24-linked-logins-page-design.md` (status line)

- [ ] **Step 1: README: the feature bullet**

In `README.md`, replace the whole "Linked logins" bullet (the line that starts `- **Linked logins** — the login association and password lookups as a page`) with:

```markdown
- **Linked logins** — one box on `/linked` (no API key needed) that recognizes what is pasted: e-mails, usernames and phones (phones cleaned of spaces and dashes), `mailto:` and `<...>` wrappers removed, a trailing `:password` dropped, lines that are only a site skipped and listed, a `.txt` upload, up to 200 logins a run. **Auto** looks for the username of an e-mail login and an e-mail address for any other login (or fix one kind for the whole run); each answer lists candidates with a confidence and the evidence, narrows by confidence chips and exports as CSV, and a **Run the rest** button re-sends the logins that failed or were never reached after a Stop or a suspend. Each login opens an **overview** of what the table holds on it, counted and never inferred: rows, sites, first and last imported, the sites with the most rows, and the passwords it uses (all time, in one capped scan: a login with 500 or more site and password combinations is "too common" and its numbers are lower bounds). A password (the **Password** chip) shows a counted summary and the logins that use it, each with its own overview and a **Find linked** button. These are heuristics, not proof (`lib/linked-input.ts`, `lib/login-counted.ts`, `lib/login-association-answer.ts`, `POST /api/lookup/associate`, `/password` and `/counted`)
```

- [ ] **Step 2: README: the paragraph after the association section**

In `README.md`, replace the paragraph that starts `The Linked Logins page (\`/linked\`) runs both lookups from the app without an API key` with:

```markdown
The Linked Logins page (`/linked`) runs both lookups from the app without an API key: it signs in with the session and calls `POST /api/lookup/associate` and `POST /api/lookup/password`, which take the same bodies and answer the same way as the v1 routes (the checks are shared in `lib/login-association-answer.ts`), and `POST /api/lookup/counted` for the overview (`{ "login": ... }` or `{ "password": ... }`; counted from the table, all time). The page sends a pasted list in requests of 10, three logins at a time on the server, so a list of 200 takes a few minutes; Stop ends a run early and keeps what has been answered. Measured on the live table: the overview of a rare login takes about 0.3 s, a login with a few hundred rows 0.6 to 2 s, and a common one 0.2 to 5 s; a password summary takes 0.3 to 1 s. A password typed on the page travels in the request body only and is never logged, stored in the browser or put in the address. Design: `docs/superpowers/specs/2026-11-24-linked-logins-page-design.md`.
```

- [ ] **Step 3: Spec status**

In `docs/superpowers/specs/2026-11-24-linked-logins-page-design.md`, replace the start of the Status line, `Status: **stage 1 (the page as first built) is built and deployed to the real local app on 2026-11-24 (branch \`feat/linked-logins-page\`, not merged); the overview, decided the same day after a design review with the owner, is not built.**`, with `Status: **stage 1 and slice 1 of the overview (the one box, Auto, Run the rest, the counted group) are built on branch \`feat/linked-logins-page\`; slice 1 is deployed to the real local app once Task 7 of its plan has run, and nothing is merged yet; slice 2 (the inferred group in the card) and slice 3 (hops) are not built.**`

- [ ] **Step 4: Run the whole gate**

Run: `npm run typecheck`
Expected: no output (exit 0).

Run: `npm test`
Expected: every test passes; the live files skip without their flags (`LA_LIVE`, `LC_LIVE`).

Run: `npm run lint`
Expected: `No ESLint warnings or errors`.

- [ ] **Step 5: Commit**

```bash
git add README.md docs/superpowers/specs/2026-11-24-linked-logins-page-design.md
git commit -m "$(cat <<'EOF'
docs(linked): README and spec status for slice 1 of the overview

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 7: Deploy slice 1 to the real local app

The owner decided each slice is deployed to the real local app for their feedback (build order in the spec), with a rollback tag first. Local only: the ports bind to `127.0.0.1`. Do not deploy anywhere else.

**Files:** none (Docker only).

- [ ] **Step 1: Tag the running image as the rollback, and check it is safe to restart**

```bash
cd /home/cole/Desktop/ulp-suite
export DOCKER_CONFIG=<a scratch directory holding {} in config.json>
TAG="rollback-$(date -u +%Y%m%d-%H%Mz)"
docker tag "$(docker inspect -f '{{.Image}}' ulpsuite_app)" "ulp-suite-app:$TAG" && echo "rollback tag: $TAG"
ls -A inbox/processing; df -h / | tail -1; docker inspect -f '{{.State.Health.Status}}' ulpsuite_app
```
Expected: a rollback tag line; `inbox/processing` empty (no import is running; if it is not empty, wait: do not restart the app mid-import); at least 100 GB free; `healthy`.

- [ ] **Step 2: Build the candidate from the branch commit, in the background**

```bash
git archive HEAD | docker build -t ulp-suite-app:linked-slice1-candidate - > "<scratch>/build-slice1.log" 2>&1; echo "exit $?" >> "<scratch>/build-slice1.log"
```
Run it as a background command and read the log's last line once when the notice arrives (the notice only covers the launcher shell). Expected last line: `exit 0`. The Dockerfile's `next build` is the CI gate's build step.

- [ ] **Step 3: Re-check, then deploy from the primary checkout**

```bash
test -z "$(ls -A inbox/processing)" && docker tag ulp-suite-app:linked-slice1-candidate ulp-suite-app:latest && docker compose up -d --no-build app
```
Expected: the app container is recreated and starts.

- [ ] **Step 4: Smoke check**

```bash
B=http://127.0.0.1:3000
curl -s -o /dev/null --retry 30 --retry-delay 2 --retry-connrefused --retry-all-errors -w "login page: %{http_code}\n" $B/login
curl -s -o /dev/null -w "/linked signed out: %{http_code}\n" $B/linked
for p in associate password counted; do curl -s -o /dev/null -w "POST /api/lookup/$p, no session: %{http_code}\n" -X POST -H 'Content-Type: application/json' -d '{"login":"x"}' $B/api/lookup/$p; done
docker inspect -f '{{.State.Health.Status}}' ulpsuite_app
docker logs --tail 15 ulpsuite_app 2>&1 | cut -c1-160
```
Expected: login page `200`, `/linked` `307`, the three routes `401`, `healthy`, and no errors in the log (a line `DDL ... already applied`).

- [ ] **Step 5: Record it in memory and tell the owner what to try**

Update `project_linked_logins_page_2026_11_24.md` in the memory folder: slice 1 deployed with its date, the image id of `ulp-suite-app:linked-slice1-candidate`, the new rollback tag (the previous running image), what the owner tests (paste a mixed list: e-mails, usernames, phones, a `login:password` line and a URL line; open an Overview; use the Password chip; Stop a long run and press Run the rest), and that slice 2 and 3 are pending the owner's feedback. Then report to the owner: the URL (`http://127.0.0.1:3000/linked`, this laptop only), the rollback command, and that the branch is still unmerged.

If any smoke check fails: stop, roll back with `docker tag ulp-suite-app:<rollback-tag> ulp-suite-app:latest && docker compose up -d --no-build app`, and report what failed.
