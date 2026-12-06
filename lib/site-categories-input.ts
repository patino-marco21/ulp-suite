/**
 * Site categories, in the parts the Site Directory page (a client component), its routes and its store share (design:
 * docs/superpowers/specs/2026-12-05-site-categories-design.md). The SQLite side is lib/site-categories.ts, which a page cannot import.
 *
 * A category is one of a fixed list, kept per site under the host the counts name (the key the marks use). A site has at most one. The list is in
 * code and the column is text, so a new category is one entry here and needs no migration; a stored value that is no longer in the list is read as
 * "not sorted yet".
 */

export type SiteCategoryGroup = 'crypto' | 'not_crypto'

export const SITE_CATEGORY_GROUPS: ReadonlyArray<{ id: SiteCategoryGroup; label: string }> = [
  { id: 'crypto', label: 'Crypto' },
  { id: 'not_crypto', label: 'Not crypto' },
]

/**
 * The categories in the order the filter and the menu list them. `crypto_other` is the pile of crypto sites nobody has sorted further. A label is at most 22
 * characters: the list down the left of the Directory and the button on a row are that wide on the narrowest laptop window (1280 px).
 */
export const SITE_CATEGORIES = [
  { id: 'exchanges', label: 'Exchanges & brokers', group: 'crypto' },
  { id: 'defi', label: 'Chains, coins & DeFi', group: 'crypto' },
  { id: 'wallets', label: 'Wallets & custody', group: 'crypto' },
  { id: 'mining', label: 'Mining & pools', group: 'crypto' },
  { id: 'explorers', label: 'Block explorers', group: 'crypto' },
  { id: 'tools', label: 'Tools, data & tax', group: 'crypto' },
  { id: 'payments', label: 'Payments & on-ramps', group: 'crypto' },
  { id: 'nft_games', label: 'NFTs, games & memes', group: 'crypto' },
  { id: 'faucets', label: 'Faucets & airdrops', group: 'crypto' },
  { id: 'gambling', label: 'Gambling & betting', group: 'crypto' },
  { id: 'media', label: 'News & forums', group: 'crypto' },
  { id: 'crypto_other', label: 'Crypto, unsorted', group: 'crypto' },
  { id: 'notes', label: 'Note-taking', group: 'not_crypto' },
  { id: 'productivity', label: 'Work & productivity', group: 'not_crypto' },
  { id: 'email_bigtech', label: 'Email & big tech', group: 'not_crypto' },
  { id: 'cloud_files', label: 'Cloud storage', group: 'not_crypto' },
  { id: 'finance_payments', label: 'Banks & payments', group: 'not_crypto' },
  { id: 'tax_personal', label: 'Tax & personal finance', group: 'not_crypto' },
  { id: 'dev', label: 'Developer & hosting', group: 'not_crypto' },
  { id: 'social_media', label: 'Social & media', group: 'not_crypto' },
  { id: 'oddities', label: 'Other (not crypto)', group: 'not_crypto' },
] as const

export type SiteCategory = (typeof SITE_CATEGORIES)[number]['id']

export const SITE_CATEGORY_IDS: readonly SiteCategory[] = SITE_CATEGORIES.map(c => c.id)

export const isSiteCategory = (value: unknown): value is SiteCategory => (SITE_CATEGORY_IDS as readonly unknown[]).includes(value)

export const categoryLabel = (id: SiteCategory): string => SITE_CATEGORIES.find(c => c.id === id)?.label ?? id

export const categoriesOf = (group: SiteCategoryGroup): SiteCategory[] => SITE_CATEGORIES.filter(c => c.group === group).map(c => c.id)

/** What a site with no category is called. */
export const NO_CATEGORY_LABEL = 'Not sorted yet'

/**
 * What the list can be narrowed to: everything, the sites with no category, one of the two groups, or one category. The request carries it as text, so
 * the groups are written `group:crypto` and `group:not_crypto` and can never be mistaken for a category.
 */
export type CategoryFilter = 'all' | 'none' | 'group:crypto' | 'group:not_crypto' | SiteCategory

export const CATEGORY_FILTER_ALL: readonly CategoryFilter[] = ['all', 'none', 'group:crypto', 'group:not_crypto', ...SITE_CATEGORY_IDS]

export const isCategoryFilter = (value: unknown): value is CategoryFilter => (CATEGORY_FILTER_ALL as readonly unknown[]).includes(value)

/** The number each category chip shows: every filter the page can ask for has one. */
export type CategoryCounts = Record<CategoryFilter, number>

export function emptyCategoryCounts(): CategoryCounts {
  return Object.fromEntries(CATEGORY_FILTER_ALL.map(filter => [filter, 0])) as CategoryCounts
}

/** The categories a filter stands for, null for "all" and "none" (which are not a set of categories). */
export function filterCategories(filter: CategoryFilter): SiteCategory[] | null {
  if (filter === 'all' || filter === 'none') return null
  if (filter === 'group:crypto') return categoriesOf('crypto')
  if (filter === 'group:not_crypto') return categoriesOf('not_crypto')
  return [filter]
}

/** What a filter is called where it is named (the tag of an active filter): null for "all", which is no filter. */
export function categoryFilterLabel(filter: CategoryFilter): string | null {
  if (filter === 'all') return null
  if (filter === 'none') return NO_CATEGORY_LABEL
  if (filter === 'group:crypto') return 'Crypto'
  if (filter === 'group:not_crypto') return 'Not crypto'
  return categoryLabel(filter)
}

/** The group a filter belongs to (null for "all" and "none"): the page shows the chips of that group. */
export function filterGroup(filter: CategoryFilter): SiteCategoryGroup | null {
  if (filter === 'group:crypto') return 'crypto'
  if (filter === 'group:not_crypto') return 'not_crypto'
  if (filter === 'all' || filter === 'none') return null
  return SITE_CATEGORIES.find(c => c.id === filter)?.group ?? null
}

/** Which of the sites with rows, with no rows or all of them the list shows. The page asks for "with rows": a site that was counted at none has nothing in it. */
export type RowsFilter = 'with' | 'none' | 'all'

export const ROWS_FILTERS: readonly RowsFilter[] = ['with', 'none', 'all']

export const ROWS_FILTER_LABELS: Record<RowsFilter, string> = { with: 'With rows', none: 'No rows', all: 'All' }

export const isRowsFilter = (value: unknown): value is RowsFilter => (ROWS_FILTERS as readonly unknown[]).includes(value)

/** How many sites each rows filter shows for the current search, mark and category. */
export type RowsCounts = Record<RowsFilter, number>

/** The question a bulk change asks before it runs: the sites are counted, never listed. */
export function bulkSentence(count: number, category: SiteCategory | null): string {
  const sites = `${count.toLocaleString('en-US')} site${count === 1 ? '' : 's'}`
  return category === null ? `Take the category off ${sites}?` : `Put ${sites} in "${categoryLabel(category)}"?`
}
