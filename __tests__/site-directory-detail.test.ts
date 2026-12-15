import { describe, test, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { IDLE_UI, SiteDirectoryDetail } from '@/components/site-directory-detail'
import { BreakdownLegend } from '@/components/breakdown-bar'
import { SITE_CATEGORIES } from '@/lib/site-categories-input'
import type { DirectorySite } from '@/lib/site-directory-input'
import type { SiteMark } from '@/lib/site-marks-input'

const root = join(__dirname, '..')
const source = readFileSync(join(root, 'components/site-directory-detail.tsx'), 'utf8')

const site = (over: Partial<DirectorySite> = {}): DirectorySite => ({
  host: 'corp.example', first_added_at: '2026-12-01 10:00:00', last_counted_at: '2026-12-05 10:00:00', times_counted: 3, count: 1000, host_count: 800,
  subdomain_count: 200, subdomains: 5, top_subdomains: [{ domain: 'app.corp.example', count: 120 }, { domain: 'm.corp.example', count: 60 }],
  counted_at: '2026-12-05 10:00:00', count_error: null, breakdown: { email: 600, phone: 50, username: 300, other: 50, at: '2026-12-05 10:00:00' },
  paths: null, value_pages: null, category: null, tags: [], mark: null, ...over,
})
const mark = (note: string | null): SiteMark => ({ status: 'todo', note, updated_by: 'a@example.test', updated_at: '2026-12-05 10:00:00' })
const detail = (s: DirectorySite, m: SiteMark | null = null) =>
  renderToStaticMarkup(createElement(SiteDirectoryDetail, { site: s, mark: m, ui: IDLE_UI, onBreakdown: vi.fn(), onPaths: vi.fn(), onRecount: vi.fn(), onRemove: vi.fn() }))

describe('the opened row of the Site Directory', () => {
  test('starts with how many rows the site has and where, and when that was counted, with Recount beside it', () => {
    const out = detail(site())
    expect(out).toContain('1,000')
    expect(out).toContain('800')
    expect(out).toContain('on the site itself')
    expect(out).toContain('on 5 subdomains')
    expect(out).toContain('Counted ')
    expect(out.indexOf('Recount')).toBeLessThan(out.indexOf('Subdomains with the most rows'))
  })

  test('shows the whole note of the mark first, with who set it', () => {
    const out = detail(site(), mark('first line\nsecond line'))
    expect(out.indexOf('first line\nsecond line')).toBeLessThan(out.indexOf('on the site itself'))
    expect(out).toContain('a@example.test')
    expect(detail(site(), mark(null))).not.toContain('whitespace-pre-wrap')
  })

  test('puts the subdomains and the paths side by side, then the split across the width, then the history and Remove', () => {
    const out = detail(site())
    expect(out).toContain('lg:grid-cols-2')
    const order = ['Subdomains with the most rows', 'Paths with the most rows', 'Logins by type', 'Added ', 'Remove from the directory'].map(t => out.indexOf(t))
    expect(order.every(i => i > -1)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })

  test('lists the subdomains with their rows and an arrow that opens each, and says how many of how many when there are more', () => {
    const out = detail(site())
    expect(out).toContain('app.corp.example')
    expect(out).toContain('href="https://m.corp.example/"')
    expect(out).toContain('2 of 5')
    expect(detail(site({ subdomains: 2 }))).not.toContain('2 of 2')
  })

  test('says so quietly when there are no subdomains, when it was not counted, and when there are no rows', () => {
    expect(detail(site({ top_subdomains: [], subdomains: 0, subdomain_count: 0 }))).toContain('No subdomains.')
    expect(detail(site({ top_subdomains: [], subdomains: null, subdomain_count: null }))).toContain('Not counted yet.')
    expect(detail(site({ count: 0, top_subdomains: [], breakdown: null }))).toContain('No rows.')
    expect(detail(site({ count: 0, top_subdomains: [], breakdown: null }))).toContain('No rows, so nothing to split.')
  })

  test('shows the split as a bar with its legend and when it was worked out, and a count that was never taken as nothing', () => {
    const out = detail(site())
    expect(out).toContain('role="img"')
    expect(out).toContain('E-mail')
    expect(out).toContain('Worked out ')
    expect(detail(site({ count: null, host_count: null, subdomain_count: null, subdomains: null, top_subdomains: [], counted_at: null }))).toContain('Not counted yet')
  })

  test('ends with when the site was added and how often it was counted, and a Remove that is quiet until pointed at', () => {
    const out = detail(site())
    expect(out).toContain('counted 3 times')
    expect(out).toContain('hover:text-red-500')
  })

  test('uses text a laptop screen can read: nothing smaller than 11 px, and headings and meta no smaller than that', () => {
    expect(source).not.toMatch(/text-\[(8|9|10)px\]/)
  })
})

describe('the legend of the split', () => {
  test('keeps each part on one line (the name, the count and the share), however narrow the row is', () => {
    const out = renderToStaticMarkup(createElement(BreakdownLegend, { breakdown: { email: 600, phone: 50, username: 300, other: 50 } }))
    expect((out.match(/whitespace-nowrap/g) ?? []).length).toBe(4)
    expect(out).toContain('flex-wrap')
  })
})

describe('the category labels', () => {
  test('fit the list down the left and the button on a row at the narrowest laptop window: 22 characters at most', () => {
    for (const c of SITE_CATEGORIES) expect(c.label.length, c.label).toBeLessThanOrEqual(22)
  })
})

describe('the note in the opened row of the Site Directory', () => {
  const withSaver = (s: DirectorySite, m: SiteMark | null) =>
    renderToStaticMarkup(createElement(SiteDirectoryDetail, { site: s, mark: m, ui: IDLE_UI, onMarkChange: vi.fn(), onBreakdown: vi.fn(), onPaths: vi.fn(), onRecount: vi.fn(), onRemove: vi.fn() }))

  test('has a button that adds a note when there is none, and edits the one there is, both opening the editor', () => {
    const none = withSaver(site(), null)
    expect(none).toContain('Add a note')
    expect(none).toContain('aria-haspopup="dialog"')
    const some = withSaver(site(), mark('behind a captcha'))
    expect(some).toContain('Edit note')
    expect(some).toContain('behind a captcha')
    expect(some).not.toContain('Add a note')
  })

  test('has neither button when the page gave it no way to save a mark', () => {
    expect(detail(site(), null)).not.toContain('Add a note')
    expect(detail(site(), mark('behind a captcha'))).not.toContain('Edit note')
  })
})
