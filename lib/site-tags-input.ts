/**
 * Site tags, in the parts the Site Directory page (a client component), its routes and its store share (design: docs/superpowers/specs/2026-12-14-site-tags-design.md).
 * The SQLite side is lib/site-tags.ts, which a page cannot import.
 *
 * A tag is one of a fixed list, kept per site under the host the counts name (the key the marks and the categories use). Unlike a category, a site has
 * any number of them: a tag says one more thing about a site (what kind of tool it is, when the early-crypto lists first name it, whether it still
 * operates, whether wealthy holders used it), and those overlap. The list is in code and the column is text, so a new tag is one entry here and needs no
 * migration; a stored value that is no longer in the list is not shown.
 */

export type SiteTagGroup = 'kind' | 'era' | 'status' | 'failure' | 'wealth' | 'value'

/**
 * The groups, in the order the Tags menu lists them. A heading says where the claims come from, so a tag is never read as fact the list cannot back:
 * the years are the years a list first names a site, not a verified launch. `derivedOnly` marks a group that is not a section of its own tags but a
 * single toggle over tags that already live under another group (see `tagsOfGroup`): the menu shows its heading alone, with nothing listed under it.
 */
export const SITE_TAG_GROUPS: ReadonlyArray<{ id: SiteTagGroup; label: string; hint: string; derivedOnly?: boolean }> = [
  { id: 'kind', label: 'What it is', hint: 'the crypto tax, portfolio, accounting and data tools of the tool catalogue' },
  { id: 'era', label: 'Early-crypto lists', hint: 'the year a historical list or directory first names the site' },
  { id: 'status', label: 'Status', hint: 'from the Historical Exchange Index and the Bitcoin Wiki lists of defunct sites' },
  { id: 'failure', label: 'Failure', hint: 'from the Historical Exchange Index' },
  { id: 'wealth', label: 'Wealthy-holder use', hint: 'sites a list or a source says wealthy holders, funds or institutions used, by how they were used: trading, storing, mining, investing, lending, spending, following the market, reading' },
  {
    id: 'value',
    label: 'Holds value',
    hint: 'the wealthy-holder tags whose own account can hold a balance (exchanges, OTC desks, custodians, lenders, private banks, securities platforms, luxury and metals dealers, payment rails, mining pools and funds) — not reading, tracking or community sites. No balance column exists, so this says the account CAN hold value, not that it does.',
    derivedOnly: true,
  },
]

/** The tags, in the order the menu lists them (and the order a row shows them). A label is short enough to stand alone on a row. */
export const SITE_TAGS = [
  { id: 'tool_tax', label: 'Crypto tax tool', group: 'kind' },
  { id: 'tool_portfolio', label: 'Portfolio & analytics', group: 'kind' },
  { id: 'tool_accounting', label: 'Accounting & ledgers', group: 'kind' },
  { id: 'tool_payroll', label: 'Payments & payroll', group: 'kind' },
  { id: 'tool_taxinfra', label: 'Tax infrastructure', group: 'kind' },
  { id: 'tool_data', label: 'Data & research', group: 'kind' },
  { id: 'tool_audit', label: 'Audit & attestation', group: 'kind' },
  { id: 'tool_import', label: 'Data import', group: 'kind' },
  { id: 'era_pre2008', label: 'Listed before 2008', group: 'era' },
  { id: 'era_origins', label: 'Listed 2008–09', group: 'era' },
  { id: 'era_pioneer', label: 'Listed 2010–11', group: 'era' },
  { id: 'era_expansion', label: 'Listed 2012–13', group: 'era' },
  { id: 'era_premainstream', label: 'Listed 2014–16', group: 'era' },
  { id: 'era_crossover', label: 'Listed 2017', group: 'era' },
  { id: 'era_unknown', label: 'Listed, year unknown', group: 'era' },
  { id: 'status_operating', label: 'Operating', group: 'status' },
  { id: 'status_closed', label: 'Closed', group: 'status' },
  { id: 'status_changed', label: 'Renamed or acquired', group: 'status' },
  { id: 'failed_hack_or_collapse', label: 'Hacked or collapsed', group: 'failure' },
  { id: 'whale_otc', label: 'OTC & large trades', group: 'wealth' },
  { id: 'whale_custody', label: 'Wallets & custody', group: 'wealth' },
  { id: 'whale_securities', label: 'Early securities', group: 'wealth' },
  { id: 'whale_general', label: 'Investor & finance sites', group: 'wealth' },
  { id: 'whale_trackers', label: 'Trackers & market data', group: 'wealth' },
  { id: 'whale_funds', label: 'Funds & investors', group: 'wealth' },
  { id: 'whale_lending', label: 'Lending against holdings', group: 'wealth' },
  { id: 'whale_private', label: 'Private banks & wealth', group: 'wealth' },
  { id: 'whale_luxury', label: 'Luxury & precious metals', group: 'wealth' },
  { id: 'whale_exchanges', label: 'Trading venues', group: 'wealth' },
  { id: 'whale_mining', label: 'Mining & accumulation', group: 'wealth' },
  { id: 'whale_coins', label: 'Coins & token projects', group: 'wealth' },
  { id: 'whale_spend', label: 'Payments & spending', group: 'wealth' },
  { id: 'whale_community', label: 'Forums, news & learning', group: 'wealth' },
  { id: 'whale_games', label: 'Games & collectibles', group: 'wealth' },
] as const

export type SiteTag = (typeof SITE_TAGS)[number]['id']

export const SITE_TAG_IDS: readonly SiteTag[] = SITE_TAGS.map(t => t.id)

export const isSiteTag = (value: unknown): value is SiteTag => (SITE_TAG_IDS as readonly unknown[]).includes(value)

export const tagLabel = (id: SiteTag): string => SITE_TAGS.find(t => t.id === id)?.label ?? id

export const tagGroup = (id: SiteTag): SiteTagGroup => SITE_TAGS.find(t => t.id === id)!.group

/** The wealth tags whose own account can hold a balance, the 'value' group's members (see SITE_TAG_GROUPS): not stored as their own `group`, so a site keeps its real "wealth" group too. */
const VALUE_HOLDING_TAGS: readonly SiteTag[] = [
  'whale_exchanges', 'whale_otc', 'whale_custody', 'whale_lending', 'whale_private', 'whale_securities', 'whale_luxury', 'whale_spend', 'whale_mining', 'whale_funds',
]

export const tagsOfGroup = (group: SiteTagGroup): SiteTag[] =>
  group === 'value' ? [...VALUE_HOLDING_TAGS] : SITE_TAGS.filter(t => t.group === group).map(t => t.id)

/** The tags in the list's own order, each once, whatever order a request or a database gave them. Anything that is not a tag is dropped. */
export function orderedTags(values: Iterable<unknown>): SiteTag[] {
  const wanted = new Set(values)
  return SITE_TAG_IDS.filter(id => wanted.has(id))
}

/**
 * What the Tags menu can narrow the list by: one tag (the site has it), or a whole group (the site has at least one tag of that group), written
 * `group:wealth` in a request like the category list's `group:crypto`. Several choices all have to hold, so "any wealthy-holder tag" and "Closed" together
 * give the closed sites that wealthy holders used.
 */
export type TagFilterItem = SiteTag | `group:${SiteTagGroup}`

export const groupFilter = (group: SiteTagGroup): TagFilterItem => `group:${group}`

export const isGroupFilter = (item: TagFilterItem): item is `group:${SiteTagGroup}` => item.startsWith('group:')

/** The group a group filter stands for. */
export const groupOfFilter = (item: `group:${SiteTagGroup}`): SiteTagGroup => item.slice('group:'.length) as SiteTagGroup

const isGroupId = (value: unknown): value is SiteTagGroup => SITE_TAG_GROUPS.some(g => g.id === value)

/** The filter items in the order a request writes them: the groups in the menu's order, then the tags in the list's. Anything that is neither is dropped, and each item stays once. */
export function orderedTagFilters(values: Iterable<unknown>): TagFilterItem[] {
  const wanted = new Set(values)
  return [...SITE_TAG_GROUPS.map(g => groupFilter(g.id)).filter(item => wanted.has(item)), ...SITE_TAG_IDS.filter(id => wanted.has(id))]
}

/** The tags and groups a list request asks for, from a comma-separated parameter (`tags=group:wealth,status_closed`): the ones it knows, in a fixed order. */
export function tagsFromParam(value: string | null | undefined): TagFilterItem[] {
  if (!value) return []
  return orderedTagFilters(value.split(',').map(part => part.trim()).filter(part => isSiteTag(part) || (part.startsWith('group:') && isGroupId(part.slice('group:'.length)))))
}

/** The parameter for a set of filter items; empty for none, so the list request carries nothing when nothing is chosen. */
export const tagsToParam = (items: readonly TagFilterItem[]): string => orderedTagFilters(items).join(',')

/** What a filter item is called where it is named (the bar above the list). A derived group (SITE_TAG_GROUPS) is one toggle, not a choice among several, so it is named alone, with no "any". */
export function tagFilterLabel(item: TagFilterItem): string {
  if (!isGroupFilter(item)) return `Tag: ${tagLabel(item)}`
  const group = SITE_TAG_GROUPS.find(g => g.id === groupOfFilter(item))!
  return group.derivedOnly ? group.label : `${group.label}: any`
}

/** The number each tag shows in the menu: how many sites the list holds that have it (see listSites). */
export type TagCounts = Record<SiteTag, number>

export function emptyTagCounts(): TagCounts {
  return Object.fromEntries(SITE_TAG_IDS.map(id => [id, 0])) as TagCounts
}

/** The number each group heading shows in the menu: how many sites of the list have at least one tag of the group. */
export type TagGroupCounts = Record<SiteTagGroup, number>

export function emptyTagGroupCounts(): TagGroupCounts {
  return Object.fromEntries(SITE_TAG_GROUPS.map(g => [g.id, 0])) as TagGroupCounts
}

/** The chips a row shows before "+N more": enough to read, few enough that a row stays one tidy line under the site's name. */
export const TAGS_SHOWN_ON_ROW = 2

/** The question a bulk tag change asks, in a sentence with the number: the sites are counted, never listed. */
export function tagBulkSentence(count: number, tag: SiteTag, adding: boolean): string {
  const sites = `${count.toLocaleString('en-US')} site${count === 1 ? '' : 's'}`
  return adding ? `Add “${tagLabel(tag)}” to ${sites}?` : `Take “${tagLabel(tag)}” off ${sites}?`
}
