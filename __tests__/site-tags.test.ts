import { describe, test, expect, beforeEach } from 'vitest'
import { dbGet, dbRun } from '@/lib/sqlite'
import type { SiteCount } from '@/lib/site-counts-input'
import { getSite, listSites, recordSites, removeSite } from '@/lib/site-directory'
import { directoryQueryFromParams } from '@/lib/site-directory-input'
import { answerTagChange, changeSiteTags, getSiteTags, previewSiteTagSeed, seedSiteTags, tagsForHosts } from '@/lib/site-tags'
import { answerTagBulk, changeTagsForHosts, changeTagsForQuery } from '@/lib/site-tags-bulk'
import { SITE_TAG_IDS } from '@/lib/site-tags-input'

// These run on the real SQLite file of the test worker (see __tests__/setup/), so the SQL itself is what is proven.
const counted = (host: string, count: number | null): SiteCount => ({
  host, found: (count ?? 0) > 0, count, host_count: count, subdomain_count: count === null ? null : 0, subdomains: count === null ? null : 0, top_subdomains: [],
})
const add = (sites: Record<string, number | null>) =>
  recordSites({ results: Object.fromEntries(Object.entries(sites).map(([host, n]) => [host, counted(host, n)])), windowed: false, fingerprint: 'fp-1' })
const query = (qs = '') => directoryQueryFromParams(new URLSearchParams(qs))
const hosts = (qs = '') => listSites(query(qs)).sites.map(s => s.host).sort()
const rowOf = (host: string, tag: string) => dbGet('SELECT * FROM site_tags WHERE host = ? AND tag = ?', [host, tag]) as Record<string, any> | undefined

beforeEach(() => {
  dbRun('DELETE FROM site_directory')
  dbRun('DELETE FROM site_marks')
  dbRun('DELETE FROM site_categories')
  dbRun('DELETE FROM site_tags')
  dbRun(`DELETE FROM app_settings WHERE key_name = 'site_directory_seeded'`)
})

describe('changeSiteTags', () => {
  test('adds tags, takes some off, and returns what the site has after, in the list order', () => {
    expect(changeSiteTags('a.example', ['status_closed', 'era_pioneer'], [], 'me@example.test')).toEqual(['era_pioneer', 'status_closed'])
    expect(rowOf('a.example', 'status_closed')).toMatchObject({ source: 'manual', updated_by: 'me@example.test' })
    expect(changeSiteTags('a.example', ['tool_tax'], ['status_closed'], 'me@example.test')).toEqual(['tool_tax', 'era_pioneer'])
    expect(rowOf('a.example', 'status_closed')).toBeUndefined()
  })

  test('adding a tag the site has keeps the name and the time of whoever put it there', () => {
    changeSiteTags('a.example', ['status_closed'], [], 'first@example.test')
    dbRun(`UPDATE site_tags SET updated_at = '2026-01-01 00:00:00' WHERE host = 'a.example'`)
    changeSiteTags('a.example', ['status_closed'], [], 'second@example.test')
    expect(rowOf('a.example', 'status_closed')).toMatchObject({ updated_by: 'first@example.test', updated_at: '2026-01-01 00:00:00' })
  })

  test('a stored tag that is no longer in the list is not shown', () => {
    dbRun(`INSERT INTO site_tags (host, tag) VALUES ('old.example', 'retired_tag')`)
    changeSiteTags('old.example', ['tool_tax'], [], null)
    expect(getSiteTags('old.example')).toEqual(['tool_tax'])
    expect(tagsForHosts(['old.example']).get('old.example')).toEqual(['tool_tax'])
  })
})

describe('tags on the list', () => {
  test('each site of a page carries its own tags, in the list order, and a site with none carries []', () => {
    add({ 'a.example': 5, 'b.example': 4, 'c.example': 3 })
    changeSiteTags('a.example', ['status_closed', 'era_pioneer'], [], null)
    changeSiteTags('b.example', ['tool_tax'], [], null)
    const byHost = Object.fromEntries(listSites(query()).sites.map(s => [s.host, s.tags]))
    expect(byHost).toEqual({ 'a.example': ['era_pioneer', 'status_closed'], 'b.example': ['tool_tax'], 'c.example': [] })
    expect(getSite('a.example')!.tags).toEqual(['era_pioneer', 'status_closed'])
  })

  test('survives the site being removed from the directory and counted again', () => {
    add({ 'a.example': 5 })
    changeSiteTags('a.example', ['status_closed'], [], null)
    removeSite('a.example')
    add({ 'a.example': 5 })
    expect(listSites(query()).sites[0].tags).toEqual(['status_closed'])
  })

  test('the tag filter keeps the sites that have ALL the tags chosen', () => {
    add({ 'a.example': 9, 'b.example': 8, 'c.example': 7, 'd.example': 6 })
    changeSiteTags('a.example', ['status_closed', 'era_pioneer'], [], null)
    changeSiteTags('b.example', ['status_closed'], [], null)
    changeSiteTags('c.example', ['era_pioneer'], [], null)
    expect(hosts('tags=status_closed')).toEqual(['a.example', 'b.example'])
    expect(hosts('tags=status_closed,era_pioneer')).toEqual(['a.example'])
    expect(hosts('tags=nonsense')).toEqual(['a.example', 'b.example', 'c.example', 'd.example'])
  })

  test('the tag filter works with the other filters and a search', () => {
    add({ 'wallet.example': 9, 'swap.example': 8, 'empty.example': 0 })
    changeSiteTags('wallet.example', ['status_closed'], [], null)
    changeSiteTags('swap.example', ['status_closed'], [], null)
    changeSiteTags('empty.example', ['status_closed'], [], null)
    expect(hosts('tags=status_closed&rows=with')).toEqual(['swap.example', 'wallet.example'])
    expect(hosts('tags=status_closed&q=wallet')).toEqual(['wallet.example'])
  })

  test('every tag shows the number of sites the list holds once it is chosen, whatever else is chosen', () => {
    add({ 'a.example': 9, 'b.example': 8, 'c.example': 7, 'd.example': 6, 'e.example': 0 })
    changeSiteTags('a.example', ['status_closed', 'era_pioneer', 'tool_tax'], [], null)
    changeSiteTags('b.example', ['status_closed', 'era_pioneer'], [], null)
    changeSiteTags('c.example', ['status_closed'], [], null)
    changeSiteTags('d.example', ['era_pioneer'], [], null)
    changeSiteTags('e.example', ['status_closed', 'era_pioneer'], [], null)
    for (const base of ['', 'rows=with', 'tags=status_closed', 'tags=status_closed,era_pioneer', 'q=a.example']) {
      const counts = listSites(query(`${base}&limit=1`)).tag_counts!
      for (const tag of SITE_TAG_IDS) {
        const chosen = base.includes('tags=') ? `${base},${tag}` : `${base}&tags=${tag}`
        expect(listSites(query(`${chosen}&limit=1`)).total, `tag ${tag} under "${base}"`).toBe(counts[tag])
      }
    }
  })

  test('the category, mark and rows chips count under the tags chosen, and still equal the list', () => {
    add({ 'a.example': 9, 'b.example': 8, 'c.example': 0 })
    changeSiteTags('a.example', ['status_closed'], [], null)
    changeSiteTags('c.example', ['status_closed'], [], null)
    dbRun(`INSERT INTO site_categories (host, category) VALUES ('a.example', 'wallets'), ('b.example', 'wallets')`)
    const first = listSites(query('tags=status_closed&limit=1'))
    expect(first.categories!.wallets).toBe(1) // b has no tag, so it is not in the list
    expect(first.rows_counts).toEqual({ with: 1, none: 1, all: 2 })
    expect(listSites(query('tags=status_closed&category=wallets&limit=1')).total).toBe(first.categories!.wallets)
    expect(listSites(query('tags=status_closed&rows=none&limit=1')).total).toBe(first.rows_counts!.none)
  })

  test('only the first page carries the tag counts', () => {
    add({ 'a.example': 5 })
    expect(listSites(query('limit=1')).tag_counts).not.toBeNull()
    expect(listSites(query('offset=1&limit=1')).tag_counts).toBeNull()
  })
})

describe('a group chosen as a whole', () => {
  const seedGroups = () => {
    add({ 'a.example': 9, 'b.example': 8, 'c.example': 7, 'd.example': 6, 'e.example': 0 })
    changeSiteTags('a.example', ['whale_otc', 'whale_custody', 'status_closed'], [], null) // two wealthy-holder tags: counts once
    changeSiteTags('b.example', ['whale_funds'], [], null)
    changeSiteTags('c.example', ['status_closed'], [], null)
    changeSiteTags('e.example', ['whale_games', 'era_pioneer'], [], null)
  }

  test('"group:wealth" keeps the sites that have at least one tag of that group', () => {
    seedGroups()
    expect(hosts('tags=group:wealth')).toEqual(['a.example', 'b.example', 'e.example'])
    expect(hosts('tags=group:status')).toEqual(['a.example', 'c.example'])
    expect(hosts('tags=group:failure')).toEqual([])
  })

  test('a group and a tag together both have to hold', () => {
    seedGroups()
    expect(hosts('tags=group:wealth,status_closed')).toEqual(['a.example'])
    expect(hosts('tags=group:wealth,group:status')).toEqual(['a.example'])
    expect(hosts('tags=group:wealth,group:era')).toEqual(['e.example'])
  })

  test('a group heading shows how many sites of the list have any tag of it, a site with two tags once', () => {
    seedGroups()
    const first = listSites(query('limit=1'))
    // a has two wealth tags (otc, custody — both "holds value"), b has one ("holds value"), e has whale_games (wealth, but not "holds value")
    expect(first.tag_group_counts).toEqual({ kind: 0, era: 1, status: 2, failure: 0, wealth: 3, value: 2 })
    expect(first.tag_counts!.whale_otc).toBe(1)
    expect(listSites(query('rows=with&limit=1')).tag_group_counts!.wealth).toBe(2) // e.example has no rows
  })

  test('a derived group ("Holds value") is counted the same way as a real one: a tag can carry two groups at once', () => {
    seedGroups()
    expect(hosts('tags=group:value')).toEqual(['a.example', 'b.example'])
    expect(hosts('tags=group:value,group:wealth')).toEqual(['a.example', 'b.example']) // every "holds value" site is also a "wealth" site
    expect(hosts('tags=group:wealth').includes('e.example') && !hosts('tags=group:value').includes('e.example')).toBe(true) // e (whale_games) is wealth but not value
  })

  test('every group heading shows the number of sites the list holds once it is chosen, whatever else is chosen', () => {
    seedGroups()
    for (const base of ['', 'rows=with', 'tags=status_closed', 'tags=group:era', 'q=a.example']) {
      const counts = listSites(query(`${base}&limit=1`)).tag_group_counts!
      for (const group of ['kind', 'era', 'status', 'failure', 'wealth', 'value']) {
        const chosen = base.includes('tags=') ? `${base},group:${group}` : `${base}&tags=group:${group}`
        expect(listSites(query(`${chosen}&limit=1`)).total, `group ${group} under "${base}"`).toBe(counts[group as keyof typeof counts])
      }
    }
  })

  test('only the first page carries the group counts', () => {
    seedGroups()
    expect(listSites(query('limit=1')).tag_group_counts).not.toBeNull()
    expect(listSites(query('offset=1&limit=1')).tag_group_counts).toBeNull()
  })

  test('the other chips count under a group chosen, and a change of the whole list reaches exactly its sites', () => {
    seedGroups()
    expect(listSites(query('tags=group:wealth&limit=1')).rows_counts).toEqual({ with: 2, none: 1, all: 3 })
    expect(changeTagsForQuery(query('tags=group:wealth'), ['tool_tax'], [], null, 2)).toEqual({ mismatch: 3 })
    expect(changeTagsForQuery(query('tags=group:wealth'), ['tool_tax'], [], null, 3)).toEqual({ changed: 3 })
    expect(hosts('tags=tool_tax')).toEqual(['a.example', 'b.example', 'e.example'])
  })

  test('a request body may name a group: the whole directory is still never one request', () => {
    seedGroups()
    expect(answerTagBulk({ add: ['tool_tax'], query: { tags: ['group:wealth'] }, expect: 3 }, null)).toMatchObject({ status: 200, json: { changed: 3 } })
    expect(answerTagBulk({ add: ['tool_tax'], query: { tags: 'group:nonsense' }, expect: 5 }, null).status).toBe(400)
  })
})

describe('changing the tags of many sites', () => {
  test('by hosts: adds and takes off on the sites that are in the directory, and counts them', () => {
    add({ 'a.example': 5, 'b.example': 4 })
    changeSiteTags('a.example', ['status_closed'], [], null)
    expect(changeTagsForHosts(['a.example', 'b.example', 'ghost.example'], ['tool_tax'], ['status_closed'], 'me@example.test')).toBe(2)
    expect(getSiteTags('a.example')).toEqual(['tool_tax'])
    expect(getSiteTags('b.example')).toEqual(['tool_tax'])
    expect(getSiteTags('ghost.example')).toEqual([]) // not in the directory: nothing was written
    expect(rowOf('b.example', 'tool_tax')).toMatchObject({ source: 'manual', updated_by: 'me@example.test' })
  })

  test('by query: changes every site the list holds if exactly `expect` sites match, else nothing', () => {
    add({ 'wallet.example': 9, 'wallet2.example': 8, 'swap.example': 7 })
    expect(changeTagsForQuery(query('q=wallet'), ['status_closed'], [], null, 5)).toEqual({ mismatch: 2 })
    expect(getSiteTags('wallet.example')).toEqual([])
    expect(changeTagsForQuery(query('q=wallet'), ['status_closed'], [], null, 2)).toEqual({ changed: 2 })
    expect(hosts('tags=status_closed')).toEqual(['wallet.example', 'wallet2.example'])
    expect(changeTagsForQuery(query('tags=status_closed'), [], ['status_closed'], null, 2)).toEqual({ changed: 2 })
    expect(hosts('tags=status_closed')).toEqual([])
  })

  test('by query with a tag filter takes the tag off the sites that have it and no others', () => {
    add({ 'a.example': 5, 'b.example': 4 })
    changeSiteTags('a.example', ['status_closed', 'tool_tax'], [], null)
    changeSiteTags('b.example', ['tool_tax'], [], null)
    changeTagsForQuery(query('tags=status_closed'), [], ['tool_tax'], null, 1)
    expect(getSiteTags('a.example')).toEqual(['status_closed'])
    expect(getSiteTags('b.example')).toEqual(['tool_tax'])
  })
})

describe('answerTagChange / answerTagBulk', () => {
  test('one site: needs a host in the directory and a known tag; says what the site has after', () => {
    add({ 'a.example': 5 })
    expect(answerTagChange({ host: 'a.example', add: ['status_closed'] }, 'me@example.test')).toMatchObject({ status: 200, json: { success: true, tags: ['status_closed'] } })
    expect(answerTagChange({ host: 'a.example', remove: ['status_closed'] }, null).json.tags).toEqual([])
    expect(answerTagChange({ host: 'ghost.example', add: ['status_closed'] }, null).status).toBe(404)
    expect(answerTagChange({ host: 'a.example', add: ['nonsense'] }, null).status).toBe(400)
    expect(answerTagChange({ host: 'a.example' }, null).status).toBe(400)
    expect(answerTagChange({ host: 'a.example', add: ['status_closed'], remove: ['status_closed'] }, null).status).toBe(400)
    expect(answerTagChange({ host: 'https://a.example/x', add: ['status_closed'] }, null).status).toBe(400)
    expect(answerTagChange('nope', null).status).toBe(400)
  })

  test('many sites: the whole directory is never one request, and a stale list answers 409', () => {
    add({ 'a.example': 5, 'b.example': 4 })
    expect(answerTagBulk({ add: ['status_closed'], query: {}, expect: 2 }, null).status).toBe(400)
    expect(answerTagBulk({ add: ['status_closed'], query: { rows: 'with' }, expect: 9 }, null).status).toBe(409)
    expect(getSiteTags('a.example')).toEqual([])
    expect(answerTagBulk({ add: ['status_closed'], query: { rows: 'with' }, expect: 2 }, null)).toMatchObject({ status: 200, json: { success: true, changed: 2 } })
    expect(answerTagBulk({ remove: ['status_closed'], query: { tags: ['status_closed'] }, expect: 2 }, null).json.changed).toBe(2)
    expect(answerTagBulk({ add: ['status_closed'], hosts: ['a.example'] }, null).json.changed).toBe(1)
    expect(answerTagBulk({ hosts: ['a.example'] }, null).status).toBe(400)
    expect(answerTagBulk({ add: ['nonsense'], hosts: ['a.example'] }, null).status).toBe(400)
    expect(answerTagBulk({ add: ['status_closed'], hosts: [] }, null).status).toBe(400)
  })
})

describe('seedSiteTags', () => {
  test('puts tags on the sites that are in the directory, as the seed; skips what is not a site or not a tag; changes nothing that is there', () => {
    add({ 'a.example': 5, 'b.example': 4 })
    const map = { 'a.example': ['status_closed', 'era_pioneer', 'nonsense'], 'b.example': ['tool_tax'], 'ghost.example': ['status_closed'] }
    expect(previewSiteTagSeed(map)).toEqual({ added: 3, kept: 0, skipped: 2 })
    expect(getSiteTags('a.example')).toEqual([]) // a preview writes nothing
    expect(seedSiteTags(map)).toEqual({ added: 3, kept: 0, skipped: 2 })
    expect(rowOf('a.example', 'status_closed')).toMatchObject({ source: 'seed', updated_by: null })
    expect(seedSiteTags(map)).toEqual({ added: 0, kept: 3, skipped: 2 })
  })

  test('a person taking a seeded tag off keeps it off until the seed is run again', () => {
    add({ 'a.example': 5 })
    seedSiteTags({ 'a.example': ['status_closed'] })
    changeSiteTags('a.example', [], ['status_closed'], 'me@example.test')
    expect(getSiteTags('a.example')).toEqual([])
  })
})
