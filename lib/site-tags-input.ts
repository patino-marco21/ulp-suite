/**
 * Site tags, in the parts the Site Directory page (a client component), its routes and its store share (design: docs/superpowers/specs/2026-12-14-site-tags-design.md).
 * The SQLite side is lib/site-tags.ts, which a page cannot import.
 *
 * A tag is one of a fixed list, kept per site under the host the counts name (the key the marks and the categories use). Unlike a category, a site has
 * any number of them: a tag says one more thing about a site (what kind of tool it is, when the early-crypto lists first name it, whether it still
 * operates, whether wealthy holders used it), and those overlap. The list is in code and the column is text, so a new tag is one entry here and needs no
 * migration; a stored value that is no longer in the list is not shown.
 */

export type SiteTagGroup = 'kind' | 'era' | 'status' | 'failure' | 'wealth'

/**
 * The groups, in the order the Tags menu lists them. A heading says where the claims come from, so a tag is never read as fact the list cannot back:
 * the years are the years a list first names a site, not a verified launch.
 */
export const SITE_TAG_GROUPS: ReadonlyArray<{ id: SiteTagGroup; label: string; hint: string }> = [
  { id: 'kind', label: 'What it is', hint: 'the crypto tax, portfolio, accounting and data tools of the tool catalogue' },
  { id: 'era', label: 'Early-crypto lists', hint: 'the year a historical list or directory first names the site' },
  { id: 'status', label: 'Status', hint: 'from the Historical Exchange Index and the Bitcoin Wiki lists of defunct sites' },
  { id: 'failure', label: 'Failure', hint: 'from the Historical Exchange Index' },
  { id: 'wealth', label: 'Wealthy-holder use', hint: 'sites a list or a source says wealthy holders, funds or institutions used, by how they were used: trading, storing, mining, investing, lending, spending, following the market, reading' },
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
  { id: 'whale_general', label: 'Investor & general sites', group: 'wealth' },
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
  { id: 'whale_listed', label: 'Listed as used (other)', group: 'wealth' },
] as const

export type SiteTag = (typeof SITE_TAGS)[number]['id']

export const SITE_TAG_IDS: readonly SiteTag[] = SITE_TAGS.map(t => t.id)

export const isSiteTag = (value: unknown): value is SiteTag => (SITE_TAG_IDS as readonly unknown[]).includes(value)

export const tagLabel = (id: SiteTag): string => SITE_TAGS.find(t => t.id === id)?.label ?? id

export const tagGroup = (id: SiteTag): SiteTagGroup => SITE_TAGS.find(t => t.id === id)!.group

export const tagsOfGroup = (group: SiteTagGroup): SiteTag[] => SITE_TAGS.filter(t => t.group === group).map(t => t.id)

/** The tags in the list's own order, each once, whatever order a request or a database gave them. Anything that is not a tag is dropped. */
export function orderedTags(values: Iterable<unknown>): SiteTag[] {
  const wanted = new Set(values)
  return SITE_TAG_IDS.filter(id => wanted.has(id))
}

/** The tags a list request asks for, from a comma-separated parameter (`tags=status_closed,era_pioneer`): the ones it knows, in the list's order. */
export function tagsFromParam(value: string | null | undefined): SiteTag[] {
  if (!value) return []
  return orderedTags(value.split(',').map(part => part.trim()))
}

/** The parameter for a set of tags; empty for none, so the list request carries nothing when no tag is chosen. */
export const tagsToParam = (tags: readonly SiteTag[]): string => orderedTags(tags).join(',')

/** The number each tag shows in the menu: how many sites the list holds that have it (see listSites). */
export type TagCounts = Record<SiteTag, number>

export function emptyTagCounts(): TagCounts {
  return Object.fromEntries(SITE_TAG_IDS.map(id => [id, 0])) as TagCounts
}

/** The chips a row shows before "+N more": enough to read, few enough that a row stays one tidy line under the site's name. */
export const TAGS_SHOWN_ON_ROW = 2

/** The question a bulk tag change asks, in a sentence with the number: the sites are counted, never listed. */
export function tagBulkSentence(count: number, tag: SiteTag, adding: boolean): string {
  const sites = `${count.toLocaleString('en-US')} site${count === 1 ? '' : 's'}`
  return adding ? `Add “${tagLabel(tag)}” to ${sites}?` : `Take “${tagLabel(tag)}” off ${sites}?`
}
