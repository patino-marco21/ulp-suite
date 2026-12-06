/**
 * The note box of a mark's editor, apart from React so that its timing is tested with fake timers (design: docs/superpowers/specs/2026-12-06-site-mark-editor-design.md).
 *
 * The box saves by itself: a note is sent `delayMs` after the last key, and at once when the menu closes or when a status is pressed (then the note goes in
 * the same request as the status, so what was typed is never lost to a click). A note is sent only when it differs from what was last stored or sent, after
 * the trim the server does (`normalizeNote`), so a click in and out of the box, or a space at the end, sends nothing.
 */
import { normalizeNote, type SiteMarkPatch } from '@/lib/site-marks-input'

export const NOTE_AUTOSAVE_MS = 1000

export interface MarkDraftDeps {
  /** Sends a change. */
  send: (patch: SiteMarkPatch) => void
  delayMs?: number
}

export function createMarkDraft({ send, delayMs = NOTE_AUTOSAVE_MS }: MarkDraftDeps) {
  let draft = ''
  let sent = ''
  let timer: ReturnType<typeof setTimeout> | null = null

  const stop = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  const changed = () => normalizeNote(draft) !== normalizeNote(sent)

  function flush(): void {
    stop()
    if (!changed()) return
    sent = draft
    send({ note: draft })
  }

  return {
    /** The menu opened on a mark whose note is `note`: the box starts with it, and it counts as stored. */
    open(note: string | null): void {
      stop()
      draft = note ?? ''
      sent = draft
    },
    /** A key was typed: the box now reads `text`, and it is sent `delayMs` after the last one. */
    edit(text: string): void {
      draft = text
      stop()
      timer = setTimeout(flush, delayMs)
    },
    /** Sends the note now if it changed (the menu closed, or the row went away). */
    flush,
    /** For a request that carries a status: the note if it changed (and it then counts as sent), else null. */
    take(): string | null {
      stop()
      if (!changed()) return null
      sent = draft
      return draft
    },
    /** Drops the timer without sending: the menu was never opened, or nothing is left to save. */
    stop,
    get text(): string {
      return draft
    },
  }
}

export type MarkDraft = ReturnType<typeof createMarkDraft>
