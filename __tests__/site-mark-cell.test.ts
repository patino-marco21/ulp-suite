import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, test, expect, vi, afterEach } from 'vitest'
import { MARK_CELL, MarkIcon, MarkNoteAction, STATUS_STYLE, SiteMarkCell, SiteMarkMenu, SiteNoteLine } from '@/components/site-mark-cell'
import { SiteMarkFilter } from '@/components/site-mark-filter'
import type { SiteMark } from '@/lib/site-marks-input'

const source = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8')
const mark = (status: SiteMark['status'], note: string | null = null, by: string | null = 'a@example.test', at: string | null = '2026-10-29 10:00:00'): SiteMark => ({
  status, note, updated_by: by, updated_at: at,
})

afterEach(() => vi.useRealTimers())

const cell = (props: Partial<ComponentProps<typeof SiteMarkCell>> = {}) =>
  renderToStaticMarkup(createElement(SiteMarkCell, { host: 'corp.example', mark: null, availability: 'ready', onChange: () => {}, ...props }))

describe('SiteMarkCell — what a row shows before anything is clicked', () => {
  test('while the marks load it is a pulsing dot that cannot be clicked, and it does not say "No mark"', () => {
    const out = cell({ availability: 'loading' })
    expect(out).toContain('role="status"')
    expect(out).toContain('aria-label="Loading the mark"')
    expect(out).toContain('animate-pulse')
    expect(out).not.toContain('<button')
    expect(out).not.toContain('No mark')
  })

  test('when the marks could not be loaded it is a warning that cannot be clicked, and it does not say "No mark"', () => {
    const out = cell({ availability: 'failed' })
    expect(out).toContain('title="Marks could not be loaded"')
    expect(out).toContain('aria-label="Marks could not be loaded"')
    expect(out).not.toContain('<button')
    expect(out).not.toContain('No mark')
  })

  test('a site with no mark is a dashed "Mark" pill that is always on screen (a little faint) and full on row hover, on focus and while its menu is open', () => {
    const out = cell()
    expect(out).toContain('<button')
    expect(out).toContain('aria-label="Mark for corp.example: No mark"')
    expect(out).toContain('title="No mark"')
    expect(out).toContain('aria-haspopup="dialog"')
    expect(out).toContain('border-dashed')
    expect(out).toContain('>Mark</span>')
    for (const visible of ['opacity-70', 'hover:opacity-100', 'group-hover/row:opacity-100', 'focus-visible:opacity-100', 'data-[state=open]:opacity-100']) {
      expect(out).toContain(visible)
    }
    // it used to be invisible until the row was hovered: nothing to find, nothing to click
    expect(out).not.toContain('opacity-0')
    expect(out).not.toContain('bg-primary')
  })

  test('each status is a tinted pill with its word, its own shape and its own colour, and is not faint', () => {
    const done = cell({ mark: mark('done') })
    const skip = cell({ mark: mark('skip') })
    const todo = cell({ mark: mark('todo') })
    expect(done).toContain('>Done</span>')
    expect(done).toContain(STATUS_STYLE.done.pill)
    expect(done).toContain('aria-label="Mark for corp.example: Done"')
    expect(skip).toContain('>Skip</span>')
    expect(skip).toContain(STATUS_STYLE.skip.pill)
    expect(skip).toContain('aria-label="Mark for corp.example: Skip"')
    expect(todo).toContain('>To look at</span>')
    expect(todo).toContain(STATUS_STYLE.todo.pill)
    expect(todo).toContain('fill-current')
    expect(todo).toContain('aria-label="Mark for corp.example: To look at"')
    for (const out of [done, skip, todo]) expect(out).not.toContain('opacity-0')
    expect(done).toContain('bg-green-500/15')
    expect(skip).toContain('bg-red-500/15')
    expect(todo).toContain('bg-blue-500/15')
    // three different shapes, not only three colours
    const shapes = [done, skip, todo].map(out => /lucide lucide-([a-z-]+)/.exec(out)?.[1])
    expect(new Set(shapes).size).toBe(3)
  })

  test('the word is hidden below the sm width (the icon, the tooltip and the accessible name keep it) and shown from there on', () => {
    expect(cell({ mark: mark('skip') })).toContain('<span class="hidden sm:inline">Skip</span>')
    expect(cell()).toContain('<span class="hidden sm:inline">Mark</span>')
  })

  test('a note without a status is still the dashed "Mark" pill: the note is under the name, and the chips count the site as "No mark"', () => {
    const noteOnly = cell({ mark: mark(null, 'behind a captcha') })
    expect(noteOnly).toContain('>Mark</span>')
    expect(noteOnly).toContain('border-dashed')
    expect(noteOnly).not.toContain('>Note</span>')
    expect(noteOnly).toContain('aria-label="Mark for corp.example: No mark, has a note"')
    expect(noteOnly).toContain('behind a captcha')
  })

  test('a note no longer puts a dot on the pill: the row shows the note itself', () => {
    expect(cell({ mark: mark('done', 'x') })).not.toContain('bg-primary')
    expect(cell({ mark: mark('done', 'x') })).toContain('aria-label="Mark for corp.example: Done, has a note"')
  })

  test('the menu is not in the markup until it is opened', () => {
    const out = cell({ mark: mark('done', 'x') })
    expect(out).not.toContain('Why, or what you found')
    expect(out).not.toContain('Saved as you type')
  })

  test('every state is as wide as the header above it, so the columns line up: an icon wide below sm, a pill wide from there on', () => {
    expect(MARK_CELL).toContain('w-12')
    expect(MARK_CELL).toContain('sm:w-28')
    for (const availability of ['loading', 'ready', 'failed'] as const) expect(cell({ availability })).toContain(MARK_CELL)
  })

  test('its clicks stop at the cell: the menu is in a portal, whose clicks React would bubble to the row and open its detail', () => {
    expect(source('components/site-mark-cell.tsx')).toContain('onClick={event => event.stopPropagation()}')
  })
})

describe('STATUS_STYLE', () => {
  test('each status has a tint for its pill, a bar for the edge of its row and a look for its chosen button, all different from the other statuses', () => {
    for (const part of ['pill', 'edge', 'chosen'] as const) {
      const values = (['done', 'skip', 'todo'] as const).map(status => STATUS_STYLE[status][part])
      expect(values.every(v => v.length > 0)).toBe(true)
      expect(new Set(values).size).toBe(3)
    }
  })

  test('every tint works on a dark page as well', () => {
    for (const status of ['done', 'skip', 'todo'] as const) expect(STATUS_STYLE[status].pill).toContain('dark:')
  })
})

describe('MarkIcon', () => {
  test('no status is a dashed circle, in the muted colour', () => {
    const out = renderToStaticMarkup(createElement(MarkIcon, { status: null }))
    expect(out).toContain('lucide-circle-dashed')
    expect(out).toContain('text-muted-foreground')
  })
})

const menu = (props: Partial<ComponentProps<typeof SiteMarkMenu>> = {}) =>
  renderToStaticMarkup(createElement(SiteMarkMenu, {
    host: 'corp.example', mark: null, draft: '', saveState: 'idle', onDraftChange: () => {}, onChoose: () => {}, onNoteKeyDown: () => {}, onRetry: () => {}, onClose: () => {}, ...props,
  }))

describe('SiteMarkMenu — what the cell opens', () => {
  test('three statuses in a row, Done, Skip, To look at, each a button with its word; there is no "No mark" button (the chosen one, pressed again, clears)', () => {
    const out = menu()
    const labels = ['Done', 'Skip', 'To look at'].map(label => out.indexOf(`</svg>${label}</button>`))
    expect(labels.every(i => i > 0)).toBe(true)
    expect([...labels].sort((a, b) => a - b)).toEqual(labels)
    expect(out).toContain('grid-cols-3')
    expect(out).not.toContain('>No mark<')
    expect(out).not.toContain('Clear')
  })

  test('the current status is the pressed one; with no status none is, and a note alone is not one', () => {
    const pressed = (out: string) => [...out.matchAll(/aria-pressed="true"[^>]*>(?:<svg[^>]*>.*?<\/svg>)?([^<]+)</g)].map(m => m[1])
    expect(pressed(menu())).toEqual([])
    expect(pressed(menu({ mark: mark('skip') }))).toEqual(['Skip'])
    expect(pressed(menu({ mark: mark(null, 'a note only') }))).toEqual([])
  })

  test('says how to take a status off, only when there is one', () => {
    expect(menu({ mark: mark('done') })).toContain('Press Done again to take the mark off.')
    expect(menu({ mark: mark('todo') })).toContain('Press To look at again to take the mark off.')
    expect(menu()).not.toContain('again to take the mark off')
  })

  test('a status button saves and does not close: the menu stays for the note', () => {
    const editor = source('components/site-mark-cell.tsx')
    const choose = editor.slice(editor.indexOf('const choose = '), editor.indexOf('const close = '))
    expect(choose).toContain('send(')
    expect(choose).not.toContain('setOpen')
    expect(choose).not.toContain('close()')
  })

  test('has a note box of at most 500 characters, labelled, with the text of the draft, in a readable size', () => {
    const out = menu({ draft: 'looked at the login page' })
    expect(out).toContain('maxLength="500"')
    expect(out).toContain('>Note</label>')
    expect(out).toContain('>looked at the login page</textarea>')
    expect(out).toContain('text-sm')
    expect(out).toContain('min-h-[6.5rem]')
  })

  test('nothing in the menu is smaller than 11 px', () => {
    expect(source('components/site-mark-cell.tsx')).not.toMatch(/text-\[(8|9|10)px\]/)
  })

  test('shows the counter from 400 characters on, not before', () => {
    expect(menu({ draft: 'x'.repeat(399) })).not.toContain('/ 500')
    expect(menu({ draft: 'x'.repeat(400) })).toContain('400 / 500')
    expect(menu({ draft: 'x'.repeat(500) })).toContain('500 / 500')
  })

  test('says whether it is saved: it saves by itself, then Saving, Saved, or Not saved with Try again', () => {
    expect(menu({ saveState: 'idle' })).toContain('Saved as you type')
    expect(menu({ saveState: 'saving' })).toContain('Saving…')
    expect(menu({ saveState: 'saved' })).toContain('>Saved<')
    const failed = menu({ saveState: 'failed' })
    expect(failed).toContain('Not saved')
    expect(failed).toContain('Try again')
    expect(failed).toContain('role="alert"')
    expect(menu({ saveState: 'saved' })).not.toContain('Try again')
  })

  test('has a Close button, with its key', () => {
    const out = menu()
    expect(out).toContain('>Close<')
    expect(out).toContain('Ctrl+Enter')
  })

  test('says who set the mark and when, once the server has said so', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-29T12:00:00Z'))
    expect(menu({ mark: mark('done') })).toContain('Set by a@example.test, 2 hours ago')
    vi.setSystemTime(new Date('2026-10-29T10:00:20Z'))
    expect(menu({ mark: mark('done') })).toContain('Set by a@example.test, just now')
    expect(menu({ mark: mark('done', null, null, null) })).not.toContain('Set by')
    expect(menu()).not.toContain('Set by')
  })

  test('names the site it is for, with a link that opens it in another tab', () => {
    const out = menu({ host: 'app.corp.example' })
    expect(out).toContain('title="app.corp.example"')
    expect(out).toContain('href="https://app.corp.example/"')
    expect(out).toContain('target="_blank"')
    expect(out).toContain('Open site')
  })

  test('the status that is on is tinted in its own colour', () => {
    const chosen = (out: string) => /<button[^>]*aria-pressed="true"[^>]*class="([^"]*)"|<button[^>]*class="([^"]*)"[^>]*aria-pressed="true"/.exec(out)
    const classOf = (out: string) => { const m = chosen(out); return m ? (m[1] ?? m[2]) : '' }
    expect(classOf(menu({ mark: mark('skip') }))).toContain(STATUS_STYLE.skip.chosen)
    expect(classOf(menu({ mark: mark('done') }))).toContain(STATUS_STYLE.done.chosen)
    expect(classOf(menu({ mark: mark('todo') }))).toContain(STATUS_STYLE.todo.chosen)
  })
})

describe('the editor — closing, focus and the row it sits in', () => {
  const editor = source('components/site-mark-cell.tsx')

  test('the caret goes to the end of the note when the menu opens, so a comment can be typed at once', () => {
    expect(editor).toContain('onOpenAutoFocus')
    expect(editor).toContain('box.setSelectionRange(box.value.length, box.value.length)')
  })

  test('every way of closing saves the note first (Esc, a click away, Close, Ctrl+Enter), and so does a row taken away while it is open', () => {
    const open = editor.slice(editor.indexOf('const handleOpenChange'), editor.indexOf('const choose = '))
    expect(open).toContain('note.flush()')
    expect(editor).toContain('if (openRef.current) note.flush()')
    expect(editor).toContain('const close = () => handleOpenChange(false)')
  })

  test('its clicks stop at the editor: the menu is in a portal, whose clicks React would bubble to the row and open its detail', () => {
    expect(editor).toContain('onClick={event => event.stopPropagation()}')
  })
})

describe('SiteNoteLine — the note under a site\'s name', () => {
  const line = (props: Partial<ComponentProps<typeof SiteNoteLine>> = {}) =>
    renderToStaticMarkup(createElement(SiteNoteLine, { host: 'corp.example', mark: mark('done', 'behind a captcha'), onChange: () => {}, ...props }))

  test('is a button that opens the editor on the note, named for the site, with the note as its text', () => {
    const out = line()
    expect(out).toContain('<button')
    expect(out).toContain('aria-haspopup="dialog"')
    expect(out).toContain('aria-label="Edit the note of corp.example"')
    expect(out).toContain('title="Edit the note"')
    expect(out).toContain('behind a captcha')
  })

  test('shows one line of the note, or two where the row has room', () => {
    expect(line()).toContain('line-clamp-1')
    expect(line({ lines: 2 })).toContain('line-clamp-2')
  })

  test('is nothing when there is no note', () => {
    expect(line({ mark: null })).toBe('')
    expect(line({ mark: mark('done') })).toBe('')
  })
})

describe('MarkNoteAction — the button of an opened row', () => {
  const action = (m: SiteMark | null) =>
    renderToStaticMarkup(createElement(MarkNoteAction, { host: 'corp.example', mark: m, onChange: () => {} }))

  test('adds a note when there is none, and edits the one there is', () => {
    expect(action(null)).toContain('Add a note')
    expect(action(mark('done'))).toContain('Add a note')
    expect(action(mark('done', 'x'))).toContain('Edit note')
    expect(action(null)).toContain('aria-haspopup="dialog"')
  })
})

describe('SiteMarkFilter — the chips', () => {
  const counts = { all: 12, done: 3, skip: 2, todo: 1, none: 6 }
  const chips = (props: Partial<ComponentProps<typeof SiteMarkFilter>> = {}) =>
    renderToStaticMarkup(createElement(SiteMarkFilter, { value: 'all', counts, disabled: false, onChange: () => {}, ...props }))

  test('All, Done, Skip, To look at, No mark, each with its count', () => {
    const out = chips()
    const order = ['All', 'Done', 'Skip', 'To look at', 'No mark'].map(label => out.indexOf(label))
    expect(order.every(i => i >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect([...out.matchAll(/tabular-nums text-muted-foreground">(\d+)</g)].map(m => m[1])).toEqual(['12', '3', '2', '1', '6'])
  })

  test('the chip that is on is pressed and outlined, the others are not', () => {
    const out = chips({ value: 'todo' })
    expect(out.match(/aria-pressed="true"/g)).toHaveLength(1)
    expect(out.match(/aria-pressed="false"/g)).toHaveLength(4)
    expect(/aria-pressed="true"[^>]*class="[^"]*border-primary/.test(out) || /class="[^"]*border-primary[^"]*"[^>]*aria-pressed="true"/.test(out)).toBe(true)
  })

  test('until the marks are loaded every chip but All is off', () => {
    const out = chips({ disabled: true })
    expect(out.match(/disabled=""/g)).toHaveLength(4)
    expect(chips().match(/disabled=""/g)).toBeNull()
    const all = /<button[^>]*>(?:(?!<\/button>).)*>All</.exec(out)?.[0] ?? ''
    expect(all).not.toContain('disabled=""')
  })

  test('is a group with a name for assistive tools', () => {
    expect(chips()).toContain('role="group"')
    expect(chips()).toContain('aria-label="Show sites by mark"')
  })
})
