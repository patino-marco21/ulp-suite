import { describe, test, expect } from 'vitest'
import {
  groupFilter, groupOfFilter, isGroupFilter, tagFilterLabel, emptyTagGroupCounts,
  SITE_TAGS, SITE_TAG_GROUPS, SITE_TAG_IDS, TAGS_SHOWN_ON_ROW, emptyTagCounts, isSiteTag, orderedTags, tagBulkSentence, tagGroup, tagLabel, tagsFromParam, tagsOfGroup, tagsToParam,
} from '@/lib/site-tags-input'

describe('the tag list', () => {
  test('has 34 tags, each id once, each in a group that exists, and every group has one', () => {
    expect(SITE_TAGS).toHaveLength(34)
    expect(new Set(SITE_TAG_IDS).size).toBe(34)
    const groups = SITE_TAG_GROUPS.map(g => g.id)
    for (const tag of SITE_TAGS) expect(groups, tag.id).toContain(tag.group)
    for (const g of groups) expect(tagsOfGroup(g).length, g).toBeGreaterThan(0)
  })

  test('has labels that fit a chip on a laptop row (at most 24 characters) and say what they are', () => {
    for (const { id, label } of SITE_TAGS) {
      expect(label.length, id).toBeLessThanOrEqual(24)
      expect(label.trim(), id).toBe(label)
    }
    expect(new Set(SITE_TAGS.map(t => t.label)).size).toBe(SITE_TAGS.length)
  })

  test('ids are plain words (they are stored and sent in a comma-separated parameter)', () => {
    for (const id of SITE_TAG_IDS) expect(id).toMatch(/^[a-z0-9_]+$/)
  })

  test('isSiteTag, tagLabel and tagGroup read the list', () => {
    expect(isSiteTag('status_closed')).toBe(true)
    expect(isSiteTag('nonsense')).toBe(false)
    expect(isSiteTag(null)).toBe(false)
    expect(tagLabel('status_closed')).toBe('Closed')
    expect(tagGroup('whale_otc')).toBe('wealth')
  })
})

describe('tags in a request', () => {
  test('orderedTags keeps the known ones, once each, in the list order', () => {
    expect(orderedTags(['status_closed', 'x', 'tool_tax', 'status_closed'])).toEqual(['tool_tax', 'status_closed'])
    expect(orderedTags([])).toEqual([])
  })

  test('tagsFromParam reads a comma-separated parameter and ignores what it does not know', () => {
    expect(tagsFromParam('era_pioneer, status_closed ,nonsense')).toEqual(['era_pioneer', 'status_closed'])
    expect(tagsFromParam('')).toEqual([])
    expect(tagsFromParam(null)).toEqual([])
    expect(tagsFromParam(undefined)).toEqual([])
  })

  test('tagsToParam writes what tagsFromParam reads', () => {
    const tags = ['whale_otc', 'tool_tax'] as const
    expect(tagsFromParam(tagsToParam(tags))).toEqual(['tool_tax', 'whale_otc'])
    expect(tagsToParam([])).toBe('')
  })

  test('every tag has a count slot, all zero to start', () => {
    const counts = emptyTagCounts()
    expect(Object.keys(counts)).toHaveLength(34)
    expect(Object.values(counts).every(n => n === 0)).toBe(true)
  })
})

describe('group filters in a request', () => {
  test('a group is written group:<id>; known groups are read, unknown ones dropped', () => {
    expect(groupFilter('wealth')).toBe('group:wealth')
    expect(isGroupFilter('group:wealth')).toBe(true)
    expect(isGroupFilter('status_closed')).toBe(false)
    expect(groupOfFilter('group:era')).toBe('era')
    expect(tagsFromParam('group:wealth,group:nonsense,group:')).toEqual(['group:wealth'])
  })

  test('the groups come first in the menu order, then the tags in the list order, each once', () => {
    expect(tagsFromParam('status_closed,group:wealth,tool_tax,group:kind,group:wealth')).toEqual(['group:kind', 'group:wealth', 'tool_tax', 'status_closed'])
    expect(tagsToParam(['status_closed', 'group:wealth'])).toBe('group:wealth,status_closed')
    expect(tagsFromParam(tagsToParam(['status_closed', 'group:wealth']))).toEqual(['group:wealth', 'status_closed'])
  })

  test('a group is named for the bar above the list, a tag as before', () => {
    expect(tagFilterLabel('group:wealth')).toBe('Wealthy-holder use: any')
    expect(tagFilterLabel('status_closed')).toBe('Tag: Closed')
  })

  test('a derived group (one toggle, not a choice among several) is named alone, with no "any"', () => {
    expect(tagFilterLabel('group:value')).toBe('Holds value')
  })

  test('every group has a count slot, all zero to start', () => {
    expect(Object.keys(emptyTagGroupCounts()).sort()).toEqual(['era', 'failure', 'kind', 'status', 'value', 'wealth'])
  })
})

describe('the derived "Holds value" group', () => {
  test('is the ten wealthy-holder tags whose own account can hold a balance, not stored as a tag of their own', () => {
    expect(tagsOfGroup('value')).toEqual([
      'whale_exchanges', 'whale_otc', 'whale_custody', 'whale_lending', 'whale_private', 'whale_securities', 'whale_luxury', 'whale_spend', 'whale_mining', 'whale_funds',
    ])
    expect(isSiteTag('value')).toBe(false)
    for (const tag of tagsOfGroup('value')) expect(tagGroup(tag)).toBe('wealth')
  })

  test('is listed in SITE_TAG_GROUPS as derived-only, after "wealth"', () => {
    const ids = SITE_TAG_GROUPS.map(g => g.id)
    expect(ids.indexOf('value')).toBe(ids.indexOf('wealth') + 1)
    expect(SITE_TAG_GROUPS.find(g => g.id === 'value')!.derivedOnly).toBe(true)
    expect(SITE_TAG_GROUPS.filter(g => g.derivedOnly).map(g => g.id)).toEqual(['value'])
  })

  test('group:value is read and written like any other group filter', () => {
    expect(groupFilter('value')).toBe('group:value')
    expect(isGroupFilter('group:value')).toBe(true)
    expect(groupOfFilter('group:value')).toBe('value')
    expect(tagsFromParam('group:value')).toEqual(['group:value'])
  })
})

describe('what a row shows and what a bulk change asks', () => {
  test('a row shows two tags before "+N"', () => {
    expect(TAGS_SHOWN_ON_ROW).toBe(2)
  })
  test('the bulk sentence names the tag and counts the sites', () => {
    expect(tagBulkSentence(1, 'status_closed', true)).toBe('Add “Closed” to 1 site?')
    expect(tagBulkSentence(1200, 'status_closed', false)).toBe('Take “Closed” off 1,200 sites?')
  })
})
