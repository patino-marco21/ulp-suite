import { describe, test, expect, beforeEach } from 'vitest'
import { dbGet, dbRun } from '@/lib/sqlite'
import type { SiteCount } from '@/lib/site-counts-input'
import { answerCategoryBulk, answerDirectoryRemove, listSites, recordSites, removeSite } from '@/lib/site-directory'
import { directoryQueryFromParams } from '@/lib/site-directory-input'
import { answerCategoryChange, getSiteCategory, previewSiteCategorySeed, seedSiteCategories, setSiteCategory } from '@/lib/site-categories'
import { CATEGORY_FILTER_ALL, SITE_CATEGORIES } from '@/lib/site-categories-input'

// These run on the real SQLite file of the test worker (see __tests__/setup/), so the SQL itself is what is proven.
const counted = (host: string, count: number | null): SiteCount => ({
  host, found: (count ?? 0) > 0, count, host_count: count, subdomain_count: count === null ? null : 0, subdomains: count === null ? null : 0, top_subdomains: [],
})
const add = (sites: Record<string, number | null>) =>
  recordSites({ results: Object.fromEntries(Object.entries(sites).map(([host, n]) => [host, counted(host, n)])), windowed: false, fingerprint: 'fp-1' })
const query = (qs = '') => directoryQueryFromParams(new URLSearchParams(qs))
const hosts = (qs = '') => listSites(query(qs)).sites.map(s => s.host)
const rowOf = (host: string) => dbGet('SELECT * FROM site_categories WHERE host = ?', [host]) as Record<string, any> | undefined

beforeEach(() => {
  dbRun('DELETE FROM site_directory')
  dbRun('DELETE FROM site_marks')
  dbRun('DELETE FROM site_categories')
  dbRun(`DELETE FROM app_settings WHERE key_name = 'site_directory_seeded'`)
})

describe('setSiteCategory', () => {
  test('sets a category, changes it, and clears it with null', () => {
    expect(setSiteCategory('a.example', 'wallets', 'me@example.test')).toBe('wallets')
    expect(rowOf('a.example')).toMatchObject({ category: 'wallets', source: 'manual', updated_by: 'me@example.test' })
    expect(setSiteCategory('a.example', 'notes', 'you@example.test')).toBe('notes')
    expect(getSiteCategory('a.example')).toBe('notes')
    expect(setSiteCategory('a.example', null, 'me@example.test')).toBeNull()
    expect(rowOf('a.example')).toBeUndefined()
  })

  test('a change that leaves the category as it was keeps the name and the time of whoever really set it', () => {
    setSiteCategory('a.example', 'wallets', 'first@example.test')
    dbRun(`UPDATE site_categories SET updated_at = '2026-01-01 00:00:00' WHERE host = 'a.example'`)
    setSiteCategory('a.example', 'wallets', 'second@example.test')
    expect(rowOf('a.example')).toMatchObject({ updated_by: 'first@example.test', updated_at: '2026-01-01 00:00:00' })
  })

  test('a person choosing the category the seed gave makes it theirs', () => {
    seedAdd({ 'a.example': 'wallets' })
    expect(rowOf('a.example')!.source).toBe('seed')
    setSiteCategory('a.example', 'wallets', 'me@example.test')
    expect(rowOf('a.example')).toMatchObject({ source: 'manual', updated_by: 'me@example.test' })
  })

  test('a stored category that is no longer in the list reads as none', () => {
    dbRun(`INSERT INTO site_categories (host, category) VALUES ('old.example', 'retired_category')`)
    expect(getSiteCategory('old.example')).toBeNull()
  })

  test('survives the site being removed from the directory and counted again', () => {
    add({ 'a.example': 5 })
    setSiteCategory('a.example', 'notes', null)
    removeSite('a.example')
    add({ 'a.example': 5 })
    expect(listSites(query()).sites[0].category).toBe('notes')
  })
})

function seedAdd(map: Record<string, string>) {
  add(Object.fromEntries(Object.keys(map).map(h => [h, 1])))
  return seedSiteCategories(map)
}

describe('seedSiteCategories', () => {
  test('gives a category to the directory sites that have none, and counts what it did', () => {
    add({ 'a.example': 3, 'b.example': 0 })
    expect(seedSiteCategories({ 'a.example': 'wallets', 'b.example': 'notes' })).toEqual({ added: 2, kept: 0, skipped: 0 })
    expect(getSiteCategory('b.example')).toBe('notes')
    expect(rowOf('a.example')).toMatchObject({ source: 'seed', updated_by: null })
  })

  test('never replaces a category that is there, a person\'s or an earlier seed\'s: a second run changes nothing', () => {
    add({ 'a.example': 3, 'b.example': 3 })
    setSiteCategory('a.example', 'notes', 'me@example.test')
    expect(seedSiteCategories({ 'a.example': 'wallets', 'b.example': 'mining' })).toEqual({ added: 1, kept: 1, skipped: 0 })
    expect(getSiteCategory('a.example')).toBe('notes')
    expect(seedSiteCategories({ 'a.example': 'wallets', 'b.example': 'exchanges' })).toEqual({ added: 0, kept: 2, skipped: 0 })
    expect(getSiteCategory('b.example')).toBe('mining')
  })

  test('skips a host that is not in the directory and a category that is not in the list', () => {
    add({ 'a.example': 3 })
    expect(seedSiteCategories({ 'a.example': 'not_a_category', 'ghost.example': 'wallets' })).toEqual({ added: 0, kept: 0, skipped: 2 })
    expect(rowOf('a.example')).toBeUndefined()
    expect(rowOf('ghost.example')).toBeUndefined()
  })
})

describe('previewSiteCategorySeed', () => {
  test('counts what the seed would do, exactly as the seed does it, and writes nothing', () => {
    add({ 'a.example': 3, 'b.example': 3, 'c.example': 3 })
    setSiteCategory('a.example', 'notes', null)
    const map = { 'a.example': 'wallets', 'b.example': 'mining', 'ghost.example': 'defi', 'c.example': 'not_a_category' }
    const preview = previewSiteCategorySeed(map)
    expect(preview).toEqual({ added: 1, kept: 1, skipped: 2 })
    expect(dbGet('SELECT count(*) AS n FROM site_categories')).toEqual({ n: 1 })
    expect(seedSiteCategories(map)).toEqual(preview)
  })
})

describe('the list: rows and category filters', () => {
  beforeEach(() => {
    add({ 'w1.example': 50, 'w2.example': 40, 'n1.example': 30, 'z.example': 0, 'u.example': 20, 'pending.example': null })
    setSiteCategory('w1.example', 'wallets', null)
    setSiteCategory('w2.example', 'wallets', null)
    setSiteCategory('n1.example', 'notes', null)
    setSiteCategory('z.example', 'notes', null)
  })

  test('with no filter the list is what it was: every site, the most rows first, and the category on each', () => {
    const sites = listSites(query()).sites
    expect(sites.map(s => s.host)).toEqual(['w1.example', 'w2.example', 'n1.example', 'u.example', 'z.example', 'pending.example'])
    expect(sites.map(s => s.category)).toEqual(['wallets', 'wallets', 'notes', null, 'notes', null])
  })

  test('rows=with leaves out the sites with none and the sites not counted yet; rows=none keeps only the ones counted at none', () => {
    expect(hosts('rows=with')).toEqual(['w1.example', 'w2.example', 'n1.example', 'u.example'])
    expect(hosts('rows=none')).toEqual(['z.example'])
  })

  test('a category narrows to it, a group to its categories, none to the sites with no category', () => {
    expect(hosts('category=wallets')).toEqual(['w1.example', 'w2.example'])
    expect(hosts('category=group:not_crypto')).toEqual(['n1.example', 'z.example'])
    expect(hosts('category=group:crypto')).toEqual(['w1.example', 'w2.example'])
    expect(hosts('category=none')).toEqual(['u.example', 'pending.example'])
  })

  test('the filters and the search work together', () => {
    expect(hosts('rows=with&category=notes')).toEqual(['n1.example'])
    expect(hosts('category=wallets&q=w2')).toEqual(['w2.example'])
    expect(hosts('rows=with&category=none')).toEqual(['u.example'])
  })

  test('the first page carries the total and a number for every chip', () => {
    const page = listSites(query('rows=with'))
    expect(page.total).toBe(4)
    expect(page.rows_counts).toEqual({ with: 4, none: 1, all: 6 })
    expect(page.categories).toMatchObject({ all: 4, none: 1, wallets: 2, notes: 1, 'group:crypto': 2, 'group:not_crypto': 1 })
    expect(page.marks).toMatchObject({ all: 4, none: 4 })
    expect(listSites({ ...query('rows=with'), offset: 1 }).categories).toBeNull()
  })

  test('every chip shows the number of sites the list holds once it is chosen, whatever else is chosen', () => {
    setSiteCategory('u.example', 'wallets', null)
    dbRun(`INSERT INTO site_marks (host, status) VALUES ('w1.example', 'todo')`)
    dbRun(`INSERT INTO site_marks (host, status) VALUES ('n1.example', 'done')`)
    const base = 'q=example&rows=with'
    const chips = listSites(query(base)).categories!
    for (const filter of CATEGORY_FILTER_ALL) {
      const chosen = listSites(query(`${base}&category=${encodeURIComponent(filter)}&limit=1`))
      expect(chosen.total, `category chip ${filter}`).toBe(chips[filter])
    }
    const marks = listSites(query(`${base}&category=wallets`)).marks!
    for (const mark of ['all', 'done', 'skip', 'todo', 'none'] as const) {
      expect(listSites(query(`${base}&category=wallets&mark=${mark}&limit=1`)).total, `mark chip ${mark}`).toBe(marks[mark])
    }
    const rows = listSites(query('category=notes')).rows_counts!
    for (const r of ['with', 'none', 'all'] as const) expect(listSites(query(`category=notes&rows=${r}&limit=1`)).total, `rows chip ${r}`).toBe(rows[r])
  })

  test('a stored category that is no longer in the list counts and filters as none', () => {
    dbRun(`INSERT INTO site_categories (host, category) VALUES ('u.example', 'retired_category')`)
    expect(hosts('category=none&rows=with')).toEqual(['u.example'])
    expect(listSites(query('rows=with')).categories!.none).toBe(1)
    expect(listSites(query('rows=with')).sites.find(s => s.host === 'u.example')!.category).toBeNull()
  })

  test('the categories of all sites add up: every category is counted once and in its group', () => {
    for (const [i, c] of SITE_CATEGORIES.entries()) {
      add({ [`c${i}.example`]: 1 })
      setSiteCategory(`c${i}.example`, c.id, null)
    }
    const counts = listSites(query('q=c')).categories!
    expect(counts['group:crypto'] + counts['group:not_crypto']).toBe(counts.all - counts.none)
  })
})

describe('answerCategoryBulk', () => {
  beforeEach(() => {
    add({ 'coin-a.example': 5, 'coin-b.example': 4, 'coin-zero.example': 0, 'other.example': 9 })
  })
  const body = (over: Record<string, unknown>) => ({ category: 'mining', query: { q: 'coin', rows: 'with' }, expect: 2, ...over })

  test('puts every site the query matches in the category, as the person\'s own choice', () => {
    const reply = answerCategoryBulk(body({}), 'me@example.test')
    expect(reply).toEqual({ status: 200, json: { success: true, changed: 2, category: 'mining' } })
    expect(rowOf('coin-a.example')).toMatchObject({ category: 'mining', source: 'manual', updated_by: 'me@example.test' })
    expect(getSiteCategory('coin-b.example')).toBe('mining')
    expect(getSiteCategory('coin-zero.example')).toBeNull() // no rows: outside the rows filter
    expect(getSiteCategory('other.example')).toBeNull() // outside the search
  })

  test('replaces a category that was there, whoever set it', () => {
    seedSiteCategories({ 'coin-a.example': 'wallets' })
    answerCategoryBulk(body({}), null)
    expect(getSiteCategory('coin-a.example')).toBe('mining')
  })

  test('null takes the category off every site it matches', () => {
    setSiteCategory('coin-a.example', 'wallets', null)
    setSiteCategory('coin-b.example', 'wallets', null)
    setSiteCategory('other.example', 'wallets', null)
    expect(answerCategoryBulk(body({ category: null }), null).json).toMatchObject({ success: true, changed: 2 })
    expect(getSiteCategory('coin-a.example')).toBeNull()
    expect(getSiteCategory('other.example')).toBe('wallets')
  })

  test('refuses, and changes nothing, when the list is not the one the person was shown', () => {
    const reply = answerCategoryBulk(body({ expect: 3 }), null)
    expect(reply.status).toBe(409)
    expect(reply.json.error).toMatch(/2 sites match now, not 3/)
    expect(getSiteCategory('coin-a.example')).toBeNull()
  })

  test('refuses a query that narrows nothing (the whole directory), and takes the rows filter as a narrowing', () => {
    expect(answerCategoryBulk(body({ query: {}, expect: 4 }), null).status).toBe(400)
    expect(answerCategoryBulk(body({ query: { rows: 'all' }, expect: 4 }), null).status).toBe(400)
    expect(dbGet('SELECT count(*) AS n FROM site_categories')).toEqual({ n: 0 })
    expect(answerCategoryBulk(body({ query: { rows: 'with' }, expect: 3 }), null).json).toMatchObject({ success: true, changed: 3 })
  })

  test('a category filter or a mark is a narrowing, and the category can be the one being filtered on', () => {
    setSiteCategory('coin-a.example', 'wallets', null)
    expect(answerCategoryBulk({ category: 'defi', query: { category: 'wallets' }, expect: 1 }, null).status).toBe(200)
    expect(getSiteCategory('coin-a.example')).toBe('defi')
  })

  test('refuses a category that is not in the list and an expect that is not a number', () => {
    expect(answerCategoryBulk(body({ category: 'nonsense' }), null).status).toBe(400)
    expect(answerCategoryBulk(body({ expect: '2' }), null).status).toBe(400)
    expect(answerCategoryBulk(body({ expect: -1 }), null).status).toBe(400)
    expect(answerCategoryBulk('text', null).status).toBe(400)
  })

  test('a query that matches nothing, when nothing was expected, changes nothing and says so', () => {
    expect(answerCategoryBulk({ category: 'mining', query: { q: 'nomatch' }, expect: 0 }, null).json).toMatchObject({ success: true, changed: 0 })
  })
})

describe('answerCategoryChange', () => {
  test('sets and clears one site and answers with what is stored', () => {
    expect(answerCategoryChange({ host: 'a.example', category: 'notes' }, 'me@example.test')).toEqual({ status: 200, json: { success: true, host: 'a.example', category: 'notes' } })
    expect(answerCategoryChange({ host: 'a.example', category: null }, null).json).toMatchObject({ success: true, category: null })
    expect(getSiteCategory('a.example')).toBeNull()
  })

  test('refuses a host the counts would not name, a category that is not in the list, and a body that is not an object', () => {
    expect(answerCategoryChange({ host: 'https://www.a.example/x', category: 'notes' }, null).status).toBe(400)
    expect(answerCategoryChange({ host: 'a.example', category: 'nonsense' }, null).status).toBe(400)
    expect(answerCategoryChange({ host: 'a.example' }, null).status).toBe(400)
    expect(answerCategoryChange([], null).status).toBe(400)
  })
})

describe('answerCategoryBulk — a list of sites', () => {
  beforeEach(() => {
    add({ 'a.example': 5, 'b.example': 4, 'c.example': 0 })
  })

  test('puts the sites named in a category, the ones that are in the directory, and says how many that was', () => {
    const reply = answerCategoryBulk({ category: 'notes', hosts: ['a.example', 'b.example', 'ghost.example'] }, 'me@example.test')
    expect(reply).toEqual({ status: 200, json: { success: true, changed: 2, category: 'notes' } })
    expect(rowOf('a.example')).toMatchObject({ category: 'notes', source: 'manual', updated_by: 'me@example.test' })
    expect(getSiteCategory('ghost.example')).toBeNull()
    expect(getSiteCategory('c.example')).toBeNull()
  })

  test('null takes the category off those sites only', () => {
    setSiteCategory('a.example', 'notes', null)
    setSiteCategory('b.example', 'notes', null)
    answerCategoryBulk({ category: null, hosts: ['a.example'] }, null)
    expect(getSiteCategory('a.example')).toBeNull()
    expect(getSiteCategory('b.example')).toBe('notes')
  })

  test('refuses an empty list, a list that is not text, and a list over the limit', () => {
    expect(answerCategoryBulk({ category: 'notes', hosts: [] }, null).status).toBe(400)
    expect(answerCategoryBulk({ category: 'notes', hosts: [3] }, null).status).toBe(400)
    expect(answerCategoryBulk({ category: 'notes', hosts: 'a.example' }, null).status).toBe(400)
    expect(answerCategoryBulk({ category: 'notes', hosts: Array.from({ length: 2001 }, (_, i) => `h${i}.example`) }, null).status).toBe(400)
  })
})

describe('answerDirectoryRemove', () => {
  beforeEach(() => {
    add({ 'a.example': 5, 'b.example': 4, 'c.example': 0, 'd.example': 0 })
  })
  const left = () => (listSites(query()).sites.map(s => s.host).sort())

  test('removes one site by host, as before, and 404s one that is not there', () => {
    expect(answerDirectoryRemove({ host: 'a.example' })).toEqual({ status: 200, json: { success: true, host: 'a.example', removed: 1 } })
    expect(left()).toEqual(['b.example', 'c.example', 'd.example'])
    expect(answerDirectoryRemove({ host: 'a.example' }).status).toBe(404)
  })

  test('removes the sites of a list, counting only the ones that were there', () => {
    expect(answerDirectoryRemove({ hosts: ['a.example', 'c.example', 'ghost.example'] }).json).toMatchObject({ success: true, removed: 2 })
    expect(left()).toEqual(['b.example', 'd.example'])
  })

  test('removes every site a narrowed list holds when the number the person saw is right: "no rows" is one request', () => {
    const reply = answerDirectoryRemove({ query: { rows: 'none' }, expect: 2 })
    expect(reply).toEqual({ status: 200, json: { success: true, removed: 2 } })
    expect(left()).toEqual(['a.example', 'b.example'])
  })

  test('answers 409 and removes nothing when the list is not the number the person saw', () => {
    const reply = answerDirectoryRemove({ query: { rows: 'none' }, expect: 5 })
    expect(reply.status).toBe(409)
    expect(reply.json.error).toMatch(/2 sites match now, not 5/)
    expect(left()).toHaveLength(4)
  })

  test('never takes the whole directory in one request, whatever number is sent', () => {
    expect(answerDirectoryRemove({ query: {}, expect: 4 }).status).toBe(400)
    expect(answerDirectoryRemove({ query: { rows: 'all' }, expect: 4 }).status).toBe(400)
    expect(left()).toHaveLength(4)
  })

  test('a search narrows it, and so does a category', () => {
    setSiteCategory('b.example', 'notes', null)
    expect(answerDirectoryRemove({ query: { category: 'notes' }, expect: 1 }).json).toMatchObject({ removed: 1 })
    expect(answerDirectoryRemove({ query: { q: 'c.ex' }, expect: 1 }).json).toMatchObject({ removed: 1 })
    expect(left()).toEqual(['a.example', 'd.example'])
  })

  test('keeps the category and the mark of a removed site, so counting it again finds them', () => {
    setSiteCategory('a.example', 'notes', null)
    dbRun(`INSERT INTO site_marks (host, status, note) VALUES ('a.example', 'todo', 'look')`)
    answerDirectoryRemove({ hosts: ['a.example'] })
    expect(getSiteCategory('a.example')).toBe('notes')
    add({ 'a.example': 5 })
    const site = listSites(query('q=a.example')).sites[0]
    expect(site.category).toBe('notes')
    expect(site.mark).toMatchObject({ status: 'todo', note: 'look' })
  })

  test('refuses what names nothing, a list over the limit, and a number that is not a count', () => {
    expect(answerDirectoryRemove({}).status).toBe(400)
    expect(answerDirectoryRemove({ hosts: [] }).status).toBe(400)
    expect(answerDirectoryRemove({ hosts: Array.from({ length: 2001 }, (_, i) => `h${i}.example`) }).status).toBe(400)
    expect(answerDirectoryRemove({ query: { rows: 'none' }, expect: 'two' }).status).toBe(400)
    expect(answerDirectoryRemove('text').status).toBe(400)
  })
})
