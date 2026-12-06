import { describe, test, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SiteCategoryBulk } from '@/components/site-category-bulk'
import { CATEGORY_STYLE, SiteCategoryCell } from '@/components/site-category-cell'
import { SiteCategoryFilter } from '@/components/site-category-filter'
import { SiteRow } from '@/components/site-count-row'
import { emptyCategoryCounts, SITE_CATEGORIES, type CategoryCounts } from '@/lib/site-categories-input'

// As the rest of the Directory's UI: the markup of each component is rendered, and the page's wiring is pinned with source checks (the page is a large client
// component with no component-test harness here). The behaviour is checked on the running app.
const page = readFileSync(join(__dirname, '..', 'app/directory/page.tsx'), 'utf8')

const counts = (over: Partial<CategoryCounts> = {}): CategoryCounts => ({ ...emptyCategoryCounts(), ...over })

describe('SiteCategoryCell — the pill that is also the menu', () => {
  const cell = (category: Parameters<typeof SiteCategoryCell>[0]['category']) =>
    renderToStaticMarkup(createElement(SiteCategoryCell, { host: 'corp.example', category, onChange: vi.fn() }))

  test('is a select named after the site, with "Not sorted yet" first and every category under its group', () => {
    const out = cell('notes')
    expect(out).toContain('<select')
    expect(out).toContain('aria-label="Category of corp.example"')
    expect(out.indexOf('Not sorted yet')).toBeLessThan(out.indexOf('<optgroup'))
    expect(out).toContain('<optgroup label="Crypto">')
    expect(out).toContain('<optgroup label="Not crypto">')
    for (const c of SITE_CATEGORIES) expect(out).toContain(`value="${c.id}"`)
  })

  test('shows the chosen category as selected, and no category as "Not sorted yet"', () => {
    expect(cell('wallets')).toMatch(/<option value="wallets" selected=""/)
    expect(cell(null)).toMatch(/<option value="" selected=""/)
  })

  test('is tinted by group, with a dashed faint pill for no category, and the word is always there', () => {
    expect(cell('wallets')).toContain(CATEGORY_STYLE.crypto)
    expect(cell('notes')).toContain(CATEGORY_STYLE.not_crypto)
    expect(cell(null)).toContain(CATEGORY_STYLE.none)
    expect(CATEGORY_STYLE.none).toContain('border-dashed')
  })

  test('a click on it does not open the row it is in', () => {
    const source = readFileSync(join(__dirname, '..', 'components/site-category-cell.tsx'), 'utf8')
    expect(source).toContain('event.stopPropagation()')
  })
})

describe('SiteRow — the category slot', () => {
  const result = { host: 'corp.example', found: true, count: 3, host_count: 3, subdomain_count: 0, subdomains: 0, top_subdomains: [] }
  const row = (detail?: Parameters<typeof SiteRow>[0]['detail']) =>
    renderToStaticMarkup(createElement(SiteRow, { row: { site: 'corp.example', result }, mark: null, availability: 'ready', onMarkChange: () => {}, detail }))

  test('shows what the directory puts there, under the name, and the Site Counts page (which puts nothing) is unchanged', () => {
    const out = row({ body: null, category: createElement('span', null, 'CATEGORY-HERE') })
    expect(out).toContain('CATEGORY-HERE')
    expect(out.indexOf('corp.example')).toBeLessThan(out.indexOf('CATEGORY-HERE'))
    expect(row()).not.toContain('CATEGORY-HERE')
  })
})

describe('SiteCategoryFilter — the chips', () => {
  const filter = (props: Partial<Parameters<typeof SiteCategoryFilter>[0]> = {}) =>
    renderToStaticMarkup(createElement(SiteCategoryFilter, {
      rows: 'with', rowsCounts: { with: 2100, none: 3660, all: 5760 }, category: 'all',
      counts: counts({ all: 2100, none: 113, 'group:crypto': 1900, 'group:not_crypto': 87, wallets: 217, notes: 133, exchanges: 271 }),
      disabled: false, onRows: vi.fn(), onCategory: vi.fn(), ...props,
    }))

  test('has the rows chips first, each with its number, and the one chosen is pressed', () => {
    const out = filter()
    expect(out).toContain('With rows')
    expect(out).toContain('No rows')
    expect(out).toContain('2,100')
    expect(out).toContain('3,660')
    expect(out).toMatch(/aria-pressed="true"[^>]*>With rows/)
  })

  test('has All categories, Crypto, Not crypto and Not sorted yet, each with its number', () => {
    const out = filter()
    for (const label of ['All categories', 'Crypto', 'Not crypto', 'Not sorted yet']) expect(out).toContain(label)
    expect(out).toContain('113')
    expect(out).toContain('1,900')
  })

  test('with no group chosen lists every category that has a site, and leaves out the ones with none', () => {
    const out = filter()
    expect(out).toContain('Wallets &amp; custody')
    expect(out).toContain('Note-taking')
    expect(out).not.toContain('Gambling')
  })

  test('with a group chosen lists only its categories', () => {
    const out = filter({ category: 'group:crypto' })
    expect(out).toContain('Wallets &amp; custody')
    expect(out).not.toContain('Note-taking')
  })

  test('keeps the chosen category in the list even when it has no site now, so it can be seen and left', () => {
    expect(filter({ category: 'gambling' })).toContain('Gambling')
  })

  test('is off until the counts have come, since a chip cannot say what it shows', () => {
    const out = filter({ disabled: true })
    expect((out.match(/disabled=""/g) ?? []).length).toBeGreaterThanOrEqual(7)
  })
})

describe('SiteCategoryBulk — sorting the whole list', () => {
  const bulk = (count: number, busy = false) => renderToStaticMarkup(createElement(SiteCategoryBulk, { count, busy, onApply: vi.fn() }))

  test('offers a menu of the categories and a way to take the category off, naming how many sites it would sort', () => {
    const out = bulk(40)
    expect(out).toContain('Sort these 40 sites')
    expect(out).toContain('Put them in…')
    expect(out).toContain('Take the category off')
    for (const c of SITE_CATEGORIES) expect(out).toContain(`value="${c.id}"`)
  })

  test('says "site" for one, and shows nothing for none', () => {
    expect(bulk(1)).toContain('Sort these 1 site:')
    expect(bulk(0)).toBe('')
  })

  test('is off while a sort is running', () => {
    expect(bulk(5, true)).toContain('disabled=""')
  })

  test('does not apply a choice at once: it asks first with the number and the category, and Yes / Cancel', () => {
    const source = readFileSync(join(__dirname, '..', 'components/site-category-bulk.tsx'), 'utf8')
    expect(source).toContain('bulkSentence(count, pending)')
    expect(source).toContain('onApply(pending)')
    expect(source.indexOf('setPending(value)')).toBeLessThan(source.indexOf('onApply(pending)'))
    expect(source).toContain('>Cancel<')
  })
})

describe('the Site Directory page — how it uses them', () => {
  test('starts with the sites that have rows, and asks the server for the rows filter and the category filter on every load and every reread of the chips', () => {
    expect(page).toContain('useState<RowsFilter>("with")')
    expect(page).toContain('directoryParams({ sort, q: applied, mark: markFilter, rows: rowsFilter, category: categoryFilter })')
    expect(page).toContain('rows: rowsFilter, category: categoryFilter, limit: 1')
    expect(page).toContain('[sort, applied, markFilter, rowsFilter, categoryFilter, marksStore]')
  })

  test('reads the category chips and the rows chips from the first page', () => {
    expect(page).toContain('setCategoryChips(json.categories ?? null)')
    expect(page).toContain('setRowsChips(json.rows_counts ?? null)')
  })

  test('changes a category with PUT, shows it at once, puts the old one back and says so when the save fails, and rereads the chips when it works', () => {
    expect(page).toContain('"/api/lookup/categories"')
    expect(page).toContain('method: "PUT"')
    expect(page).toContain('show(before)')
    expect(page).toContain('"The category was not saved"')
    expect(page).toMatch(/onCategoryChange = useCallback[\s\S]*refreshChipsRef\.current\(\)/)
  })

  test('sorts the whole list with POST and the number it was shown, and loads the list again when it is done', () => {
    expect(page).toContain('expect: total')
    expect(page).toContain('query: { q: applied, rows: rowsFilter, mark: markFilter, category: categoryFilter }')
    expect(page).toMatch(/applyBulk = useCallback[\s\S]*await load\(\)/)
  })

  test('offers the bulk sort only when the list is narrowed by a search, a mark or a category', () => {
    expect(page).toContain('const filtered = applied !== "" || markFilter !== "all" || categoryFilter !== "all"')
    expect(page).toContain('canSortList = filtered && total !== null && total > 0')
    expect(page).toContain('{canSortList && <SiteCategoryBulk')
  })
})
