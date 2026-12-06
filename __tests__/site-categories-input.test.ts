import { describe, test, expect } from 'vitest'
import {
  CATEGORY_FILTER_ALL, ROWS_FILTERS, SITE_CATEGORIES, SITE_CATEGORY_GROUPS, SITE_CATEGORY_IDS, bulkSentence, categoriesOf, categoryLabel,
  emptyCategoryCounts, filterCategories, filterGroup, isCategoryFilter, isRowsFilter, isSiteCategory,
} from '@/lib/site-categories-input'

describe('the list of categories', () => {
  test('has unique ids and labels, each in one of the two groups, and the "unsorted crypto" pile is one of them', () => {
    expect(new Set(SITE_CATEGORY_IDS).size).toBe(SITE_CATEGORIES.length)
    expect(new Set(SITE_CATEGORIES.map(c => c.label)).size).toBe(SITE_CATEGORIES.length)
    const groups = SITE_CATEGORY_GROUPS.map(g => g.id)
    for (const c of SITE_CATEGORIES) expect(groups).toContain(c.group)
    expect(categoriesOf('crypto')).toContain('crypto_other')
    expect(categoriesOf('crypto').length + categoriesOf('not_crypto').length).toBe(SITE_CATEGORIES.length)
  })

  test('note-taking is a category of its own, outside the crypto group', () => {
    expect(isSiteCategory('notes')).toBe(true)
    expect(categoriesOf('not_crypto')).toContain('notes')
    expect(categoryLabel('notes')).toBe('Note-taking')
  })

  test('an id that is not in the list is not a category', () => {
    for (const bad of ['', 'all', 'none', 'group:crypto', 'Notes', null, undefined, 3]) expect(isSiteCategory(bad)).toBe(false)
  })
})

describe('the category filter', () => {
  test('knows all, none, the two groups and every category, and nothing else', () => {
    expect(CATEGORY_FILTER_ALL).toHaveLength(4 + SITE_CATEGORIES.length)
    for (const f of CATEGORY_FILTER_ALL) expect(isCategoryFilter(f)).toBe(true)
    for (const bad of ['crypto', 'not_crypto', 'group:other', '', 'ALL']) expect(isCategoryFilter(bad)).toBe(false)
  })

  test('a group stands for its categories, a category for itself, all and none for no set at all', () => {
    expect(filterCategories('group:crypto')).toEqual(categoriesOf('crypto'))
    expect(filterCategories('group:not_crypto')).toEqual(categoriesOf('not_crypto'))
    expect(filterCategories('wallets')).toEqual(['wallets'])
    expect(filterCategories('all')).toBeNull()
    expect(filterCategories('none')).toBeNull()
  })

  test('the group of a filter is the group whose chips the page shows', () => {
    expect(filterGroup('wallets')).toBe('crypto')
    expect(filterGroup('notes')).toBe('not_crypto')
    expect(filterGroup('group:crypto')).toBe('crypto')
    expect(filterGroup('all')).toBeNull()
    expect(filterGroup('none')).toBeNull()
  })

  test('the counts start at zero for every filter', () => {
    const counts = emptyCategoryCounts()
    expect(Object.keys(counts)).toHaveLength(CATEGORY_FILTER_ALL.length)
    expect(Object.values(counts).every(n => n === 0)).toBe(true)
  })
})

describe('the rows filter', () => {
  test('is with rows, no rows or all', () => {
    expect(ROWS_FILTERS).toEqual(['with', 'none', 'all'])
    expect(isRowsFilter('with')).toBe(true)
    expect(isRowsFilter('some')).toBe(false)
  })
})

describe('bulkSentence', () => {
  test('counts the sites and names the category, or says it takes the category off', () => {
    expect(bulkSentence(40, 'wallets')).toBe('Put 40 sites in "Wallets & custody"?')
    expect(bulkSentence(1, 'notes')).toBe('Put 1 site in "Note-taking"?')
    expect(bulkSentence(2100, null)).toBe('Take the category off 2,100 sites?')
  })
})
