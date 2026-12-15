import { describe, test, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { IDLE_UI, SiteDirectoryDetail, type RowUi } from '@/components/site-directory-detail'
import type { DirectorySite } from '@/lib/site-directory-input'

const root = join(__dirname, '..')
const page = readFileSync(join(root, 'app/directory/page.tsx'), 'utf8')

const site = (over: Partial<DirectorySite> = {}): DirectorySite => ({
  host: 'corp.example', first_added_at: '2026-12-01 10:00:00', last_counted_at: '2026-12-01 10:00:00', times_counted: 1, count: 1000, host_count: 800,
  subdomain_count: 200, subdomains: 2, top_subdomains: [], counted_at: '2026-12-01 10:00:00', count_error: null, breakdown: null, category: null, tags: [], mark: null,
  paths: {
    items: [{ path: 'corp.example/login', count: 700 }, { path: 'app.corp.example/signin', count: 250 }, { path: 'corp.example/account', count: 26 }],
    with_path: 976, no_path: 20, left_out: 4, at: '2026-12-06 10:00:00',
  },
  value_pages: { count: 42, at: '2026-12-06 10:00:00' },
  ...over,
})
const detail = (s: DirectorySite, ui: RowUi = IDLE_UI) =>
  renderToStaticMarkup(createElement(SiteDirectoryDetail, { site: s, mark: null, ui, onBreakdown: vi.fn(), onPaths: vi.fn(), onRecount: vi.fn(), onRemove: vi.fn() }))

describe('the paths in an opened row', () => {
  test('are a list under their own heading, each path with its rows and its share of the rows that have a path', () => {
    const out = detail(site())
    expect(out).toContain('Paths with the most rows')
    expect(out).toContain('corp.example/login')
    expect(out).toContain('app.corp.example/signin')
    expect(out).toContain('700')
    expect(out).toContain('71.7%') // 700 of 976
  })

  test('say how many rows have a path, have the host only and were left out, when they were read, and offer Refresh', () => {
    const out = detail(site())
    expect(out).toContain('976 with a path')
    expect(out).toContain('20 host only')
    expect(out).toContain('4 left out (not an address)')
    expect(out).toContain('Refresh')
    // Refresh sits at the right end of the heading, not at the end of the sentence
    expect(out.indexOf('Refresh')).toBeLessThan(out.indexOf('corp.example/login'))
  })

  test('leave out "left out" when none were', () => {
    expect(detail(site({ paths: { items: [], with_path: 0, no_path: 50, left_out: 0, at: '2026-12-06 10:00:00' } }))).not.toContain('left out')
  })

  test('each has the arrow that opens that page in another tab: the link is built from the path as it is listed (host and path), over https', () => {
    const out = detail(site())
    const section = out.slice(out.indexOf('Paths with the most rows'), out.indexOf('Logins by type'))
    expect(section).toContain('href="https://corp.example/login"')
    expect(section).toContain('href="https://app.corp.example/signin"')
    expect(section).toContain('href="https://corp.example/account"')
    expect((section.match(/<a /g) ?? []).length).toBe(3)
    expect(section).toContain('aria-label="Open app.corp.example/signin in a new tab"')
    expect(section).toContain('target="_blank"')
    expect(section).toContain('rel="noopener noreferrer"')
  })

  test('a path that is not an ordinary path has no arrow, and the rest of the list is as before', () => {
    const out = detail(site({ paths: { items: [{ path: 'corp.example/login', count: 9 }, { path: 'corp.example/::pw', count: 3 }], with_path: 12, no_path: 0, left_out: 0, at: '2026-12-06 10:00:00' } }))
    const section = out.slice(out.indexOf('Paths with the most rows'), out.indexOf('Logins by type'))
    expect(section).toContain('corp.example/::pw')
    expect((section.match(/<a /g) ?? []).length).toBe(1)
  })

  test('say so when every row is the bare host', () => {
    expect(detail(site({ paths: { items: [], with_path: 0, no_path: 50, left_out: 0, at: '2026-12-06 10:00:00' } }))).toContain('No paths: every row is the bare host.')
  })

  test('say there are none for a site with no rows, and do not offer to read them', () => {
    const out = detail(site({ count: 0, paths: null }))
    expect(out).toContain('No rows, so no paths.')
    expect(out).not.toContain('Refresh')
  })

  test('say they are being read, and nothing else about them, while they are', () => {
    const out = detail(site({ paths: null }), { ...IDLE_UI, paths: 'working' })
    expect(out).toContain('Reading the paths…')
    expect(out).not.toContain('Refresh')
  })

  test('show why the read failed and offer Try again, keeping what was there', () => {
    const out = detail(site(), { ...IDLE_UI, paths: 'failed', pathsError: 'too broad to read the paths in the time allowed' })
    expect(out).toContain('too broad to read the paths in the time allowed')
    expect(out).toContain('Try again')
    expect(out).toContain('corp.example/login')
  })

  test('say when they were read over another number of rows than the site has now', () => {
    expect(detail(site({ count: 5000 }))).toContain('Read over 1,000 rows; the site has 5,000 now.')
    expect(detail(site({ count: 1000 }))).not.toContain('Read over')
  })

  test('show the value pages count as a chip when there is at least one, say nothing when there are none or it has not been worked out', () => {
    const out = detail(site())
    expect(out).toContain('42 on value pages')
    expect(out.indexOf('Paths with the most rows')).toBeLessThan(out.indexOf('42 on value pages'))
    expect(detail(site({ value_pages: { count: 0, at: '2026-12-06 10:00:00' } }))).not.toContain('on value pages')
    expect(detail(site({ value_pages: null }))).not.toContain('on value pages')
    expect(detail(site({ count: 0, paths: null, value_pages: null }))).not.toContain('on value pages')
  })

  test('come before the logins by type, as the subdomains come before them in the same opened row', () => {
    const out = detail(site())
    expect(out.indexOf('Paths with the most rows')).toBeLessThan(out.indexOf('Logins by type'))
  })
})

describe('the page and the paths', () => {
  test('reads them from the paths route, one read at a time per site, and shows them being read', () => {
    expect(page).toContain('"/api/lookup/directory/paths", sendJson("POST", { host })')
    expect(page).toContain('if (uiRef.current[host]?.paths === "working") return')
    expect(page).toContain('patchUi(host, { paths: "working", pathsError: null })')
  })

  test('reads them when a row with none is opened, as it works out the split', () => {
    expect(page).toContain('if (needsBreakdown(site)) void startBreakdown(host)')
    expect(page).toContain('if (needsPaths(site)) void startPaths(host)')
  })

  test('reads them again on a recount and on Refresh, when it has them', () => {
    expect(page).toContain('if (site?.paths) await startPaths(host)')
    expect(page).toContain('onPaths={() => onPaths(site.host)}')
  })
})
