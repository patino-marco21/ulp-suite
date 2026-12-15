import { describe, test, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CategoryMenu, CategoryPicker, CategoryPillButton } from '@/components/category-picker'
import { CategoryRail } from '@/components/category-rail'
import { DirectorySelectionBar } from '@/components/directory-selection-bar'
import { DirectoryToolbar } from '@/components/directory-toolbar'
import { DIRECTORY_GRID, SiteDirectoryRow } from '@/components/site-directory-row'
import { emptyCategoryCounts, SITE_CATEGORIES, type CategoryCounts } from '@/lib/site-categories-input'
import type { DirectorySite } from '@/lib/site-directory-input'

// As the rest of the Directory's UI: the markup of each component is rendered, and the page's wiring is pinned with source checks (the page is a large client
// component with no component-test harness here). The behaviour is checked on the running app.
const root = join(__dirname, '..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const page = read('app/directory/page.tsx')

const counts = (over: Partial<CategoryCounts> = {}): CategoryCounts => ({ ...emptyCategoryCounts(), ...over })
const site = (over: Partial<DirectorySite> = {}): DirectorySite => ({
  host: 'corp.example', first_added_at: '2026-12-01 10:00:00', last_counted_at: '2026-12-01 10:00:00', times_counted: 1, count: 1234, host_count: 1000,
  subdomain_count: 234, subdomains: 3, top_subdomains: [], counted_at: '2026-12-01 10:00:00', count_error: null, breakdown: null, paths: null, value_pages: null, mark: null, tags: [], category: 'wallets', ...over,
})

describe('CategoryMenu — the menu that moves a site', () => {
  const menu = (value: Parameters<typeof CategoryMenu>[0]['value']) => renderToStaticMarkup(createElement(CategoryMenu, { value, onPick: vi.fn(), title: 'Move x to' }))

  test('has every category under its group, and "Not sorted yet" last, which takes the category off', () => {
    const out = menu('notes')
    expect(out).toContain('Move x to')
    expect(out).toContain('aria-label="Crypto"')
    expect(out).toContain('aria-label="Not crypto"')
    for (const c of SITE_CATEGORIES) expect(out).toContain(c.label.replace('&', '&amp;'))
    expect(out.indexOf('Not sorted yet (take the category off)')).toBeGreaterThan(out.indexOf('Other (not crypto)'))
  })

  test('shows the two groups side by side, so every category is in view and nothing needs scrolling to', () => {
    const out = menu('notes')
    expect(out).toContain('grid grid-cols-2')
    expect(out.indexOf('aria-label="Crypto"')).toBeLessThan(out.indexOf('aria-label="Not crypto"'))
  })

  test('ticks the category the site is in, and "Not sorted yet" for a site with none; a selection of many ticks nothing', () => {
    expect((menu('wallets').match(/aria-checked="true"/g) ?? []).length).toBe(1)
    expect(menu('wallets')).toMatch(/aria-checked="true"[^>]*><span[^>]*><\/span><span[^>]*>Wallets &amp; custody/)
    expect(menu(null)).toMatch(/aria-checked="true"[^>]*><span[^>]*><\/span><span[^>]*>Not sorted yet/)
    expect(menu(undefined)).not.toContain('aria-checked="true"')
  })
})

describe('CategoryPillButton — what the row shows for the category', () => {
  const pill = (category: Parameters<typeof CategoryPillButton>[0]['category']) => renderToStaticMarkup(createElement(CategoryPillButton, { host: 'corp.example', category }))

  test('is a button with the whole name and a chevron, named for the site and for what it does', () => {
    const out = pill('defi')
    expect(out).toContain('<button')
    expect(out).toContain('Chains, coins &amp; DeFi')
    expect(out).toContain('aria-label="Category of corp.example: Chains, coins &amp; DeFi. Change it"')
    expect(out).toContain('title="Move to another category"')
  })

  test('opens the menu: what a popover trigger hands its child lands on the button (it did not once, and the menu never opened)', () => {
    const out = renderToStaticMarkup(createElement(CategoryPicker, {
      value: 'defi', onPick: vi.fn(), title: 'Move corp.example to', children: createElement(CategoryPillButton, { host: 'corp.example', category: 'defi' }),
    }))
    expect(out).toMatch(/<button[^>]*aria-haspopup="dialog"/)
    expect(out).toMatch(/<button[^>]*data-state="closed"/)
    expect(out).toContain('aria-label="Category of corp.example: Chains, coins &amp; DeFi. Change it"')
  })

  test('invites a category for a site with none, in a dashed button', () => {
    const out = pill(null)
    expect(out).toContain('Add a category')
    expect(out).toContain('border-dashed')
  })
})

describe('CategoryRail — the categories down the left', () => {
  const rail = (props: Partial<Parameters<typeof CategoryRail>[0]> = {}) =>
    renderToStaticMarkup(createElement(CategoryRail, {
      category: 'all', counts: counts({ all: 2100, none: 113, 'group:crypto': 1770, 'group:not_crypto': 330, wallets: 217, notes: 133 }), disabled: false, onChange: vi.fn(), ...props,
    }))

  test('lists All sites, Not sorted yet, the two groups and every category, each with its number', () => {
    const out = rail()
    for (const label of ['All sites', 'Not sorted yet', 'Crypto', 'Not crypto']) expect(out).toContain(label)
    for (const c of SITE_CATEGORIES) expect(out).toContain(c.label.replace('&', '&amp;'))
    for (const n of ['2,100', '113', '1,770', '330', '217', '133']) expect(out).toContain(n)
  })

  test('marks the one chosen with aria-current and nothing else', () => {
    const out = rail({ category: 'wallets' })
    expect((out.match(/aria-current="true"/g) ?? []).length).toBe(1)
    expect(out).toMatch(/aria-current="true"[^>]*>[\s\S]*?Wallets &amp; custody/)
    expect((rail({ category: 'group:crypto' }).match(/aria-current="true"/g) ?? []).length).toBe(1)
  })

  test('shows a category with no site in a fainter number, still there so the list does not move', () => {
    const out = rail()
    expect(out).toContain('text-muted-foreground/50')
    expect(out).toContain('Gambling &amp; betting')
  })

  test('is off until the counts have come', () => {
    expect((rail({ disabled: true }).match(/disabled=""/g) ?? []).length).toBe(2 + SITE_CATEGORIES.length + 2)
  })
})

describe('SiteDirectoryRow — one site', () => {
  const row = (props: Partial<Parameters<typeof SiteDirectoryRow>[0]> = {}) =>
    renderToStaticMarkup(createElement(SiteDirectoryRow, {
      site: site(), mark: null, selected: false, onSelect: vi.fn(), onMarkChange: vi.fn(), onCategoryChange: vi.fn(), onRemove: vi.fn(), onOpen: vi.fn(),
      detail: null, ...props,
    }))

  test('has a checkbox, the category button, a Remove button and the button that opens the row, each named for the site', () => {
    const out = row()
    expect(out).toContain('aria-label="Select corp.example"')
    expect(out).toContain('aria-label="Category of corp.example: Wallets &amp; custody. Change it"')
    expect(out).toContain('aria-label="Remove corp.example from the directory"')
    expect(out).toContain('aria-label="Show the details of corp.example"')
    expect(out).toContain('aria-expanded="false"')
  })

  test('uses the same grid as the header, so the columns line up', () => {
    expect(row()).toContain(DIRECTORY_GRID.split(' ').find(c => c.startsWith('grid-cols-'))!)
    expect(page).toContain('${DIRECTORY_GRID} sticky')
  })

  test('shows the rows, a dash for a count that was not taken, and a muted site that has none', () => {
    expect(row()).toContain('1,234')
    expect(row({ site: site({ count: null, host_count: null }) })).toContain('—')
    expect(row({ site: site({ count: 0 }) })).toContain('text-muted-foreground">0<')
  })

  test('says a site is selected by its checkbox and its background', () => {
    expect(row({ selected: true })).toMatch(/<input[^>]*checked=""/)
    expect(row({ selected: true })).toContain('bg-muted/70')
    expect(row()).not.toMatch(/<input[^>]*checked=""/)
  })

  test('puts a mark\'s note under the name and the mark\'s edge on the left', () => {
    const out = row({ mark: { status: 'todo', note: 'check the sign-up page', updated_by: 'a@example.test', updated_at: '2026-12-01 10:00:00' } })
    expect(out).toContain('check the sign-up page')
    expect(out).toContain('bg-blue-500/70')
  })

  test('a click on the checkbox, the category, the mark or Remove does not open the row', () => {
    const source = read('components/site-directory-row.tsx')
    expect((source.match(/event\.stopPropagation\(\)/g) ?? []).length).toBeGreaterThanOrEqual(5)
  })

  test('a Shift-click on the checkbox asks for a range', () => {
    expect(read('components/site-directory-row.tsx')).toContain('onSelect(site.host, event.shiftKey)')
  })
})

describe('DirectorySelectionBar', () => {
  const bar = (props: Partial<Parameters<typeof DirectorySelectionBar>[0]> = {}) =>
    renderToStaticMarkup(createElement(DirectorySelectionBar, {
      count: 3, matching: false, total: 180, loaded: 3, canSelectAllMatching: false, busy: false, tags: [], onClearTags: vi.fn(),
      onSelectAllMatching: vi.fn(), onClear: vi.fn(), onMove: vi.fn(), onTag: vi.fn(), onRemove: vi.fn(), ...props,
    }))

  test('is there with nothing selected, saying how many sites the list holds and what the tick boxes are for', () => {
    const out = bar({ count: 0 })
    expect(out).toContain('180 sites')
    expect(out).toContain('Tick sites to move them to another category, tag them or remove them')
    expect(out).not.toContain('Move to category')
  })

  test('names what the list is narrowed by, one tag for each with a way off, and Clear filters; none when it is not narrowed', () => {
    expect(bar({ count: 0 })).not.toContain('Clear filters')
    const out = bar({ count: 0, tags: [{ label: 'Wallets & custody', onRemove: vi.fn() }, { label: 'Mark: To look at', onRemove: vi.fn() }] })
    expect(out).toContain('Wallets &amp; custody')
    expect(out).toContain('Mark: To look at')
    expect(out).toContain('Clear filters')
    expect((out.match(/aria-label="Remove the filter /g) ?? []).length).toBe(2)
  })

  test('shows the tags only while nothing is selected', () => {
    expect(bar({ count: 3, tags: [{ label: 'Wallets & custody', onRemove: vi.fn() }] })).not.toContain('Remove the filter')
  })

  test('is the same height with and without a selection, so ticking a site never moves the rows under the pointer', () => {
    const height = (out: string) => out.match(/class="[^"]*\bh-14\b/)?.[0]
    expect(height(bar({ count: 0 }))).toBeTruthy()
    expect(height(bar({ count: 3 }))).toBeTruthy()
  })

  test('says how many are selected and offers Move to category, Remove and Clear selection', () => {
    const out = bar()
    expect(out).toContain('3 selected')
    expect(out).toContain('Move to category')
    expect(out).toContain('Remove')
    expect(out).toContain('Clear selection')
  })

  test('sticks under the app\'s bar so it is in reach however far down the selection was made', () => {
    expect(bar()).toContain('sticky top-[65px]')
  })

  test('offers to select every site of the list when all the loaded ones are, and says so when it has', () => {
    const offer = bar({ count: 50, loaded: 50, canSelectAllMatching: true })
    expect(offer).toContain('Select all 180 that match')
    expect(bar()).not.toContain('Select all')
    const all = bar({ count: 180, matching: true })
    expect(all).toContain('All 180 that match')
    expect(all).not.toContain('Select all')
  })

  test('is off while a change is running', () => {
    expect((bar({ busy: true }).match(/disabled=""/g) ?? []).length).toBe(4) // Move, Tag, Remove and Clear selection
  })
})

describe('DirectoryToolbar', () => {
  const toolbar = (props: Partial<Parameters<typeof DirectoryToolbar>[0]> = {}) =>
    renderToStaticMarkup(createElement(DirectoryToolbar, {
      search: '', onSearch: vi.fn(), rows: 'with', rowsCounts: { with: 2100, none: 3660, all: 5760 }, onRows: vi.fn(), mark: 'all',
      markCounts: { all: 2100, done: 4, skip: 4, todo: 4, none: 2088 }, onMark: vi.fn(), tags: [], tagCounts: null, tagGroupCounts: null, onTags: vi.fn(), sort: null, onSort: vi.fn(), disabled: false, ...props,
    }))

  test('has the search, the rows choice with its numbers (the one chosen is pressed) and the mark filter', () => {
    const out = toolbar()
    expect(out).toContain('aria-label="Search the directory"')
    for (const label of ['With rows', 'No rows', 'All']) expect(out).toContain(label)
    for (const n of ['2,100', '3,660', '5,760']) expect(out).toContain(n)
    expect(out).toMatch(/aria-pressed="true"[^>]*>With rows/)
    expect(out).toContain('aria-label="Filter by mark"')
  })

  test('has a Sort menu, so every sort is one click away at any width, with the current one shown', () => {
    const out = toolbar()
    expect(out).toContain('aria-label="Sort the list"')
    // the select shows its value only once it is mounted in a browser: what it lists and holds is read from the same table as the tests of the choices
    const source = read('components/directory-toolbar.tsx')
    expect(source).toContain('value={sortChoiceValue(sort)}')
    expect(source).toContain('SORT_CHOICES.map(choice =>')
    expect(source).toContain('onSort(sortOfChoice(value))')
  })

  test('is one line whatever the list is narrowed by: the tags are in the bar under it, so the page never moves when a filter is chosen', () => {
    expect(toolbar({ mark: 'todo' })).not.toContain('Narrowed to')
    expect(read('components/directory-toolbar.tsx')).not.toContain('FilterTag')
  })
})

describe('the Site Directory page — how it uses them', () => {
  test('starts with the sites that have rows, and asks the server for the rows and the category filter on every load and every reread of the chips', () => {
    expect(page).toContain('useState<RowsFilter>("with")')
    expect(page).toContain('directoryParams({ sort, q: applied, mark: markFilter, rows: rowsFilter, category: categoryFilter, tags: tagFilter })')
    expect(page).toContain('rows: rowsFilter, category: categoryFilter, tags: tagFilter, limit: 1')
  })

  test('reads the category counts and the rows counts from the first page', () => {
    expect(page).toContain('setCategoryChips(json.categories ?? null)')
    expect(page).toContain('setRowsChips(json.rows_counts ?? null)')
  })

  test('moves one site with PUT, shows it at once, puts the old category back and says so when the save fails', () => {
    expect(page).toContain('"/api/lookup/categories", sendJson("PUT", { host, category })')
    expect(page).toContain('show(before)')
    expect(page).toContain('"The category was not saved"')
  })

  test('moves a selection with POST: the hosts ticked, or the list and the number the person was shown when every site that matches is selected', () => {
    expect(page).toContain('allMatching ? { category, query: listQuery, expect: total } : { category, hosts }')
    expect(page).toContain('sendJson("POST", body)')
  })

  test('removes with DELETE only after the dialog, the same way: the sites named, or the list and the number shown', () => {
    expect(page).toContain('pending.matching ? { query: listQuery, expect: total } : { hosts: pending.hosts }')
    expect(page).toContain('sendJson("DELETE", body)')
    expect(page).toContain('const requestRemove = useCallback((host: string) => setPendingRemove({ hosts: [host], matching: false }), [])')
    expect(page).toContain('<DirectoryRemoveDialog')
    // the next page starts where the removed rows used to be
    expect(page).toContain('Math.max(0, offset - goneLoaded)')
  })

  test('the selection is cleared when the list is replaced, and a Shift-click ticks a range', () => {
    expect(page).toMatch(/const load = useCallback\(async \(\) => \{[\s\S]*?clearSelection\(\)/)
    expect(page).toContain('Math.min(last, index)')
  })

  test('does not make the list a scroll box of its own: the document scrolls, and a box that overflows would stop the sticky parts from sticking', () => {
    expect(page).not.toContain('overflow-auto p-4')
    expect(page).toContain('const APP_BAR = "top-[65px]"')
    expect(page).toContain('sticky ${APP_BAR}')
    expect(page).toContain('sticky ${UNDER_LIST_BAR}')
  })

  test('names what narrows the list in the bar above it: the category, the mark and the search, each of which comes off', () => {
    expect(page).toContain('const filterTags: FilterTagInfo[] = [')
    expect(page).toContain('tags={filterTags}')
    expect(page).toContain('onClearTags={clearFilters}')
  })

  test('the row has only the columns that fit a laptop window; the number columns are in the Sort menu and the opened row', () => {
    const source = read('components/site-directory-row.tsx')
    expect(source).not.toContain('2xl:')
    expect(source).not.toContain('EXTRA_COL')
    expect(page).toContain('sort={sort}')
    expect(page).toContain('onSort={setSort}')
  })

  test('offers Undo after a move of named sites (one, or a ticked selection) and puts each back in the category it had, in one request for each old category', () => {
    expect(page).toContain('<ToastAction altText="Undo the move"')
    expect(page).toContain('action: undoAction([[host, before]])')
    expect(page).toContain('duration: UNDO_SECONDS * 1000')
    expect(page).toContain('...(allMatching ? {} : { action: undoAction(before), duration: UNDO_SECONDS * 1000 })')
    expect(page).toContain('groups.set(category, [...(groups.get(category) ?? []), host])')
    expect(page).toContain('sendJson("POST", { category, hosts })')
  })

  test('Esc clears the selection, except while a menu or a dialog has the key or the person is typing in a text box', () => {
    expect(page).toContain('event.key !== "Escape" || pendingRemove !== null')
    expect(page).toContain('document.querySelector("[data-radix-popper-content-wrapper]")')
    expect(page).toContain('target.tagName === "TEXTAREA"')
    expect(read('components/directory-selection-bar.tsx')).toContain('title="Clear the selection (Esc)"')
  })

  test('has no phone layout: it is for a laptop or a bigger screen', () => {
    expect(page).not.toMatch(/\bsm:|\bmd:/)
  })
})

describe('the Remove dialog', () => {
  const dialog = read('components/directory-remove-dialog.tsx')
  test('names the site or the number, says what is lost and what is kept, and cannot be closed while it works', () => {
    expect(dialog).toContain('Remove ${host} from the directory?')
    expect(dialog).toContain('from the directory?')
    expect(dialog).toContain('counts are forgotten')
    expect(dialog).toContain('category and mark are kept')
    expect(dialog).toContain('if (!next && !busy) onCancel()')
    expect(dialog).toContain('variant="destructive"')
  })
})
