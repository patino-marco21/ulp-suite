import { describe, test, expect, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AddTagButton, RowTags, TagChip, TagFilterBody, TagFilterMenu, TagPickBody, rowTags } from '@/components/tag-menu'
import { SITE_TAGS, emptyTagCounts, emptyTagGroupCounts } from '@/lib/site-tags-input'

const read = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8')

describe('TagChip / RowTags', () => {
  test('a chip has its name and a title that names the group, so a year is not read on its own', () => {
    const out = renderToStaticMarkup(createElement(TagChip, { tag: 'era_expansion' }))
    expect(out).toContain('Listed 2012–13')
    expect(out).toContain('title="Early-crypto lists: Listed 2012–13"')
  })

  test('a chip can be taken off, with a name for a screen reader', () => {
    const out = renderToStaticMarkup(createElement(TagChip, { tag: 'status_closed', onRemove: vi.fn() }))
    expect(out).toContain('aria-label="Take the tag Closed off"')
    expect(renderToStaticMarkup(createElement(TagChip, { tag: 'status_closed' }))).not.toContain('<button')
  })

  test('a row with no tag shows nothing', () => {
    expect(renderToStaticMarkup(createElement(RowTags, { tags: [] }))).toBe('')
  })

  test('a row shows what is scanned for first (failure, status, kind), then "+N"; every tag is in the title', () => {
    expect(rowTags(['era_pioneer', 'tool_tax', 'status_closed', 'failed_hack_or_collapse'])).toEqual({ shown: ['failed_hack_or_collapse', 'status_closed'], more: 2 })
    const out = renderToStaticMarkup(createElement(RowTags, { tags: ['era_pioneer', 'tool_tax', 'status_closed', 'failed_hack_or_collapse'] }))
    expect(out).toContain('Hacked or collapsed')
    expect(out).toContain('Closed')
    expect(out).not.toContain('>Crypto tax tool<')
    expect(out).toContain('+2')
    expect(out).toContain('role="group"')           // an aria-label needs a role to be announced
    expect(out).toContain('Crypto tax tool')       // in the title
    expect(out).toContain('Listed 2010–11')        // in the title
  })

  test('a row with one or two tags shows them all and no "+N"', () => {
    expect(rowTags(['tool_tax', 'status_closed'])).toEqual({ shown: ['status_closed', 'tool_tax'], more: 0 })
    expect(renderToStaticMarkup(createElement(RowTags, { tags: ['tool_tax'] }))).not.toContain('+')
  })
})

describe('the Tags menu', () => {
  const counts = { ...emptyTagCounts(), status_closed: 109, era_pioneer: 77 }
  const groupCounts = { ...emptyTagGroupCounts(), wealth: 1406, status: 179 }
  const body = (selected: Parameters<typeof TagFilterBody>[0]['selected'] = []) =>
    renderToStaticMarkup(createElement(TagFilterBody, { selected, counts, groupCounts, onChange: vi.fn() }))

  test('lists every tag once, under its group, with its number', () => {
    const out = body()
    for (const { label } of SITE_TAGS) expect(out, label).toContain(label.replace(/&/g, '&amp;'))
    for (const heading of ['What it is', 'Early-crypto lists', 'Status', 'Failure', 'Wealthy-holder use']) expect(out).toContain(`aria-label="${heading}"`)
    expect(out).toContain('109')
    expect(out).toContain('77')
    expect((out.match(/role="menuitemcheckbox"/g) ?? []).length).toBe(SITE_TAGS.length + 6) // each tag, and each of the six group headings (five real, plus the derived "Holds value" toggle)
  })

  test('every group heading is a button that chooses the whole group, with its number and a checkbox', () => {
    const out = body()
    for (const heading of ['What it is', 'Early-crypto lists', 'Status', 'Failure', 'Wealthy-holder use']) {
      expect(out, heading).toContain(`aria-label="${heading}: every site with any of its tags"`)
    }
    expect((out.match(/role="menuitemcheckbox"/g) ?? []).length).toBe(SITE_TAGS.length + 6) // every tag and the six group headings
    expect(out).toContain('1,406')   // the Wealthy-holder use heading's own number
    expect(out).toContain('179')
    expect(out).toContain('Click to show every site that has any tag of this group.')
  })

  test('the derived "Holds value" toggle is a heading with no tags listed under it', () => {
    const out = body()
    const headingAt = out.indexOf('aria-label="Holds value: every site with any of its tags"')
    expect(headingAt).toBeGreaterThan(-1)
    // its ten member tags are listed once, under "Wealthy-holder use" (which renders first in the same column), not a second time under this heading
    expect(out.indexOf('>Trading venues<')).toBeLessThan(headingAt)
    expect((out.slice(headingAt).match(/role="menuitemcheckbox"/g) ?? []).length).toBe(0)
  })

  test('a group heading has the same row layout as a tag (a flex row: checkbox, name, number), found only by looking at the page', () => {
    const heading = body().match(/<button[^>]*aria-label="Wealthy-holder use: every site with any of its tags"[^>]*>/)![0]
    expect(heading).toContain('flex w-full items-center gap-2')
    expect(heading).not.toContain('class="group:')
    expect(heading).toContain('uppercase')
  })

  test('a group that is chosen is marked, and is a different choice from its tags', () => {
    const out = body(['group:wealth'])
    expect((out.match(/aria-checked="true"/g) ?? []).length).toBe(1)
    expect(out).toMatch(/aria-checked="true"[^>]*aria-label="Wealthy-holder use: every site with any of its tags"/)
    expect((body(['group:wealth', 'status_closed']).match(/aria-checked="true"/g) ?? []).length).toBe(2)
  })

  test('the add / take-off picker keeps plain headings: a group is not something to add', () => {
    const pickOut = renderToStaticMarkup(createElement(TagPickBody, { title: 'Tag 3 sites', mode: 'add', onMode: vi.fn(), onPick: vi.fn() }))
    expect(pickOut).not.toContain('every site with any of its tags')
    expect(pickOut).not.toContain('menuitemcheckbox')
  })

  test('says that a site must have all the tags picked, and marks the ones that are picked', () => {
    const out = body(['status_closed'])
    expect(out).toContain('Show sites that have all the tags you pick')
    expect((out.match(/aria-checked="true"/g) ?? []).length).toBe(1)
    expect(out).toContain('Clear tags')
    expect(body()).toMatch(/Clear tags/)
  })

  test('the button says how many tags are chosen, and is off until the numbers are there', () => {
    const closed = renderToStaticMarkup(createElement(TagFilterMenu, { selected: ['status_closed', 'tool_tax'], counts, groupCounts, onChange: vi.fn() }))
    expect(closed).toContain('aria-label="Filter by tag: 2 chosen"')
    expect(renderToStaticMarkup(createElement(TagFilterMenu, { selected: [], counts: null, groupCounts: null, onChange: vi.fn(), disabled: true }))).toContain('disabled=""')
  })
})

describe('the tag picker', () => {
  const pick = (props: Partial<Parameters<typeof TagPickBody>[0]> = {}) =>
    renderToStaticMarkup(createElement(TagPickBody, { title: 'Tag 3 sites', mode: 'add', onMode: vi.fn(), onPick: vi.fn(), ...props }))

  test('offers every tag, or only the ones it is given', () => {
    expect((pick().match(/role="menuitem"/g) ?? []).length).toBe(SITE_TAGS.length)
    const some = pick({ offer: ['status_closed', 'tool_tax'] })
    expect((some.match(/role="menuitem"/g) ?? []).length).toBe(2)
    expect(some).toContain('Closed')
    expect(some).not.toContain('Operating')
  })

  test('has Add and Take off only when asked (a selection of sites that may differ)', () => {
    expect(pick()).not.toContain('Take off')
    const both = pick({ allowRemove: true, mode: 'remove' })
    expect(both).toContain('Take off')
    expect(both).toContain('aria-pressed="true"')
  })

  test('the "Add a tag" button passes a popover trigger\'s props on (without that the menu never opens)', () => {
    expect(renderToStaticMarkup(createElement(AddTagButton, { 'data-state': 'closed' } as never))).toContain('data-state="closed"')
    expect(read('components/tag-menu.tsx')).toContain('forwardRef<HTMLButtonElement, AddTagButtonProps>')
  })
})

describe('the Site Directory page — how it uses tags', () => {
  const page = read('app/directory/page.tsx')
  test('asks the server for the tag filter on every load and every reread of the chips, and keeps the tag counts', () => {
    expect(page).toContain('tags: tagFilter')
    expect(page).toContain('setTagChips(json.tag_counts ?? null)')
  })
  test('tells the server the tags of the list when the whole list is the target', () => {
    expect(page).toContain('category: categoryFilter, tags: tagFilter }')
    expect(page).toContain('query: listQuery, expect: total')
  })
  test('the tags and groups chosen are named in the bar above the list and come off with a click', () => {
    expect(page).toContain('label: tagFilterLabel(item)')
    expect(page).toContain('setTagGroupChips(json.tag_group_counts ?? null)')
  })
  test('a tag chosen on one site goes to the server with PUT, and a failed save puts the old tags back', () => {
    expect(page).toContain('sendJson("PUT", { host, add, remove })')
    expect(page).toContain('show(before)')
  })
})
