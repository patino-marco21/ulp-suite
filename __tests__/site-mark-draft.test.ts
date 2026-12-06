import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { NOTE_AUTOSAVE_MS, createMarkDraft } from '@/lib/site-mark-draft'
import type { SiteMarkPatch } from '@/lib/site-marks-input'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function draftWith(note: string | null = null) {
  const sent: SiteMarkPatch[] = []
  const draft = createMarkDraft({ send: patch => sent.push(patch) })
  draft.open(note)
  return { draft, sent }
}

describe('the note box saves by itself', () => {
  test('a note is sent a second after the last key, once, however many keys there were', () => {
    const { draft, sent } = draftWith()
    draft.edit('l')
    vi.advanceTimersByTime(600)
    draft.edit('lo')
    vi.advanceTimersByTime(600)
    draft.edit('login is behind a captcha')
    expect(sent).toEqual([])
    vi.advanceTimersByTime(NOTE_AUTOSAVE_MS - 1)
    expect(sent).toEqual([])
    vi.advanceTimersByTime(1)
    expect(sent).toEqual([{ note: 'login is behind a captcha' }])
    vi.advanceTimersByTime(10_000)
    expect(sent).toHaveLength(1)
  })

  test('closing the menu sends what was typed at once, and the timer does not send it a second time', () => {
    const { draft, sent } = draftWith()
    draft.edit('half a thought')
    draft.flush()
    expect(sent).toEqual([{ note: 'half a thought' }])
    vi.advanceTimersByTime(5_000)
    expect(sent).toHaveLength(1)
  })

  test('nothing is sent when the note is what was stored: a click in and out of the box, or a space at the end', () => {
    const { draft, sent } = draftWith('already stored')
    draft.flush()
    draft.edit('already stored  ')
    draft.flush()
    draft.edit('already stored')
    vi.advanceTimersByTime(5_000)
    expect(sent).toEqual([])
  })

  test('a note taken back to what was stored sends nothing, and one taken to empty sends the empty note (the server clears it)', () => {
    const { draft, sent } = draftWith('keep me')
    draft.edit('keep me and more')
    draft.edit('keep me')
    vi.advanceTimersByTime(2_000)
    expect(sent).toEqual([])
    draft.edit('')
    vi.advanceTimersByTime(NOTE_AUTOSAVE_MS)
    expect(sent).toEqual([{ note: '' }])
  })

  test('what was sent counts as stored: the same text is not sent again, a different one is', () => {
    const { draft, sent } = draftWith()
    draft.edit('one')
    draft.flush()
    draft.edit('one')
    draft.flush()
    draft.edit('two')
    draft.flush()
    expect(sent).toEqual([{ note: 'one' }, { note: 'two' }])
  })
})

describe('a status pressed with a note typed', () => {
  test('take() hands over the note so it goes in the status\'s own request, and the timer that would have sent it again is gone', () => {
    const { draft, sent } = draftWith()
    draft.edit('typed just before the click')
    expect(draft.take()).toBe('typed just before the click')
    vi.advanceTimersByTime(5_000)
    draft.flush()
    expect(sent).toEqual([])
  })

  test('take() is null when the note did not change, so a status press carries the status alone', () => {
    const { draft } = draftWith('stored')
    expect(draft.take()).toBeNull()
    draft.edit('stored ')
    expect(draft.take()).toBeNull()
  })

  test('take() of a note that was emptied is the empty text, not null: the change must reach the server', () => {
    const { draft } = draftWith('stored')
    draft.edit('')
    expect(draft.take()).toBe('')
  })
})

describe('opening again', () => {
  test('starts from the mark\'s note, forgets an old timer, and reads the text it was given', () => {
    const { draft, sent } = draftWith()
    draft.edit('left over')
    draft.open('the stored note')
    expect(draft.text).toBe('the stored note')
    vi.advanceTimersByTime(5_000)
    expect(sent).toEqual([])
  })

  test('stop() drops a timer without sending', () => {
    const { draft, sent } = draftWith()
    draft.edit('abandoned')
    draft.stop()
    vi.advanceTimersByTime(5_000)
    expect(sent).toEqual([])
  })
})
