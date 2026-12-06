import { describe, test, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SiteRowBody } from '@/components/site-count-row'
import type { SiteCount } from '@/lib/site-counts-input'

// Every site, path and URL shown as data has the little arrow that opens it in another tab (asked for by the owner on 2026-12-05). A host opens its front page;
// a path or a URL opens that page, built again from checked parts (lib/site-url.ts, pageUrl). The markup of the shared body is rendered; the pages, which are
// large client components, are pinned with source checks.
const root = join(__dirname, '..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')

const counted: SiteCount = {
  host: 'github.com', found: true, count: 30, host_count: 20, subdomain_count: 10, subdomains: 1,
  top_subdomains: [{ domain: 'gist.github.com', count: 10 }],
}

describe('Site Counts: the lines pasted for a site', () => {
  const body = (lines: string[]) => renderToStaticMarkup(createElement(SiteRowBody, { result: counted, mark: null, lines }))

  test('each pasted line of a merged site has an arrow that opens that page, the line as the table lists it', () => {
    const out = body(['github.com', 'github.com/bitcoin/bitcoin', 'https://github.com/ethereum/go-ethereum?tab=readme#top'])
    const list = out.slice(out.indexOf('Pasted as'))
    expect(list).toContain('href="https://github.com/"')
    expect(list).toContain('href="https://github.com/bitcoin/bitcoin"')
    expect(list).toContain('href="https://github.com/ethereum/go-ethereum"')
    expect(list).toContain('aria-label="Open github.com/bitcoin/bitcoin in a new tab"')
  })

  test('a line that is not an ordinary address has no arrow, and is still listed', () => {
    const out = body(['github.com', 'github.com/x:pass', 'javascript:alert(1)'])
    const list = out.slice(out.indexOf('Pasted as'))
    expect(list).toContain('github.com/x:pass')
    expect(list).toContain('javascript:alert(1)')
    expect((list.match(/<a /g) ?? []).length).toBe(1)
  })

  test('the subdomains keep their arrows', () => {
    expect(body(['github.com', 'github.com/a'])).toContain('href="https://gist.github.com/"')
  })
})

describe('the tables that show a URL or a domain', () => {
  test('the Credentials table: the URL cell opens that page and the domain cell opens the site, and the truncated text is beside the arrow, not around it', () => {
    const page = read('app/credentials/page.tsx')
    expect(page).toContain("import { SiteLink } from '@/components/site-link'")
    expect(page).toContain('<SiteLink address={cred.url} />')
    expect(page).toContain('<SiteLink host={cred.domain} />')
    expect(page).toContain('<span className="truncate font-mono text-xs text-muted-foreground" title={cred.url}>{cred.url}</span>')
  })

  test('the Lookup results: the domain opens the site', () => {
    expect(read('app/lookup/page.tsx')).toContain('<SiteLink host={r.domain} />')
  })

  test('the monitor matches: the URL opens that page and the domain opens the site', () => {
    const dialog = read('components/monitor-matches-dialog.tsx')
    expect(dialog).toContain('<SiteLink address={m.url} />')
    expect(dialog).toContain('<SiteLink host={m.domain} />')
  })

  test('the breaches: the domain of a breach opens the site, in the list and on the breach\'s own page', () => {
    expect(read('app/breaches/page.tsx')).toContain('<SiteLink host={b.domain} />')
    expect(read('app/breaches/[name]/page.tsx')).toContain('<SiteLink host={breach.domain} />')
  })

  test('the arrow\'s click never opens the row or the dialog it sits in', () => {
    expect(read('components/site-link.tsx')).toContain('onClick={event => event.stopPropagation()}')
  })
})

describe('the Site Directory', () => {
  test('keeps the arrow on every site name and every subdomain, and gives each path one', () => {
    expect(read('components/site-directory-row.tsx')).toContain('<SiteLink host={site.host} />')
    const detail = read('components/site-directory-detail.tsx')
    expect(detail).toContain('<SiteLink host={s.domain} />')
    expect(detail).toContain('<SiteLink address={item.path} />')
  })
})

void vi
