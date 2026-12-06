import { describe, test, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SiteChip } from '@/components/linked-click'

// The Linked pages (on this branch only): every site and URL shown as data has the little arrow that opens it in another tab (see open-arrows.test.ts and
// docs/superpowers/specs/2026-12-05-site-paths-design.md, "The arrow").
const read = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8')

describe('the site chip', () => {
  const chip = (site: string, extra: Partial<Parameters<typeof SiteChip>[0]> = {}) =>
    renderToStaticMarkup(createElement(SiteChip, { site, onOpen: vi.fn(), ...extra }))

  test('is still the button that opens the rows of the site, with the arrow that opens the site beside it, not inside it', () => {
    const out = chip('corp.example')
    expect(out).toContain('aria-pressed="false"')
    expect(out).toContain('href="https://corp.example/"')
    expect(out).toContain('target="_blank"')
    expect(out).toContain('aria-label="Open corp.example in a new tab"')
    const button = out.slice(out.indexOf('<button'), out.indexOf('</button>'))
    expect(button).not.toContain('<a ')
  })

  test('a chip for no site has no arrow, and neither has one for what is not a plain host', () => {
    expect(chip('')).not.toContain('<a ')
    expect(chip('corp.example/login')).not.toContain('<a ')
  })

  test('keeps the mark and the pressed state', () => {
    const out = chip('corp.example', { active: true, mark: { status: 'todo', note: null, updated_by: null, updated_at: null } })
    expect(out).toContain('aria-pressed="true"')
    expect(out).toContain('Show the rows on corp.example')
  })
})

describe('the rows of a login', () => {
  const rows = read('components/linked-rows.tsx')

  test('the site of a row and its URL have an arrow each, the URL\'s opening that page', () => {
    expect(rows).toContain('<SiteLink host={r.domain} />')
    expect(rows).toContain('<SiteLink address={r.url} />')
  })

  test('the heading of the rows of a login on a site has the arrow of that site', () => {
    expect(rows).toContain('<SiteLink host={site} />')
  })

  test('the long URL is cut beside the arrow, not around it', () => {
    expect(rows).toContain('<span className="truncate" title={r.url}>{r.url}</span>')
  })
})

describe('the overview', () => {
  test('the site a search starts from has the arrow beside its name', () => {
    expect(read('components/linked-overview-panels.tsx')).toMatch(/linked by the password on \{site\}\s*<SiteLink host=\{site\} \/>/)
  })
})
