import { describe, test, expect } from 'vitest'
import {
  ASSOCIATE_LIMITS,
  PASSWORD_LOOKUP_LIMITS,
  associateLogin,
  buildPasswordLookupSql,
  confidenceOf,
  isRareHandle,
  overlapOf,
  passwordCore,
  reasonFor,
  loginForms,
  loginMatch,
  lookupPassword,
  newCandidateState,
  parseAssociateItem,
  parsePasswordLookup,
  tokenClause,
  type AssociateItem,
  type CandidateState,
  type QueryRunner,
} from '@/lib/login-association'

// Every name, site and password below is synthetic: the repository is public.
const PW = 'Sup3rSecretPw' // 13 characters: long enough to count as cross-site evidence

type Row = Record<string, unknown>
type Handler = (tag: string, sql: string, params: Record<string, unknown>) => Row[] | Error

function runnerOf(handler: Handler) {
  const calls: Array<{ tag: string; sql: string; params: Record<string, unknown> }> = []
  const run: QueryRunner = async (sql, params) => {
    const tag = /^\s*\/\* assoc:(\w+) \*\//.exec(sql)?.[1] ?? 'untagged'
    calls.push({ tag, sql, params })
    const out = handler(tag, sql, params)
    if (out instanceof Error) throw out
    return out
  }
  return { run, calls }
}

const item = (over: Partial<AssociateItem> = {}): AssociateItem => ({ login: 'alice_w', want: 'email', ...over })

describe('parseAssociateItem', () => {
  test('a login alone is enough; it is trimmed, its case is kept, and the wanted kind defaults to email', () => {
    expect(parseAssociateItem({ login: '  Alice_W ' })).toEqual({ ok: true, item: { login: 'Alice_W', want: 'email' } })
  })

  test('the optional password and site come through, the site lowercased and without a leading www.', () => {
    const r = parseAssociateItem({ login: 'alice_w', password: PW, site: ' WWW.Example-Site.test ', want: 'username' })
    expect(r).toEqual({ ok: true, item: { login: 'alice_w', want: 'username', password: PW, site: 'example-site.test' } })
  })

  test.each([
    ['not an object', 'alice'],
    ['no login', {}],
    ['a login that is not a string', { login: 42 }],
    ['an empty login', { login: '   ' }],
    ['a login longer than the limit', { login: 'a'.repeat(ASSOCIATE_LIMITS.maxLoginLength + 1) }],
    ['a login with a control character', { login: 'ali\u0000ce' }],
    ['a password that is not a string', { login: 'a', password: 1 }],
    ['a password longer than the limit', { login: 'a', password: 'p'.repeat(ASSOCIATE_LIMITS.maxPasswordLength + 1) }],
    ['a site that is a URL', { login: 'a', site: 'https://example.test/path' }],
    ['a site with a space', { login: 'a', site: 'exa mple.test' }],
    ['an unknown wanted kind', { login: 'a', want: 'fax' }],
  ])('rejects %s', (_name, raw) => {
    const r = parseAssociateItem(raw)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.length).toBeGreaterThan(5)
  })

  test('an empty password or site means "not given"', () => {
    expect(parseAssociateItem({ login: 'a', password: '', site: '' })).toEqual({ ok: true, item: { login: 'a', want: 'email' } })
  })
})

describe('parseAssociateItem: variants', () => {
  test('true asks for the changed forms of the passwords; absent or false does not; anything else is refused', () => {
    expect(parseAssociateItem({ login: 'alice_w', variants: true })).toMatchObject({ ok: true, item: { variants: true } })
    expect((parseAssociateItem({ login: 'alice_w' }) as { item: AssociateItem }).item.variants).toBeUndefined()
    expect((parseAssociateItem({ login: 'alice_w', variants: false }) as { item: AssociateItem }).item.variants).toBeUndefined()
    expect(parseAssociateItem({ login: 'alice_w', variants: 'yes' })).toEqual({ ok: false, error: 'variants must be true or false' })
  })
})

describe('tokenClause', () => {
  test('one parameterised hasToken per distinct lowercase word of the login', () => {
    const t = tokenClause('Alice_W-42_alice')
    expect(t.params).toEqual({ t0: 'alice', t1: 'w', t2: '42' })
    expect(t.sql).toBe('hasToken(email, {t0:String}) AND hasToken(email, {t1:String}) AND hasToken(email, {t2:String})')
  })

  test('only ASCII letters are folded, because ClickHouse lower() folds only those: other letters stay as they are', () => {
    expect(tokenClause('JÖRG').params).toEqual({ t0: 'jÖrg' })
  })

  test('a login with no word characters has no token clause (1 is always true), never an empty AND', () => {
    expect(tokenClause('___')).toEqual({ sql: '1', params: {} })
  })
})

function state(over: Partial<CandidateState> = {}): CandidateState {
  return { ...newCandidateState(), ...over }
}
const ctx = (over: Partial<{ distinctive: boolean; anchored: boolean }> = {}) => ({ distinctive: true, anchored: true, ...over })

describe('overlapOf: what a candidate has in common with the login', () => {
  test('a candidate with no password link has no overlap, and its sharers count as unknown', () => {
    expect(overlapOf(state({ observed: true, handleRows: 4 }))).toEqual({ sites: 0, passwords: 0, sharers: 99, people: 99, variants: 0 })
  })

  test('the sites a shared password is used on, how many of the login\'s passwords it uses, and the fewest logins and different people that share one', () => {
    expect(overlapOf(state({ pwGlobal: 44, pwGlobalSites: 105, pwPeople: 6, passwords: new Set(['p1']) }))).toEqual({ sites: 105, passwords: 1, sharers: 44, people: 6, variants: 0 })
    expect(overlapOf(state({ pwSite: new Map([['a.test', 2]]), pwPeople: 2, passwords: new Set(['p1', 'p2']) }))).toEqual({ sites: 1, passwords: 2, sharers: 2, people: 2, variants: 0 })
  })

  test('the same site seen by two probes counts once; a handle address that uses an account password is a password link on its sites', () => {
    expect(overlapOf(state({ pwSite: new Map([['a.test', 3]]), pwSiteOther: new Map([['a.test', 5], ['b.test', 5]]), passwords: new Set(['p1']) })).sites).toBe(2)
    expect(overlapOf(state({ tiedSites: new Set(['a.test', 'b.test']) }))).toEqual({ sites: 2, passwords: 1, sharers: 99, people: 99, variants: 0 })
  })
})

describe('confidenceOf: the evidence and the overlap decide, a handle never does', () => {
  // A password of the login, used by the candidate on `pwGlobalSites` sites, that `pwPeople` different people use.
  const linked = (over: Partial<CandidateState> = {}) => state({ passwords: new Set(['p1']), pwGlobal: 44, pwPeople: 29, pwGlobalSites: 1, ...over })

  test('no password in common is low, whatever the handle or a sign-in says', () => {
    expect(confidenceOf(state(), ctx())).toBe('low')
    expect(confidenceOf(state({ observed: true, handleRows: 9, handleSites: new Set(['a.test']), provider: new Set(['accounts.google.com']) }), ctx())).toBe('low')
  })

  test('sites weigh against the people who use the password: 3 or more sites and as many sites as people is medium, 10 or more and twice as many is high', () => {
    const at = (sites: number, people: number) => confidenceOf(linked({ pwGlobalSites: sites, pwPeople: people }), ctx())
    expect([at(2, 5), at(4, 5), at(5, 5), at(9, 5), at(10, 5), at(105, 5)]).toEqual(['low', 'low', 'medium', 'medium', 'high', 'high'])
    expect([at(10, 29), at(29, 29), at(57, 29), at(58, 29), at(105, 29)]).toEqual(['low', 'medium', 'medium', 'high', 'high']) // 105 sites among 29 people
  })

  test('a password that many people use proves little on a few sites, however many logins it is', () => {
    expect(confidenceOf(linked({ pwGlobalSites: 9, pwPeople: 60 }), ctx())).toBe('low')
    expect(confidenceOf(linked({ pwGlobalSites: 9, pwPeople: 60, pwGlobal: 90 }), ctx())).toBe('low')
  })

  test('two different passwords of the login in common is high when few people use them, and weighs against the people like one password otherwise', () => {
    expect(confidenceOf(linked({ passwords: new Set(['p1', 'p2']), pwPeople: 2 }), ctx())).toBe('high')
    expect(confidenceOf(linked({ passwords: new Set(['p1', 'p2']), pwPeople: 29 }), ctx())).toBe('low')
    expect(confidenceOf(linked({ passwords: new Set(['p1', 'p2']), pwPeople: 29, pwGlobalSites: 58 }), ctx())).toBe('high')
  })

  test('a password that two people or fewer use is medium on one site, and never high there: one site and one login is thin', () => {
    expect(confidenceOf(linked({ pwGlobal: 1, pwPeople: 1 }), ctx())).toBe('medium')
    expect(confidenceOf(linked({ pwGlobal: 2, pwPeople: 2 }), ctx())).toBe('medium')
    expect(confidenceOf(linked({ pwGlobal: 3, pwPeople: 3 }), ctx())).toBe('low')
    expect(confidenceOf(linked({ pwGlobal: 2, pwPeople: 2, pwGlobalSites: 10 }), ctx())).toBe('high')
  })

  test('a link whose sharers are not known (a handle address that only matches by name) is low', () => {
    expect(confidenceOf(state({ tiedSites: new Set(['a.test', 'b.test', 'c.test']), passwords: new Set(['p1']) }), ctx())).toBe('low')
  })

  test('a handle on many sites that is not pinned to one (no site, no password given) is too likely to be several people: its links stay low', () => {
    expect(confidenceOf(linked({ pwGlobalSites: 105 }), ctx({ anchored: false, distinctive: false }))).toBe('low')
    expect(confidenceOf(linked({ pwGlobalSites: 105 }), ctx({ anchored: false, distinctive: true }))).toBe('high')
    expect(confidenceOf(linked({ pwGlobalSites: 105 }), ctx({ anchored: true, distinctive: false }))).toBe('high')
  })
})

describe('reasonFor: the level said in the numbers it is made of', () => {
  const linked = (over: Partial<CandidateState> = {}) => state({ passwords: new Set(['p1']), pwGlobal: 44, pwPeople: 29, pwGlobalSites: 1, ...over })

  test('a candidate with no password in common says that a handle or a sign-in is not evidence', () => {
    expect(reasonFor(state({ observed: true, handleRows: 5 }), ctx())).toBe('Nothing in common but the handle or a sign-in, which is not evidence.')
  })

  test('a high link says the sites it stands on, or the rare password', () => {
    expect(reasonFor(linked({ pwGlobalSites: 105 }), ctx())).toBe('105 sites among 29 people who use the password: at least 2 sites for each person.')
    expect(reasonFor(linked({ pwGlobalSites: 12, pwPeople: 1, pwGlobal: 1 }), ctx())).toBe('A password only 1 person uses, on 12 sites.')
    expect(reasonFor(linked({ passwords: new Set(['p1', 'p2']), pwPeople: 2, pwGlobal: 2 }), ctx())).toBe("A password only 2 people use, on 1 site and 2 of the login's passwords in common.")
  })

  test('a medium link says why it is not high', () => {
    expect(reasonFor(linked({ pwGlobal: 1, pwPeople: 1 }), ctx())).toBe("A password only 1 person uses, on 1 site; high needs 10 sites or two of the login's passwords.")
    expect(reasonFor(linked({ pwGlobalSites: 5, pwPeople: 5 }), ctx())).toBe('5 sites among 5 people who use the password: at least as many sites as people; high needs 10 sites and 2 for each person.')
  })

  test('a low link says what it lacks, and says so when the number of people is not known', () => {
    expect(reasonFor(linked({ pwGlobalSites: 10 }), ctx())).toBe('10 sites among 29 people who use the password: medium needs 3 sites and at least as many sites as people, or a password 2 people or fewer use.')
    expect(reasonFor(state({ tiedSites: new Set(['a.test', 'b.test', 'c.test']), passwords: new Set(['p1']) }), ctx())).toBe('How many people use the password is not known.')
  })

  test('a link held at low only because the login is on many sites and was not pinned says what it would be', () => {
    expect(reasonFor(linked({ pwGlobalSites: 105 }), ctx({ anchored: false, distinctive: false }))).toBe(
      'Held at low (would be high): the login is on more than 5 sites and was not pinned to a site or a password.')
    expect(reasonFor(linked({ pwGlobalSites: 1 }), ctx({ anchored: false, distinctive: false }))).toContain('29 people who use the password')
  })
})

describe('associateLogin', () => {
  test('anchored on a site: the e-mail that shares the account password there is a candidate with its overlap, the evidence and the queries in order', async () => {
    const { run, calls } = runnerOf((tag, _sql, p) => {
      if (tag === 'own') return [{ domain: 'example-site.test', password: PW }, { domain: 'other.test', password: 'x' }]
      if (tag === 'anchor') return [{ password: PW }]
      if (tag === 's1' && p.d === 'example-site.test') return [{ e: 'alice@mail.test', login_type: 'email' }, { e: 'alice2', login_type: 'username' }]
      if (tag === 's2') return [{ e: 'alice@mail.test', login_type: 'email', sites: '3' }]
      return []
    })
    const r = await associateLogin(item({ site: 'example-site.test' }), run)
    expect(r.anchored).toBe(true)
    expect(r.loginSites).toEqual(['example-site.test', 'other.test'])
    expect(r.candidates[0]).toMatchObject({ login: 'alice@mail.test', confidence: 'medium', overlap: { sites: 3, passwords: 1, sharers: 1 } })
    expect(r.candidates[0].evidence).toContain('same password as the username on example-site.test (2 logins share it)')
    expect(r.candidates.map(c => c.login)).not.toContain('alice2') // a username is not an e-mail
    expect(calls.map(c => c.tag)).toEqual(['own', 'anchor', 's1', 's1', 's2', 'handle']) // no address with the handle exists, so there is nothing to tie to a password
  })

  test('the password given by the caller is a basis too: it pins the account even when the table has no row for that password', async () => {
    const { run, calls } = runnerOf((tag, _sql, p) => {
      if (tag === 's1') return p.p === 'PwFromTheList1' ? [{ e: 'bob@mail.test', login_type: 'email' }] : []
      return []
    })
    const r = await associateLogin(item({ login: 'bob_k', password: 'PwFromTheList1', site: 'example-site.test' }), run)
    expect(calls.some(c => c.tag === 's1' && c.params.d === 'example-site.test' && c.params.p === 'PwFromTheList1')).toBe(true)
    expect(calls.some(c => c.tag === 's2' && c.params.p === 'PwFromTheList1')).toBe(true)
    expect(r.anchored).toBe(true)
    expect(r.candidates[0]).toMatchObject({ login: 'bob@mail.test', confidence: 'medium', overlap: { sites: 1, passwords: 1, sharers: 1 } })
  })

  test('a password shorter than 8 characters is never probed across sites', async () => {
    const { run, calls } = runnerOf((tag) => (tag === 'own' ? [{ domain: 'example-site.test', password: 'short1' }] : []))
    await associateLogin(item({ site: 'example-site.test' }), run)
    expect(calls.filter(c => c.tag === 's2')).toHaveLength(0)
  })

  test('a password shared by 300 or more logins tells nothing: its logins are not candidates', async () => {
    const crowd = Array.from({ length: ASSOCIATE_LIMITS.popularityCap }, (_, i) => ({ e: `user${i}@mail.test`, login_type: 'email', sites: '1' }))
    const { run } = runnerOf((tag) => {
      if (tag === 'own') return [{ domain: 'example-site.test', password: PW }]
      if (tag === 's2') return crowd
      return []
    })
    const r = await associateLogin(item({ site: 'example-site.test' }), run)
    expect(r.candidates).toEqual([])
  })

  test('the reuse query runs under the popularity cap so a common password cannot scan the table', async () => {
    const { run, calls } = runnerOf((tag) => (tag === 'own' ? [{ domain: 'example-site.test', password: PW }] : []))
    await associateLogin(item({ site: 'example-site.test' }), run)
    const s2 = calls.find(c => c.tag === 's2')!
    expect(s2.sql).toContain(`max_rows_to_group_by = ${ASSOCIATE_LIMITS.popularityCap}`)
    expect(s2.sql).toContain("group_by_overflow_mode = 'break'")
    expect(s2.sql).toContain('optimize_use_projections = 0')
    expect(s2.sql).toContain('lower(email) != lower({n:String})')
  })

  test('a handle with 500 address rows is too common to attribute', async () => {
    const many = Array.from({ length: ASSOCIATE_LIMITS.maxGroups }, (_, i) => ({ e: `alice_w@m${i}.test`, domain: `m${i}.test`, rows: '1' }))
    const { run } = runnerOf((tag) => (tag === 'handle' ? many : []))
    const r = await associateLogin(item(), run)
    expect(r.tooCommon).toBe(true)
  })

  test('an address with the handle as its local part is a candidate; its password in common counts as a password link on one site, and its handle counts for nothing', async () => {
    const { run } = runnerOf((tag) => {
      if (tag === 'own') return [{ domain: 'example-site.test', password: PW }]
      if (tag === 'handle') return [{ e: 'alice_w@mail.test', domain: 'mail.test', rows: '2' }]
      if (tag === 'tied') return [{ e: 'alice_w@mail.test', domain: 'mail.test' }]
      return []
    })
    const r = await associateLogin(item({ site: 'example-site.test' }), run)
    expect(r.candidates[0]).toMatchObject({ login: 'alice_w@mail.test', confidence: 'low', overlap: { sites: 1, passwords: 1, sharers: 99 } })
    expect(r.candidates[0].evidence).toContain('uses the handle and one of the account')
  })

  test('a sign-in page of a mail provider implies the address at that provider, even though no row shows it: a lead, so low', async () => {
    const { run } = runnerOf((tag) => (tag === 'own' ? [{ domain: 'accounts.google.com', password: 'pw' }] : []))
    const r = await associateLogin(item({ login: 'carol_d' }), run)
    expect(r.candidates[0]).toMatchObject({ login: 'carol_d@gmail.com', confidence: 'low', overlap: { sites: 0, passwords: 0, sharers: 99 } })
    expect(r.candidates[0].evidence).toContain('(address not seen in table)')
  })

  test('a query that fails is reported by kind without its text, and the other signals still count', async () => {
    const { run } = runnerOf((tag) => {
      if (tag === 'own') return [{ domain: 'example-site.test', password: PW }]
      if (tag === 's1') return [{ e: 'alice@mail.test', login_type: 'email' }]
      if (tag === 's2') return new Error(`Code: 159. DB::Exception: Timeout exceeded while reading ${PW}`)
      return []
    })
    const r = await associateLogin(item({ site: 'example-site.test' }), run)
    expect(r.errors).toEqual(['reuse: timed out'])
    expect(JSON.stringify(r)).not.toContain(PW)
    expect(r.candidates[0].login).toBe('alice@mail.test')
  })

  test('a failure of the first query is an answer with an error, never a throw', async () => {
    const { run } = runnerOf(() => new Error('connect ECONNREFUSED'))
    const r = await associateLogin(item(), run)
    expect(r.errors.length).toBeGreaterThan(0)
    expect(r.candidates).toEqual([])
  })

  test('asking for usernames looks only at logins of that kind and never runs the e-mail-only signals', async () => {
    const { run, calls } = runnerOf((tag) => {
      if (tag === 'own') return [{ domain: 'accounts.google.com', password: PW }]
      if (tag === 's1') return [{ e: 'dave@mail.test', login_type: 'email' }, { e: 'dave_x', login_type: 'username' }]
      return []
    })
    const r = await associateLogin(item({ login: 'dave@mail.test', want: 'username' }), run)
    expect(r.candidates.map(c => c.login)).toEqual(['dave_x'])
    expect(calls.some(c => c.tag === 'handle' || c.tag === 'tied')).toBe(false)
  })

  test('every query is tagged, parameterised (no value is spliced into the text) and carries the exact-login predicate', async () => {
    const { run, calls } = runnerOf((tag) => (tag === 'own' ? [{ domain: 'example-site.test', password: PW }] : []))
    await associateLogin(item({ login: "O'Brien\\x", site: 'example-site.test' }), run)
    for (const c of calls) {
      expect(c.tag).not.toBe('untagged')
      expect(c.sql).not.toContain('Brien')
      expect(c.sql).not.toContain(PW)
    }
    expect(calls[0].sql).toContain('lower(email) = lower({n:String})')
    expect(calls[0].params.n).toBe("O'Brien\\x")
  })

  test('the queries that read a login\'s own rows stop after the group cap, so a very common handle cannot scan the table to the 30 s limit', async () => {
    const { run, calls } = runnerOf((tag) => (tag === 'own' ? [{ domain: 'example-site.test', password: PW }] : tag === 'handle' ? [{ e: 'alice_w@mail.test', domain: 'mail.test', rows: '1' }] : []))
    await associateLogin(item({ site: 'example-site.test' }), run)
    for (const tag of ['own', 'anchor', 'handle', 'tied']) {
      const c = calls.find(x => x.tag === tag)
      expect(c, tag).toBeDefined()
      expect(c!.sql, tag).toMatch(/max_rows_to_group_by = \d+/)
      expect(c!.sql, tag).toContain("group_by_overflow_mode = 'break'")
    }
    expect(calls.find(x => x.tag === 'own')!.sql).toContain(`max_rows_to_group_by = ${ASSOCIATE_LIMITS.maxGroups}`)
  })

  test('a login with no word to index is never run through the handle query: it would read the whole table', async () => {
    const { run, calls } = runnerOf(() => [])
    const r = await associateLogin(item({ login: '___' }), run)
    expect(calls.some(c => c.tag === 'handle' || c.tag === 'tied')).toBe(false)
    expect(r.errors).toEqual([])
  })

  test('a login that takes longer than its time budget stops being probed, and the answer says so', async () => {
    let clock = 0
    const { run, calls } = runnerOf((tag) => {
      clock += 25_000 // every query "takes" 25 s
      return tag === 'own' ? [{ domain: 'a.test', password: PW }, { domain: 'b.test', password: PW + '2' }, { domain: 'c.test', password: PW + '3' }] : []
    })
    const r = await associateLogin(item(), run, { now: () => clock, budgetMs: 60_000 })
    expect(calls.length).toBeLessThanOrEqual(4) // own, then queries until 60 s have passed
    expect(r.errors.some(e => e.includes('time budget'))).toBe(true)
    expect(r.errors.filter(e => e.includes('time budget'))).toHaveLength(1) // said once, not once per skipped query
  })

  test('at most 12 (site, password) pairs and 6 passwords are probed for one login', async () => {
    const own = Array.from({ length: 30 }, (_, i) => ({ domain: `s${i}.test`, password: `LongPassword${i}` }))
    const { run, calls } = runnerOf((tag) => (tag === 'own' ? own : []))
    await associateLogin(item(), run)
    expect(calls.filter(c => c.tag === 's1').length).toBeLessThanOrEqual(ASSOCIATE_LIMITS.maxPairs)
    expect(calls.filter(c => c.tag === 's2').length).toBeLessThanOrEqual(ASSOCIATE_LIMITS.maxPasswords)
  })
})

describe('parsePasswordLookup / buildPasswordLookupSql / lookupPassword', () => {
  test('the defaults: e-mail logins, 100 results, no site filter', () => {
    expect(parsePasswordLookup({ password: PW })).toEqual({ ok: true, lookup: { password: PW, type: 'email', limit: 100 } })
  })

  test('type, limit and site are validated', () => {
    expect(parsePasswordLookup({ password: PW, type: 'any', limit: 5, domain: 'WWW.Example-Site.test' })).toEqual({
      ok: true,
      lookup: { password: PW, type: 'any', limit: 5, domain: 'example-site.test' },
    })
    for (const bad of [{}, { password: '' }, { password: 5 }, { password: 'x'.repeat(PASSWORD_LOOKUP_LIMITS.maxPasswordLength + 1) },
      { password: PW, type: 'fax' }, { password: PW, limit: 0 }, { password: PW, limit: PASSWORD_LOOKUP_LIMITS.maxLimit + 1 }, { password: PW, limit: 1.5 },
      { password: PW, domain: 'http://x.test' }]) {
      expect(parsePasswordLookup(bad).ok).toBe(false)
    }
  })

  test('the SQL matches the password exactly, reads at most a capped number of rows, groups by login, and carries no value in its text', () => {
    const { sql, params, scanCap } = buildPasswordLookupSql({ password: PW, type: 'email', limit: 100, domain: 'example-site.test' })
    expect(sql).toContain('password = {p:String}')
    expect(sql).toContain('login_type = {t:String}')
    expect(sql).toContain('domain = {d:String}')
    expect(sql).toContain('LIMIT {scan:UInt32}') // the scan stops after that many matching rows, however common the password is
    expect(sql).toContain('GROUP BY login')
    expect(sql).toContain('LIMIT {lim:UInt32}')
    expect(sql).toContain('sum(rows) OVER () AS scanned')
    expect(sql).toContain('optimize_use_projections = 0')
    expect(sql).not.toContain(PW)
    expect(params).toEqual({ p: PW, t: 'email', d: 'example-site.test', scan: scanCap, lim: 101 })
  })

  test('type any adds no login_type filter and no site filter adds no domain filter', () => {
    const { sql, params } = buildPasswordLookupSql({ password: PW, type: 'any', limit: 10 })
    expect(sql).not.toContain('login_type = {t:String}')
    expect(sql).not.toContain('domain = {d:String}')
    expect(params).toMatchObject({ p: PW, lim: 11 })
    expect(Object.keys(params).sort()).toEqual(['lim', 'p', 'scan'])
  })

  test('the result is trimmed to the limit and says whether there were more; a scan that hit its cap says the answer is partial', async () => {
    const rows = Array.from({ length: 4 }, (_, i) => ({ login: `u${i}@m.test`, login_type: 'email', sites: String(4 - i), domains: ['a.test'], rows: '1', scanned: '4' }))
    const out = await lookupPassword({ password: PW, type: 'email', limit: 3 }, async () => rows)
    expect(out.results).toHaveLength(3)
    expect(out.hasMore).toBe(true)
    expect(out.partial).toBe(false)
    expect(out.results[0]).toEqual({ login: 'u0@m.test', loginType: 'email', sites: 4, domains: ['a.test'], rows: 1 })

    const { scanCap } = buildPasswordLookupSql({ password: PW, type: 'email', limit: 3 })
    const crowd = rows.map(r => ({ ...r, scanned: String(scanCap) }))
    const partial = await lookupPassword({ password: PW, type: 'email', limit: 3 }, async () => crowd)
    expect(partial.partial).toBe(true)
  })

  test('no rows is an empty answer, not a failure', async () => {
    const out = await lookupPassword({ password: PW, type: 'email', limit: 3 }, async () => [])
    expect(out).toEqual({ results: [], partial: false, hasMore: false })
  })
})

// ── the imported window (docs/superpowers/specs/2026-10-18-imported-window-ux-design.md) ─────────────────────────────────────────────

const AFTER = Date.UTC(2026, 9, 5, 14, 37, 0) / 1000 // 2026-10-05T14:37:00Z
const WINDOW = { lower: AFTER, upper: null }
const WINDOW_BOTH = { lower: AFTER, upper: AFTER + 3600 }

describe('password lookup: imported_after / imported_before', () => {
  test('the bounds are read like every other v1 route reads them (same parser, same messages); an empty value is no bound', () => {
    const r = parsePasswordLookup({ password: PW, imported_after: '2026-10-05T14:37:00Z', imported_before: '2026-10-06' })
    expect(r).toEqual({ ok: true, lookup: { password: PW, type: 'email', limit: 100, range: { lower: AFTER, upper: Date.UTC(2026, 9, 6) / 1000 + 86_399 } } })
    expect(parsePasswordLookup({ password: PW, imported_after: '', imported_before: null })).toEqual({ ok: true, lookup: { password: PW, type: 'email', limit: 100 } })
    for (const [field, value] of [['imported_after', 'yesterday'], ['imported_before', '2026-02-30'], ['imported_after', 5]] as const) {
      const bad = parsePasswordLookup({ password: PW, [field]: value })
      expect(bad.ok).toBe(false)
      expect(bad.ok === false && bad.error).toContain(`${field} must be`)
    }
  })

  test('the window is a plain predicate on imported_at in the same WHERE as the password, with its own parameters; the text still carries no value', () => {
    const { sql, params } = buildPasswordLookupSql({ password: PW, type: 'email', limit: 10, domain: 'example-site.test', range: WINDOW_BOTH })
    expect(sql).toContain('password = {p:String} AND login_type = {t:String} AND domain = {d:String} AND imported_at > toDateTime({impAfter:Int64}) AND imported_at <= toDateTime({impBefore:Int64})')
    expect(params).toMatchObject({ p: PW, t: 'email', d: 'example-site.test', impAfter: AFTER, impBefore: AFTER + 3600 })
    expect(sql).not.toContain(String(AFTER))
    const lowerOnly = buildPasswordLookupSql({ password: PW, type: 'any', limit: 10, range: WINDOW })
    expect(lowerOnly.sql).toContain('imported_at > toDateTime({impAfter:Int64})')
    expect(lowerOnly.sql).not.toContain('impBefore')
  })

  test('without a window the SQL is exactly what it was', () => {
    const { sql, params } = buildPasswordLookupSql({ password: PW, type: 'email', limit: 100 })
    expect(sql).not.toContain('imported_at')
    expect(Object.keys(params).sort()).toEqual(['lim', 'p', 'scan', 't'])
  })
})

describe('associateLogin with a window: it limits where a candidate can come from, nothing else', () => {
  const win = (rows: Row[]) => rows
  const OWN = [{ domain: 'example-site.test', password: PW }]

  test('without a window no query mentions the window, and a candidate needs no flag', async () => {
    const { run, calls } = runnerOf((tag) => (tag === 'own' ? OWN : tag === 's1' ? [{ e: 'alice@mail.test', login_type: 'email' }] : []))
    const r = await associateLogin(item({ site: 'example-site.test' }), run)
    expect(r.candidates.map(c => c.login)).toEqual(['alice@mail.test'])
    for (const c of calls) {
      expect(c.sql).not.toContain('in_win')
      expect(Object.keys(c.params)).not.toContain('impAfter')
    }
  })

  test('the login\'s own rows and its anchor are read from the whole table: nothing is filtered by the window, they are what identifies the account', async () => {
    const { run, calls } = runnerOf((tag) => (tag === 'own' ? OWN : tag === 'anchor' ? [{ password: PW }] : []))
    await associateLogin(item({ site: 'example-site.test' }), run, { range: WINDOW })
    const where = (sql: string) => sql.slice(sql.indexOf('WHERE'), sql.indexOf('GROUP BY'))
    const own = calls.find(x => x.tag === 'own')!
    expect(where(own.sql)).not.toContain('imported_at') // no predicate: every row of the login is read ...
    expect(own.sql).toContain('AS in_win') // ... and each group only says whether it has a row in the window
    const anchor = calls.find(x => x.tag === 'anchor')!
    expect(anchor.sql).not.toContain('imported_at')
    expect(Object.keys(anchor.params)).not.toContain('impAfter')
  })

  test('every candidate-producing query returns whether the group has a row in the window, with the bounds as parameters', async () => {
    const { run, calls } = runnerOf((tag, _sql, p) => {
      if (tag === 'own') return [{ domain: 'example-site.test', password: PW }]
      if (tag === 's1') return [{ e: 'alice@mail.test', login_type: 'email', in_win: 1 }]
      if (tag === 'handle') return [{ e: 'alice@mail.test', domain: 'example-site.test', rows: '2', in_win: 1 }]
      void p
      return []
    })
    await associateLogin(item({ login: 'alice', site: 'example-site.test' }), run, { range: WINDOW_BOTH })
    const tags = new Set(calls.map(c => c.tag))
    for (const tag of ['s1', 's2', 'handle', 'tied']) expect(tags.has(tag), tag).toBe(true)
    for (const c of calls.filter(x => ['s1', 's2', 'handle', 'tied'].includes(x.tag))) {
      expect(c.sql, c.tag).toContain('max(imported_at > toDateTime({impAfter:Int64}) AND imported_at <= toDateTime({impBefore:Int64})) AS in_win')
      expect(c.params, c.tag).toMatchObject({ impAfter: AFTER, impBefore: AFTER + 3600 })
    }
  })

  test('a candidate whose rows are all outside the window is not returned; one with a row inside is', async () => {
    const { run } = runnerOf((tag) => {
      if (tag === 'own') return OWN
      if (tag === 's1') return win([{ e: 'old@mail.test', login_type: 'email', in_win: 0 }, { e: 'new@mail.test', login_type: 'email', in_win: 1 }])
      return []
    })
    const r = await associateLogin(item({ site: 'example-site.test' }), run, { range: WINDOW })
    expect(r.candidates.map(c => c.login)).toEqual(['new@mail.test'])
    expect(r.candidatesTotal).toBe(1)
  })

  test('how many logins share a password is counted over the WHOLE table, so a narrow window cannot make a common password look rare', async () => {
    // 300 logins use the password (the popularity cap); only two of them have a row in the window.
    const crowd = Array.from({ length: ASSOCIATE_LIMITS.popularityCap }, (_, i) => ({ e: `u${i}@m.test`, login_type: 'email', sites: '1', in_win: i < 2 ? 1 : 0 }))
    const { run } = runnerOf((tag) => (tag === 'own' ? OWN : tag === 's2' ? crowd : []))
    const r = await associateLogin(item({ site: 'example-site.test' }), run, { range: WINDOW })
    expect(r.candidates).toEqual([])
  })

  test('the evidence still says how many logins share the password, windowed or not', async () => {
    const others = [
      { e: 'new@mail.test', login_type: 'email', in_win: 1 },
      ...Array.from({ length: 4 }, (_, i) => ({ e: `old${i}@mail.test`, login_type: 'email', in_win: 0 })),
    ]
    const { run } = runnerOf((tag) => (tag === 'own' ? OWN : tag === 's1' ? others : []))
    const r = await associateLogin(item({ site: 'example-site.test' }), run, { range: WINDOW })
    expect(r.candidates).toHaveLength(1)
    expect(r.candidates[0].evidence).toContain('(5 logins share it)')
  })

  test('an address implied only by a mail provider sign-in qualifies through the login\'s own row at the provider: in the window or not', async () => {
    const row = (in_win: number) => [{ domain: 'accounts.google.com', password: PW, in_win }]
    const unwindowed = runnerOf((tag) => (tag === 'own' ? [{ domain: 'accounts.google.com', password: PW }] : []))
    const without = await associateLogin(item({ login: 'alice' }), unwindowed.run)
    expect(without.candidates.map(c => c.login)).toEqual(['alice@gmail.com'])

    const old = runnerOf((tag) => (tag === 'own' ? row(0) : []))
    expect((await associateLogin(item({ login: 'alice' }), old.run, { range: WINDOW })).candidates).toEqual([]) // the sign-in row is older than the window

    const fresh = runnerOf((tag) => (tag === 'own' ? row(1) : []))
    const withWin = await associateLogin(item({ login: 'alice' }), fresh.run, { range: WINDOW })
    expect(withWin.candidates).toEqual(without.candidates) // the sign-in row is in it: the same answer as without a window
  })

  test('how many addresses share the handle is also counted over the whole table, so confidence does not rise because the window is narrow', async () => {
    const own = [{ domain: 'accounts.google.com', password: PW }]
    const five = (inWin: (i: number) => number): Row[] =>
      Array.from({ length: 5 }, (_, i) => ({ e: `alice@m${i}.test`, domain: 'site.test', rows: '1', in_win: inWin(i) }))
    // one address of five has a row in the window: with the unwindowed count (5 > 3) it stays low; counted inside the window it would be "one of at most 3", medium
    const { run } = runnerOf((tag) => (tag === 'own' ? own : tag === 'handle' ? five(i => (i === 0 ? 1 : 0)) : []))
    const r = await associateLogin(item({ login: 'alice' }), run, { range: WINDOW })
    expect(r.candidates.map(c => [c.login, c.confidence])).toEqual([['alice@m0.test', 'low']])
  })
})

describe('associateLogin: the tied-address rows', () => {
  const own = [{ domain: 'accounts.google.com', password: PW }]

  test('without a window an address that only the tied query returned (the handle list was cut short) is still a candidate, as it always was', async () => {
    const { run } = runnerOf((tag) => {
      if (tag === 'own') return own
      if (tag === 'handle') return [{ e: 'alice@m0.test', domain: 'site.test', rows: '1' }]
      if (tag === 'tied') return [{ e: 'alice@m9.test', domain: 'site.test' }]
      return []
    })
    const r = await associateLogin(item({ login: 'alice' }), run)
    expect(r.candidates.map(c => c.login)).toContain('alice@m9.test')
  })

  test('with a window an address qualifies through its own in-window tied row, even when the handle list did not list it', async () => {
    const { run } = runnerOf((tag) => {
      if (tag === 'own') return own
      if (tag === 'handle') return [{ e: 'alice@m0.test', domain: 'site.test', rows: '1', in_win: 0 }]
      if (tag === 'tied') return [{ e: 'alice@m9.test', domain: 'site.test', in_win: 1 }, { e: 'alice@m8.test', domain: 'site.test', in_win: 0 }]
      return []
    })
    const r = await associateLogin(item({ login: 'alice' }), run, { range: WINDOW })
    expect(r.candidates.map(c => c.login)).toEqual(['alice@m9.test'])
  })
})

describe('associateLogin: the independent S1 and S2 probes run together', () => {
  const own = Array.from({ length: 8 }, (_, i) => ({ domain: `s${i}.test`, password: `LongPassword${i}` }))

  // Candidates depend only on the probe's own parameters, never on the order the answers arrive in.
  function runnerWith(delayOf: (n: number) => number) {
    let inFlight = 0
    let peak = 0
    let started = 0
    const run: QueryRunner = async (sql, p) => {
      const tag = /^\s*\/\* assoc:(\w+) \*\//.exec(sql)?.[1] ?? 'untagged'
      if (tag === 'own') return own
      if (tag !== 's1' && tag !== 's2') return []
      const n = started++
      inFlight++
      peak = Math.max(peak, inFlight)
      await new Promise(resolve => setTimeout(resolve, delayOf(n)))
      inFlight--
      if (tag === 's1') return [{ e: `u-${String(p.d)}@mail.test`, login_type: 'email' }]
      return [{ e: `v-${String(p.p)}@mail.test`, login_type: 'email', sites: '2' }]
    }
    return { run, peak: () => peak }
  }

  test('several probes are in flight at once, never more than four', async () => {
    const r = runnerWith(() => 5)
    await associateLogin(item(), r.run)
    expect(r.peak()).toBeGreaterThan(1)
    expect(r.peak()).toBeLessThanOrEqual(4)
  })

  test('the answer is the same whatever order the probes finish in', async () => {
    const inOrder = await associateLogin(item(), runnerWith(() => 0).run)
    const reversed = await associateLogin(item(), runnerWith(n => 40 - n * 3).run)
    expect(inOrder.candidates.length).toBeGreaterThan(0)
    expect(reversed).toEqual(inOrder)
  })

  test('the errors of the probes are listed in the order of the probes, not the order they failed in', async () => {
    const run: QueryRunner = async (sql) => {
      const tag = /^\s*\/\* assoc:(\w+) \*\//.exec(sql)?.[1]
      if (tag === 'own') return own
      if (tag === 's1') { await new Promise(resolve => setTimeout(resolve, 30)); throw new Error('Timeout exceeded') }
      if (tag === 's2') throw new Error('Memory limit (for query) exceeded')
      return []
    }
    const r = await associateLogin(item(), run)
    expect(r.errors.filter(e => e.startsWith('site:')).length).toBeGreaterThan(0)
    expect(r.errors.findIndex(e => e.startsWith('site:'))).toBeLessThan(r.errors.findIndex(e => e.startsWith('reuse:')))
  })
})

describe('loginForms and loginMatch: a phone number is stored as +digits, digits and 00digits', () => {
  test.each([
    ['+15550100777', ['+15550100777', '15550100777', '0015550100777']],
    ['15550100777', ['15550100777', '+15550100777', '0015550100777']],
    ['0015550100777', ['0015550100777', '15550100777', '+15550100777']],
    ['alice_w', ['alice_w']],
    ['alice@mail.test', ['alice@mail.test']],
    ['123456', ['123456']], // too short to be a number
    ['x15550100777', ['x15550100777']],
  ])('%s is looked up as %j', (login, forms) => {
    expect(loginForms(login)).toEqual(forms)
  })

  test('any other login is matched by exactly the predicate it always was, byte for byte', () => {
    const tc = tokenClause('alice_w')
    expect(loginMatch('alice_w')).toEqual({ sql: `${tc.sql} AND lower(email) = lower({n:String})`, params: { n: 'alice_w', ...tc.params } })
  })

  test('a phone number is matched in every form, and the words of each form prune the text index', () => {
    const m = loginMatch('+15550100777')
    expect(m.sql).toBe('((hasToken(email, {t0:String})) OR (hasToken(email, {u0:String}))) AND lower(email) IN (lower({n:String}), lower({n1:String}), lower({n2:String}))')
    expect(m.params).toEqual({ n: '+15550100777', n1: '15550100777', n2: '0015550100777', t0: '15550100777', u0: '0015550100777' })
  })
})

describe('associateLogin for a phone number: the number in every form, and no form of it offered as another login', () => {
  const PHONE = '+15550100777'
  test('the login\'s own rows, its anchor and both probes carry every form; the login itself is excluded in every form', async () => {
    const { run, calls } = runnerOf((tag) => (tag === 'own' ? [{ domain: 'example-site.test', password: PW }] : []))
    await associateLogin(item({ login: PHONE, site: 'example-site.test' }), run)
    for (const tag of ['own', 'anchor']) {
      const c = calls.find(x => x.tag === tag)!
      expect(c.sql, tag).toContain('lower(email) IN (lower({n:String}), lower({n1:String}), lower({n2:String}))')
      expect(c.params, tag).toMatchObject({ n: PHONE, n1: '15550100777', n2: '0015550100777' })
    }
    for (const tag of ['s1', 's2']) {
      const c = calls.find(x => x.tag === tag)!
      expect(c.sql, tag).toContain('lower(email) NOT IN (lower({n:String}), lower({n1:String}), lower({n2:String}))')
      expect(c.params, tag).toMatchObject({ n: PHONE, n1: '15550100777', n2: '0015550100777' })
    }
  })

  test('a login that is not a number runs the queries it always ran', async () => {
    const { run, calls } = runnerOf((tag) => (tag === 'own' ? [{ domain: 'example-site.test', password: PW }] : []))
    await associateLogin(item({ site: 'example-site.test' }), run)
    for (const c of calls) {
      expect(c.sql).not.toContain(' IN (lower(')
      expect(c.sql).not.toContain('NOT IN')
      expect(c.params).not.toHaveProperty('n1')
    }
  })
})

describe('associateLogin: the order is the evidence, and one person is one entry', () => {
  const email = (e: string, sites: number) => ({ e, login_type: 'email', sites: String(sites) })
  const anchoredRun = (rows: Array<Record<string, unknown>>, extra: (tag: string) => Row[] = () => []) => runnerOf((tag) => {
    if (tag === 'own') return [{ domain: 'example-site.test', password: PW }]
    if (tag === 's2') return rows
    return extra(tag)
  })

  test('the login that uses the password on the most sites comes first, though many logins share it, and the alphabet decides nothing', async () => {
    const { run } = anchoredRun([email('a-first@mail.test', 1), email('b-second@mail.test', 5), email('c-third@mail.test', 1), email('d-main@mail.test', 105), email('e-fifth@mail.test', 1)])
    const r = await associateLogin(item({ site: 'example-site.test' }), run)
    expect(r.candidates.map(c => [c.login, c.confidence])).toEqual([
      ['d-main@mail.test', 'high'], ['b-second@mail.test', 'medium'], ['a-first@mail.test', 'low'], ['c-third@mail.test', 'low'], ['e-fifth@mail.test', 'low'],
    ])
    expect(r.candidates[0].evidence).toContain('on 105 site(s) (5 logins share it)')
    expect(r.candidates[0].overlap).toEqual({ sites: 105, passwords: 1, sharers: 5, people: 5, variants: 0 })
  })

  test('the same name at another provider, with a separator or one letter off is listed once, with the others beside it', async () => {
    const { run } = anchoredRun([
      email('carla.ruiz@gmail.test', 105), email('carla.ruiz@cei.test', 1), email('carlaruiz@mail.test', 1), email('carlaruis@gmail.test', 1), email('someone.else@mail.test', 2),
    ])
    const r = await associateLogin(item({ site: 'example-site.test' }), run)
    expect(r.candidatesTotal).toBe(2)
    expect(r.candidates.map(c => c.login)).toEqual(['carla.ruiz@gmail.test', 'someone.else@mail.test'])
    expect(r.candidates[0].aliases).toEqual(['carla.ruiz@cei.test', 'carlaruis@gmail.test', 'carlaruiz@mail.test'])
    expect(r.candidates[1].aliases).toBeUndefined()
  })

  test('every candidate says why it has its level, in the numbers', async () => {
    const { run } = anchoredRun([email('d-main@mail.test', 105), email('a-first@mail.test', 1), email('b@mail.test', 1)])
    const r = await associateLogin(item({ site: 'example-site.test' }), run)
    expect(r.candidates[0].reason).toBe('105 sites among 3 people who use the password: at least 2 sites for each person.')
    expect(r.candidates[1].reason).toContain('1 site among 3 people')
  })

  test('the logins that share a password are counted as logins and as different people: the same name written four ways is one person, not four', async () => {
    const { run } = anchoredRun([
      email('carla.ruiz@gmail.test', 105), email('carla.ruiz@cei.test', 1), email('carlaruiz@mail.test', 1), email('carlaruis@gmail.test', 1), email('someone.else@mail.test', 2),
    ])
    const r = await associateLogin(item({ site: 'example-site.test' }), run)
    expect(r.candidates[0].overlap).toMatchObject({ sites: 105, sharers: 5, people: 2 })
    expect(r.candidates[0].evidence).toContain('(5 logins share it)')
  })

  test('a handle, however well it matches the login, adds nothing: a handle-only candidate is low and comes after every password link', async () => {
    const { run } = anchoredRun(
      [email('zzz-other@mail.test', 1), email('f1@mail.test', 1), email('f2@mail.test', 1), email('f3@mail.test', 1)],
      (tag) => (tag === 'handle' ? [{ e: 'alice_w@mail.test', domain: 'mail.test', rows: '3' }] : []),
    )
    const r = await associateLogin(item({ site: 'example-site.test' }), run)
    expect(r.candidates.map(c => c.login)).toEqual(['f1@mail.test', 'f2@mail.test', 'f3@mail.test', 'zzz-other@mail.test', 'alice_w@mail.test'])
    expect(r.candidates.every(c => c.confidence === 'low')).toBe(true)
    expect(JSON.stringify(r)).not.toMatch(/corroborat|handle matches|shares "/)
  })
})

describe('associateLogin: what was held back or left out is said', () => {
  const email = (e: string, sites: number) => ({ e, login_type: 'email', sites: String(sites) })

  test('a login on more than five sites with no site or password given holds its links at low and counts them', async () => {
    const domains = ['a.test', 'b.test', 'c.test', 'd.test', 'e.test', 'f.test']
    const { run } = runnerOf((tag) => {
      if (tag === 'own') return domains.map(domain => ({ domain, password: PW }))
      if (tag === 's2') return [email('main@mail.test', 12), email('other@mail.test', 1), email('third@mail.test', 1)]
      return []
    })
    const r = await associateLogin(item(), run)
    expect(r.anchored).toBe(false)
    expect(r.heldLow).toBe(1)
    expect(r.candidates[0]).toMatchObject({ login: 'main@mail.test', confidence: 'low' })
    expect(r.candidates[0].reason).toMatch(/^Held at low \(would be high\)/)
  })

  test('a login pinned to a site holds nothing back', async () => {
    const { run } = runnerOf((tag) => (tag === 'own' ? [{ domain: 'a.test', password: PW }] : tag === 's2' ? [email('main@mail.test', 12)] : []))
    const r = await associateLogin(item({ site: 'a.test' }), run)
    expect(r.heldLow).toBe(0)
    expect(r.candidates[0].confidence).not.toBe('low')
  })

  test("a password that 300 or more logins use is left out, and the answer says how many of the login's passwords were", async () => {
    const crowd = Array.from({ length: ASSOCIATE_LIMITS.popularityCap }, (_, i) => email(`user${i}@mail.test`, 1))
    const { run } = runnerOf((tag) => (tag === 'own' ? [{ domain: 'example-site.test', password: PW }] : tag === 's2' ? crowd : []))
    const r = await associateLogin(item({ site: 'example-site.test' }), run)
    expect(r.candidates).toEqual([])
    expect(r.commonPasswords).toBe(1)
  })

  test('a password that fewer logins use is not counted as left out', async () => {
    const { run } = runnerOf((tag) => (tag === 'own' ? [{ domain: 'example-site.test', password: PW }] : tag === 's2' ? [email('main@mail.test', 3)] : []))
    expect((await associateLogin(item({ site: 'example-site.test' }), run)).commonPasswords).toBe(0)
  })
})

describe('passwordCore: the word a password is built on', () => {
  test('one run of six or more ASCII letters with digits or symbols around it has a core, in lower case', () => {
    expect(passwordCore('Sommerwind2023!')).toBe('sommerwind')
    expect(passwordCore('2019Kestrel')).toBe('kestrel')
    expect(passwordCore('kestrel')).toBe('kestrel')
  })

  test('a password with two words, a short word or letters outside ASCII has none: there is no one word to follow', () => {
    expect(passwordCore('Tr0ub4dor&3')).toBeNull()
    expect(passwordCore('Kest12345')).toBeNull()
    expect(passwordCore('Café12345')).toBeNull()
    expect(passwordCore('Sup3rSecretPw')).toBeNull()
    expect(passwordCore('1234567890')).toBeNull()
  })
})

describe('associateLogin: a changed form of a password of the login', () => {
  const BASE = 'Sommerwind2023!' // the word `sommerwind` with a number and a symbol: it has a core
  const email = (e: string, sites: number) => ({ e, login_type: 'email', sites: String(sites) })
  const own = [{ domain: 'example-site.test', password: BASE }]

  test('only when asked for: without `variants` no changed form is probed, whatever the passwords are', async () => {
    const { run, calls } = runnerOf((tag) => (tag === 'own' ? own : []))
    await associateLogin(item({ site: 'example-site.test' }), run)
    expect(calls.some(c => c.tag === 'family')).toBe(false)
  })

  test('after the exact probes, the passwords that have a core and are not common are probed for their changed forms, at most two, the rarest first', async () => {
    const pws = ['Sommerwind2023!', 'Kestrelfinch77', 'Birkenholz#1', 'Wacholder_9']
    const { run, calls } = runnerOf((tag, _sql, p) => {
      if (tag === 'own') return pws.map(password => ({ domain: 'example-site.test', password }))
      if (tag === 's2') return Array.from({ length: p.p === 'Birkenholz#1' ? 2 : p.p === 'Wacholder_9' ? 1 : 9 }, (_, i) => email(`x${i}@mail.test`, 1))
      return []
    })
    await associateLogin(item({ site: 'example-site.test', variants: true }), run)
    const fam = calls.filter(c => c.tag === 'family')
    expect(fam.map(c => c.params.c).sort()).toEqual(['birkenholz', 'wacholder'])
    expect(calls.findIndex(c => c.tag === 'family')).toBeGreaterThan(calls.map(c => c.tag).lastIndexOf('s2')) // after the exact answers, which say which are common
  })

  test('the word and the password are parameters, never part of the query text, and the query runs under the popularity cap', async () => {
    const { run, calls } = runnerOf((tag) => (tag === 'own' ? own : []))
    await associateLogin(item({ site: 'example-site.test', variants: true }), run)
    const fam = calls.find(c => c.tag === 'family')!
    expect(fam.params).toMatchObject({ c: 'sommerwind', p: BASE })
    expect(fam.sql).not.toContain('sommerwind')
    expect(fam.sql).not.toContain(BASE)
    expect(fam.sql).toContain('hasToken(password, {c:String})')
    expect(fam.sql).toContain('password != {p:String}')
    expect(fam.sql).toContain('lower(email) != lower({n:String})')
    expect(fam.sql).toContain(`max_rows_to_group_by = ${ASSOCIATE_LIMITS.popularityCap}`)
  })

  test('a password without a core, or one that 300 or more logins use, is not probed for changed forms', async () => {
    const crowd = Array.from({ length: ASSOCIATE_LIMITS.popularityCap }, (_, i) => email(`user${i}@mail.test`, 1))
    const common = runnerOf((tag) => (tag === 'own' ? own : tag === 's2' ? crowd : []))
    await associateLogin(item({ site: 'example-site.test', variants: true }), common.run)
    expect(common.calls.some(c => c.tag === 'family')).toBe(false)
    const none = runnerOf((tag) => (tag === 'own' ? [{ domain: 'example-site.test', password: PW }] : []))
    await associateLogin(item({ site: 'example-site.test', variants: true }), none.run)
    expect(none.calls.some(c => c.tag === 'family')).toBe(false)
  })

  test('a login that only uses a changed form of the password, in a family of two people or fewer, is a low candidate that says so and does not name the password', async () => {
    const { run } = runnerOf((tag) => {
      if (tag === 'own') return own
      if (tag === 'family') return [email('mara.voss@mail.test', 2)]
      return []
    })
    const r = await associateLogin(item({ site: 'example-site.test', variants: true }), run)
    expect(r.candidates).toHaveLength(1)
    const c = r.candidates[0]
    expect(c).toMatchObject({ login: 'mara.voss@mail.test', confidence: 'low', overlap: { sites: 0, passwords: 0, variants: 1 } })
    expect(c.evidence).toContain('changed form of a password of the login')
    expect(c.reason).toMatch(/changed form of 1 of the login's passwords/)
    expect(c.reason).toMatch(/stays low/)
    expect(JSON.stringify(r)).not.toContain(BASE)
    expect(JSON.stringify(r)).not.toContain('sommerwind')
  })

  test('a family of three people or more tells nothing: the word is shared by people who have nothing to do with each other', async () => {
    const { run } = runnerOf((tag) => (tag === 'own' ? own : tag === 'family' ? [email('one.person@mail.test', 1), email('two.other@mail.test', 1), email('three.third@mail.test', 1)] : []))
    const r = await associateLogin(item({ site: 'example-site.test', variants: true }), run)
    expect(r.candidates).toEqual([])
  })

  test('a changed form never raises a link: the level is the exact password\'s, and the evidence adds the changed form', async () => {
    const both = runnerOf((tag) => {
      if (tag === 'own') return own
      if (tag === 's2') return [email('mara.voss@mail.test', 1), email('zed@mail.test', 1), email('yan@mail.test', 1)]
      if (tag === 'family') return [email('mara.voss@mail.test', 2)]
      return []
    })
    const withVariant = (await associateLogin(item({ site: 'example-site.test', variants: true }), both.run)).candidates.find(c => c.login === 'mara.voss@mail.test')!
    const plain = runnerOf((tag) => (tag === 'own' ? own : tag === 's2' ? [email('mara.voss@mail.test', 1), email('zed@mail.test', 1), email('yan@mail.test', 1)] : []))
    const without = (await associateLogin(item({ site: 'example-site.test', variants: true }), plain.run)).candidates.find(c => c.login === 'mara.voss@mail.test')!
    expect(withVariant.confidence).toBe(without.confidence)
    expect(withVariant.overlap).toMatchObject({ sites: without.overlap.sites, passwords: without.overlap.passwords, people: without.overlap.people, variants: 1 })
    expect(withVariant.evidence).toContain('changed form of a password of the login')
  })

  test('a login of another kind than the one wanted is not a candidate through a changed form either', async () => {
    const { run } = runnerOf((tag) => (tag === 'own' ? own : tag === 'family' ? [{ e: 'maravoss', login_type: 'username', sites: '1' }] : []))
    expect((await associateLogin(item({ site: 'example-site.test', variants: true }), run)).candidates).toEqual([])
  })

  test('a failed family probe is reported by its kind and the rest of the answer stands', async () => {
    const { run } = runnerOf((tag) => {
      if (tag === 'own') return own
      if (tag === 's2') return [email('mara.voss@mail.test', 4)]
      if (tag === 'family') return new Error('Timeout exceeded: password = Sommerwind2023!')
      return []
    })
    const r = await associateLogin(item({ site: 'example-site.test', variants: true }), run)
    expect(r.errors).toEqual(['variant: timed out'])
    expect(r.candidates[0].login).toBe('mara.voss@mail.test')
    expect(JSON.stringify(r)).not.toContain(BASE)
  })

  test('with an imported window a changed-form candidate qualifies only through a row added in the window', async () => {
    const { run } = runnerOf((tag) => (tag === 'own' ? [{ domain: 'example-site.test', password: BASE, in_win: 1 }] : tag === 'family' ? [{ ...email('old.one@mail.test', 1), in_win: 0 }, { ...email('new.one@mail.test', 1), in_win: 1 }] : []))
    const r = await associateLogin(item({ site: 'example-site.test', variants: true }), run, { range: WINDOW })
    expect(r.candidates.map(c => c.login)).toEqual(['new.one@mail.test'])
  })
})

describe('isRareHandle: a long name that almost no address carries', () => {
  test('12 characters or more, carried by one or two addresses', () => {
    expect(isRareHandle('mara_voss_1987', 1)).toBe(true)
    expect(isRareHandle('mara_voss_1987', 2)).toBe(true)
    expect(isRareHandle('maravoss1987', 2)).toBe(true) // exactly 12
  })

  test('a shorter name, a name three addresses or more carry, and a name no address carries are not rare', () => {
    expect(isRareHandle('maravoss198', 1)).toBe(false) // 11
    expect(isRareHandle('mara_voss_1987', 3)).toBe(false)
    expect(isRareHandle('mara_voss_1987', 0)).toBe(false)
  })
})

describe('confidenceOf: a rare handle with a password in common', () => {
  const rare = { addresses: 1, length: 14 }
  const crowd = (over: Partial<CandidateState>) => ({ ...newCandidateState(), observed: true, pwGlobal: 40, pwGlobalSites: 1, pwPeople: 30, passwords: new Set(['p1']), ...over })
  const open = { distinctive: true, anchored: true }

  test('a weak password link on the address that carries the name goes from low to medium: two signs that agree', () => {
    expect(confidenceOf(crowd({}), open)).toBe('low')
    expect(confidenceOf(crowd({}), { ...open, rareHandle: rare })).toBe('medium')
  })

  test('it needs the address that carries the name, a password in common and a known number of people', () => {
    expect(confidenceOf(crowd({ observed: false }), { ...open, rareHandle: rare })).toBe('low')
    expect(confidenceOf({ ...newCandidateState(), observed: true }, { ...open, rareHandle: rare })).toBe('low') // the name alone is a lead
    expect(confidenceOf(crowd({ pwPeople: null }), { ...open, rareHandle: rare })).toBe('low')
  })

  test('it never makes a link high, and never lowers one', () => {
    const medium = crowd({ pwGlobalSites: 3, pwPeople: 3 })
    expect(confidenceOf(medium, open)).toBe('medium')
    expect(confidenceOf(medium, { ...open, rareHandle: rare })).toBe('medium')
    const high = crowd({ pwGlobalSites: 12, pwPeople: 3 })
    expect(confidenceOf(high, { ...open, rareHandle: rare })).toBe('high')
  })

  test('a rare name is one person, so the many-sites rule does not hold its links at low', () => {
    const strong = crowd({ pwGlobalSites: 12, pwPeople: 3 })
    expect(confidenceOf(strong, { distinctive: false, anchored: false })).toBe('low')
    expect(confidenceOf(strong, { distinctive: false, anchored: false, rareHandle: rare })).toBe('high')
  })
})

describe('associateLogin: a rare name', () => {
  const email = (e: string, sites: number) => ({ e, login_type: 'email', sites: String(sites) })
  const domains = ['a.test', 'b.test', 'c.test', 'd.test', 'e.test', 'f.test'] // six sites: the many-sites rule applies unless the name is rare
  const LONG = 'mara_voss_1987' // 14 characters
  const lookup = (login: string, addresses: string[]) => runnerOf((tag) => {
    if (tag === 'own') return domains.map(domain => ({ domain, password: PW }))
    if (tag === 's2') return [email(`${login}@mail.test`, 12), email('other.one@mail.test', 1), email('other.two@mail.test', 1)]
    if (tag === 'handle') return addresses.map(e => ({ e, domain: 'mail.test', rows: '1' }))
    return []
  })

  test('a name of 12 characters or more that one address carries: the links of a login on many sites are not held back', async () => {
    const { run } = lookup(LONG, [`${LONG}@mail.test`])
    const r = await associateLogin(item({ login: LONG }), run)
    expect(r.rareHandle).toBe(true)
    expect(r.heldLow).toBe(0)
    expect(r.candidates[0]).toMatchObject({ login: `${LONG}@mail.test`, confidence: 'high' })
  })

  test('the same login with a name three addresses carry, or a shorter name, is held back as before', async () => {
    const three = await associateLogin(item({ login: LONG }), lookup(LONG, [`${LONG}@mail.test`, `${LONG}@gmail.test`, `${LONG}@post.test`]).run)
    expect(three.rareHandle).toBe(false)
    expect(three.heldLow).toBeGreaterThan(0)
    const short = await associateLogin(item({ login: 'mara_voss' }), lookup('mara_voss', ['mara_voss@mail.test']).run)
    expect(short.rareHandle).toBe(false)
    expect(short.candidates[0].confidence).toBe('low')
  })

  test('the lift is said in the reason: the name and the password, two signs', async () => {
    const { run } = runnerOf((tag) => {
      if (tag === 'own') return [{ domain: 'example-site.test', password: PW }]
      if (tag === 's2') return Array.from({ length: 30 }, (_, i) => email(i === 0 ? `${LONG}@mail.test` : `x${i}@mail.test`, 1))
      if (tag === 'handle') return [{ e: `${LONG}@mail.test`, domain: 'mail.test', rows: '1' }]
      return []
    })
    const r = await associateLogin(item({ login: LONG, site: 'example-site.test' }), run)
    const c = r.candidates.find(x => x.login === `${LONG}@mail.test`)!
    expect(c.confidence).toBe('medium')
    expect(c.reason).toBe('A name only 1 address carries (14 characters) and a password of the login in common: two signs that agree.')
  })

  test('a rare name alone is still a lead: low, and it says it is the name only', async () => {
    const { run } = runnerOf((tag) => (tag === 'own' ? [{ domain: 'example-site.test', password: PW }] : tag === 'handle' ? [{ e: `${LONG}@mail.test`, domain: 'mail.test', rows: '1' }] : []))
    const r = await associateLogin(item({ login: LONG, site: 'example-site.test' }), run)
    expect(r.candidates[0]).toMatchObject({ login: `${LONG}@mail.test`, confidence: 'low' })
    expect(r.candidates[0].reason).toMatch(/rare name.*nothing else in common/)
  })
})
