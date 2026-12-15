import { describe, test, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Fragment, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { siteCountParts } from '@/components/site-count-more'
import { IDLE_UI, type RowUi } from '@/components/site-directory-detail'
import { partsToRead } from '@/hooks/use-site-extras'
import type { StoredState } from '@/hooks/use-site-extras'
import type { DirectorySite } from '@/lib/site-directory-input'

const root = join(__dirname, '..')
const read = (file: string) => readFileSync(join(root, file), 'utf8')

const site = (over: Partial<DirectorySite> = {}): DirectorySite => ({
  host: 'corp.example', first_added_at: '2026-12-01 10:00:00', last_counted_at: '2026-12-01 10:00:00', times_counted: 1, count: 1000, host_count: 800,
  subdomain_count: 200, subdomains: 2, top_subdomains: [], counted_at: '2026-12-01 10:00:00', count_error: null, category: null, tags: [], mark: null,
  breakdown: { email: 600, phone: 10, username: 300, other: 90, at: '2026-12-06 10:00:00' },
  paths: {
    items: [{ path: 'corp.example/login', count: 700 }, { path: 'app.corp.example/signin', count: 250 }],
    with_path: 976, no_path: 20, left_out: 4, at: '2026-12-06 10:00:00',
  },
  value_pages: { count: 42, at: '2026-12-06 10:00:00' },
  ...over,
})

const partsOf = (over: { site?: DirectorySite | null; stored?: StoredState; ui?: RowUi; windowed?: boolean } = {}) =>
  siteCountParts({
    host: 'corp.example', site: site(), stored: 'ready', ui: IDLE_UI, windowed: false,
    onReload: vi.fn(), onPaths: vi.fn(), onBreakdown: vi.fn(), onCategory: vi.fn(), ...over,
  })
/** The three places together, in the order they are on screen. */
const more = (over: Parameters<typeof partsOf>[0] = {}) => {
  const parts = partsOf(over)
  return renderToStaticMarkup(createElement(Fragment, null, parts.meta, parts.beside, parts.below))
}

describe('what an opened Site Counts row adds: the paths, the split and the category', () => {
  test('goes in three places: the category at the end of the numbers, the paths next to the subdomains, the split under them', () => {
    const parts = partsOf()
    const html = (node: unknown) => renderToStaticMarkup(createElement(Fragment, null, node as never))
    expect(html(parts.meta)).toContain('Add a category')
    expect(html(parts.meta)).not.toContain('Paths with the most rows')
    expect(html(parts.beside)).toContain('Paths with the most rows')
    expect(html(parts.beside)).not.toContain('Logins by type')
    expect(html(parts.below)).toContain('Logins by type')
    expect(html(parts.below)).not.toContain('Paths with the most rows')
  })

  test('the paths are listed with their rows and shares, each with the arrow that opens it in another tab', () => {
    const out = more()
    expect(out).toContain('Paths with the most rows')
    expect(out).toContain('corp.example/login')
    expect(out).toContain('71.7%') // 700 of 976
    expect(out).toContain('href="https://corp.example/login"')
    expect(out).toContain('href="https://app.corp.example/signin"')
    expect(out).toContain('976 with a path · 20 host only · 4 left out (not an address)')
    expect(out).toContain('Refresh')
  })

  test('the value pages count shows as a chip next to the paths, worked out the same way', () => {
    const out = more()
    expect(out).toContain('42 on value pages')
    expect(more({ site: site({ value_pages: { count: 0, at: '2026-12-06 10:00:00' } }) })).not.toContain('on value pages')
    expect(more({ site: site({ value_pages: null }) })).not.toContain('on value pages')
  })

  test('the split of the logins by type is shown, with when it was worked out', () => {
    const out = more()
    expect(out).toContain('Logins by type')
    expect(out).toContain('Worked out')
  })

  test('the category is a button that opens the menu to move the site, saying so when the site has none', () => {
    expect(more()).toContain('Add a category')
    expect(more()).toContain('aria-haspopup="dialog"')
    expect(more({ site: site({ category: 'exchanges' }) })).toContain('Exchanges &amp; brokers')
  })

  test('a note says so when the paths were read over another number of rows than the site has now', () => {
    expect(more({ site: site({ count: 1200 }) })).toContain('Read over 1,000 rows; the site has 1,200 now.')
    expect(more()).not.toContain('Read over')
  })

  test('it never says the site has no rows: the row is only opened for a site the counts found rows for, and the stored count may be of another window', () => {
    const out = more({ site: site({ count: 0 }) })
    expect(out).not.toContain('No rows, so')
    expect(out).toContain('corp.example/login')
  })

  test('a count over an imported window says the paths and the split are not limited to it, and an all-time count says nothing of the kind', () => {
    expect(more({ windowed: true })).toContain('cover all of the site&#x27;s rows, not only the ones imported in the window')
    expect(more({ windowed: false })).not.toContain('imported in the window')
  })
})

describe('while a read is going on, and when it fails', () => {
  test('the kept record being read, then the paths and the split being worked out, each say so', () => {
    expect(more({ site: null, stored: 'loading' })).toContain('Loading the paths and the split…')
    const working: RowUi = { ...IDLE_UI, paths: 'working', breakdown: 'working' }
    const out = more({ site: site({ paths: null, breakdown: null }), ui: working })
    expect(out).toContain('Reading the paths…')
    expect(out).toContain('Working out the split…')
    expect(out).not.toContain('Refresh') // nothing to refresh while the read is on
  })

  test('a failed read of the paths or of the split names why and offers Try again, and the other block is not affected', () => {
    const failed: RowUi = { ...IDLE_UI, paths: 'failed', pathsError: 'too broad to read the paths in the time allowed' }
    const out = more({ site: site({ paths: null }), ui: failed })
    expect(out).toContain('too broad to read the paths in the time allowed')
    expect(out).toContain('Try again')
    expect(out).toContain('Worked out') // the split is there
  })

  test('a kept record that could not be read offers Try again, and a site that left the directory says to count it again', () => {
    const failed = more({ site: null, stored: 'failed' })
    expect(failed).toContain('The paths and the split could not be loaded.')
    expect(failed).toContain('Try again')
    const missing = more({ site: null, stored: 'missing' })
    expect(missing).toContain('no longer in the Site Directory')
    expect(missing).toContain('Count it again')
  })
})

describe('what is read when a row is opened', () => {
  test('only what the kept record has none of, and nothing that is being read already', () => {
    expect(partsToRead(site(), IDLE_UI)).toEqual({ paths: false, split: false })
    expect(partsToRead(site({ paths: null }), IDLE_UI)).toEqual({ paths: true, split: false })
    expect(partsToRead(site({ breakdown: null }), IDLE_UI)).toEqual({ paths: false, split: true })
    expect(partsToRead(site({ paths: null, breakdown: null }), IDLE_UI)).toEqual({ paths: true, split: true })
    expect(partsToRead(site({ paths: null, breakdown: null }), { ...IDLE_UI, paths: 'working' })).toEqual({ paths: false, split: true })
  })

  test('a kept record whose stored count is 0 is still read: the count of a windowed count is not stored, and the row has rows', () => {
    expect(partsToRead(site({ count: 0, paths: null, breakdown: null }), IDLE_UI)).toEqual({ paths: true, split: true })
  })
})

describe('the Site Counts page', () => {
  const page = read('app/counts/page.tsx')
  const hook = read('hooks/use-site-extras.ts')

  test('gives a detail to a row only when the counts found rows for the site, and the detail reads when the row is opened', () => {
    expect(page).toContain('detail={(row.result.count ?? 0) > 0 ? countDetail(row) : undefined}')
    expect(page).toContain('onOpen: () => extras.open(host)')
    expect(page).toContain('siteCountParts({')
    expect(page).toContain('meta: parts.meta, beside: parts.beside, body: parts.below')
  })

  test('remembers whether the rows were counted over a window at the time of the count, not at the time of the look', () => {
    expect(page).toContain('setCountedInWindow(Boolean(importedAfterIso || importedBeforeIso))')
    expect(page).toContain('windowed: countedInWindow')
  })

  test('the hook reads the kept record of the one host first, and the heavy reads are the directory routes the Directory uses', () => {
    expect(hook).toContain('directoryParams({ sort: null, q: "", mark: "all", host })')
    expect(hook).toContain('"/api/lookup/directory/paths"')
    expect(hook).toContain('"/api/lookup/directory/breakdown"')
    expect(hook).toContain('"/api/lookup/categories", sendJson("PUT", { host, category })')
  })

  test('a category that was not saved goes back to what it was, and the page is told', () => {
    expect(hook).toContain('category: before.category')
    expect(hook).toContain('onError("The category was not saved"')
  })

  test('nothing under 11 px in the new row', () => {
    expect(read('components/site-count-more.tsx')).not.toMatch(/text-\[(8|9|10)px\]/)
  })
})
