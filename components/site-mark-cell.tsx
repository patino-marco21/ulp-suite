"use client"

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement, type RefObject } from "react"
import { AlertTriangle, Check, Circle, CircleCheck, CircleDashed, CircleX, Loader2, MessageSquare, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { SiteLink } from "@/components/site-link"
import { Textarea } from "@/components/ui/textarea"
import { formatRelativeTimeInline } from "@/lib/format-relative-time"
import { NOTE_AUTOSAVE_MS, createMarkDraft } from "@/lib/site-mark-draft"
import {
  SITE_MARK_LABELS, SITE_MARK_NOTE_MAX, SITE_MARK_STATUSES, markAriaLabel, markTitle,
  type SiteMark, type SiteMarkPatch, type SiteMarkStatus,
} from "@/lib/site-marks-input"

/**
 * The cell's box: one width for the header, the loading and failed states and the cell itself, so the columns line up. Wide enough for the pill with its
 * word from the sm width on; below it the pill is its icon alone.
 */
export const MARK_CELL = "w-12 sm:w-28 shrink-0 flex items-center justify-start"

/**
 * How each status looks wherever it is shown (design: docs/superpowers/specs/2026-11-21-mark-display-and-open-link-design.md): `pill` tints the cell's
 * pill, `edge` is the bar on the left of its row, `chosen` marks the button that is on in the editor. Every tint works on a light and a dark page.
 */
export const STATUS_STYLE: Record<SiteMarkStatus, { pill: string; edge: string; chosen: string }> = {
  done: { pill: "bg-green-500/15 text-green-700 dark:text-green-300", edge: "bg-green-500/70", chosen: "border-green-600/60 bg-green-500/15" },
  skip: { pill: "bg-red-500/15 text-red-700 dark:text-red-300", edge: "bg-red-500/70", chosen: "border-red-600/60 bg-red-500/15" },
  todo: { pill: "bg-blue-500/15 text-blue-700 dark:text-blue-300", edge: "bg-blue-500/70", chosen: "border-blue-600/60 bg-blue-500/15" },
}

/** The note box shows its counter from here to the limit. */
const COUNTER_FROM = SITE_MARK_NOTE_MAX - 100

/** The icon of a status. Shape tells the statuses apart as well as colour; no status is a faint dashed circle. */
export function MarkIcon({ status, className = "h-4 w-4" }: { status: SiteMarkStatus | null; className?: string }) {
  if (status === "done") return <CircleCheck className={`${className} text-green-600 dark:text-green-400`} aria-hidden />
  if (status === "skip") return <CircleX className={`${className} text-red-600 dark:text-red-400`} aria-hidden />
  if (status === "todo") return <Circle className={`${className} fill-current text-blue-600 dark:text-blue-400`} aria-hidden />
  return <CircleDashed className={`${className} text-muted-foreground`} aria-hidden />
}

/**
 * What a page does with a change: it sends it, and answers true when the server stored it and false when it did not (the page then shows its own
 * message). A page that cannot tell returns nothing, and the menu takes that as saved.
 */
export type MarkSaver = (patch: SiteMarkPatch) => Promise<boolean> | void

/** Where the last change of the menu stands: nothing sent yet, on its way, stored, or not stored. */
export type SaveState = "idle" | "saving" | "saved" | "failed"

interface SaveLineProps {
  state: SaveState
  onRetry: () => void
}

/** The line under the note: the menu saves by itself, and says so, and says when it did not. */
function SaveLine({ state, onRetry }: SaveLineProps) {
  if (state === "failed") {
    return (
      <p className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400" role="alert">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />Not saved
        <button type="button" onClick={onRetry} className="rounded-sm font-medium underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Try again</button>
      </p>
    )
  }
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
      {state === "saving" && <><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />Saving…</>}
      {state === "saved" && <><Check className="h-3.5 w-3.5 text-green-600 dark:text-green-400" aria-hidden />Saved</>}
      {state === "idle" && "Saved as you type"}
    </p>
  )
}

interface SiteMarkMenuProps {
  host: string
  mark: SiteMark | null
  /** The text of the note box. */
  draft: string
  saveState: SaveState
  noteRef?: RefObject<HTMLTextAreaElement | null>
  onDraftChange: (text: string) => void
  /** A status button was pressed: the chosen status, or null for the one that is on (which takes the mark off). */
  onChoose: (status: SiteMarkStatus | null) => void
  onNoteKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void
  onRetry: () => void
  onClose: () => void
}

/**
 * What the editor opens: the three statuses (a press saves it and leaves the menu open, so a note can follow; the one that is on, pressed again, takes
 * the mark off), the note, and a line that says whether it is saved.
 */
export function SiteMarkMenu({ host, mark, draft, saveState, noteRef, onDraftChange, onChoose, onNoteKeyDown, onRetry, onClose }: SiteMarkMenuProps) {
  const noteId = useId()
  const current = mark?.status ?? null
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate font-mono text-sm" title={host}>{host}</p>
        <SiteLink host={host} label="Open site" />
      </div>
      <div className="space-y-1.5">
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Mark">
          {SITE_MARK_STATUSES.map(status => (
            <button
              key={status}
              type="button"
              aria-pressed={current === status}
              onClick={() => onChoose(current === status ? null : status)}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-md border px-2 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                current === status ? `${STATUS_STYLE[status].chosen} font-medium` : ""
              }`}
            >
              <MarkIcon status={status} className="h-4 w-4 shrink-0" />
              {SITE_MARK_LABELS[status]}
            </button>
          ))}
        </div>
        {current !== null && <p className="text-xs text-muted-foreground">Press {SITE_MARK_LABELS[current]} again to take the mark off.</p>}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor={noteId} className="text-xs font-medium text-muted-foreground">Note</label>
          {draft.length >= COUNTER_FROM && <span className="text-xs tabular-nums text-muted-foreground">{draft.length} / {SITE_MARK_NOTE_MAX}</span>}
        </div>
        <Textarea
          id={noteId}
          ref={noteRef}
          value={draft}
          maxLength={SITE_MARK_NOTE_MAX}
          onChange={event => onDraftChange(event.target.value)}
          onKeyDown={onNoteKeyDown}
          placeholder="Why, or what you found"
          className="min-h-[6.5rem] resize-y text-sm"
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <SaveLine state={saveState} onRetry={onRetry} />
        <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={onClose}>
          Close<span className="ml-2 text-[11px] font-normal text-muted-foreground">Ctrl+Enter</span>
        </Button>
      </div>
      {mark?.updated_by && mark.updated_at && (
        <p className="border-t pt-2 text-xs text-muted-foreground">Set by {mark.updated_by}, {formatRelativeTimeInline(mark.updated_at)}</p>
      )}
    </div>
  )
}

interface SiteMarkEditorProps {
  /** The key the mark is kept under: the host the counts name. */
  host: string
  mark: SiteMark | null
  onChange: MarkSaver
  /** What opens the editor: one element that takes a ref and a click (a button). */
  children: ReactElement
  align?: "start" | "center" | "end"
}

/**
 * The editor of a site's mark, in a popover that opens from `children`: the pill of a row, its note line, a button in its opened detail. A status is saved
 * when it is pressed. The note is saved a second after the last key, when the menu closes (Esc, a click away, Close, Ctrl+Enter) and when it is taken away
 * with the row, so a note typed is never lost to a close; the line under it says Saving, Saved or Not saved (with Try again).
 */
export function SiteMarkEditor({ host, mark, onChange, children, align = "end" }: SiteMarkEditorProps) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState("")
  const [saveState, setSaveState] = useState<SaveState>("idle")
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const openRef = useRef(false)
  const lastPatch = useRef<SiteMarkPatch | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const send = (patch: SiteMarkPatch) => {
    lastPatch.current = patch
    setSaveState("saving")
    void Promise.resolve(onChangeRef.current(patch)).then(ok => setSaveState(ok === false ? "failed" : "saved"))
  }
  // The box's own timing is in lib/site-mark-draft.ts; it sends through the latest `send`.
  const sendRef = useRef(send)
  sendRef.current = send
  const [note] = useState(() => createMarkDraft({ send: patch => sendRef.current(patch), delayMs: NOTE_AUTOSAVE_MS }))

  // A row taken away while the menu is open (the list was loaded again) still saves what was typed.
  useEffect(() => () => {
    if (openRef.current) note.flush()
    else note.stop()
  }, [note])

  const edit = (text: string) => {
    setDraft(text)
    note.edit(text)
  }

  const handleOpenChange = (next: boolean) => {
    if (next) {
      note.open(mark?.note ?? null)
      setDraft(mark?.note ?? "")
      setSaveState("idle")
    } else {
      note.flush()
    }
    openRef.current = next
    setOpen(next)
  }

  /** A status button: saves the status, with an unsaved note in the same request so nothing typed is lost, and leaves the menu open for the note. */
  const choose = (next: SiteMarkStatus | null) => {
    const withNote = note.take()
    send(withNote === null ? { status: next } : { status: next, note: withNote })
  }

  const close = () => handleOpenChange(false)

  const onNoteKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      close()
    }
  }

  return (
    // The menu renders in a portal, but React still bubbles a click in a portal to the row's handler, which would open the row's detail: stop it here.
    <span className="contents" onClick={event => event.stopPropagation()}>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>{children}</PopoverTrigger>
        <PopoverContent
          align={align}
          className="w-[23rem] p-4"
          // The note is what is typed next to a status, so the caret goes there, after what is already written.
          onOpenAutoFocus={event => {
            event.preventDefault()
            const box = noteRef.current
            if (box) {
              box.focus()
              box.setSelectionRange(box.value.length, box.value.length)
            }
          }}
        >
          <SiteMarkMenu
            host={host}
            mark={mark}
            draft={draft}
            saveState={saveState}
            noteRef={noteRef}
            onDraftChange={edit}
            onChoose={choose}
            onNoteKeyDown={onNoteKeyDown}
            onRetry={() => { if (lastPatch.current) send(lastPatch.current) }}
            onClose={close}
          />
        </PopoverContent>
      </Popover>
    </span>
  )
}

interface SiteMarkCellProps {
  /** The key the mark is kept under: the host the counts name. */
  host: string
  mark: SiteMark | null
  /** Loading: the marks have not arrived; failed: they could not be loaded. Neither is ever shown as "No mark". */
  availability: "loading" | "ready" | "failed"
  onChange: MarkSaver
}

/**
 * The cell between a site's name and its Rows: a pill with the word of its status, or a dashed "Mark" when there is none (a note alone is not a status, and
 * the chips count it as "No mark"), and the editor it opens. The dashed pill is always on screen, a little faint, and full on the row's hover.
 */
export function SiteMarkCell({ host, mark, availability, onChange }: SiteMarkCellProps) {
  if (availability === "loading") {
    return (
      <span className={MARK_CELL} role="status" aria-label="Loading the mark">
        <span className="h-2 w-2 animate-pulse rounded-full bg-muted-foreground/30" />
      </span>
    )
  }
  if (availability === "failed") {
    return (
      <span className={MARK_CELL} title="Marks could not be loaded">
        <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-label="Marks could not be loaded" />
      </span>
    )
  }

  const status = mark?.status ?? null
  const tone = status !== null
    ? STATUS_STYLE[status].pill
    : "border border-dashed text-muted-foreground opacity-70 hover:opacity-100 group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"

  return (
    <div className={MARK_CELL}>
      <SiteMarkEditor host={host} mark={mark} onChange={onChange}>
        <button
          type="button"
          title={markTitle(mark)}
          aria-label={markAriaLabel(host, mark)}
          className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-xs font-medium transition-colors hover:ring-1 hover:ring-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-2.5 ${tone}`}
        >
          {status !== null ? <MarkIcon status={status} className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" aria-hidden />}
          <span className="hidden sm:inline">{status !== null ? SITE_MARK_LABELS[status] : "Mark"}</span>
        </button>
      </SiteMarkEditor>
    </div>
  )
}

interface SiteNoteLineProps {
  host: string
  mark: SiteMark | null
  onChange: MarkSaver
  /** How many lines of the note the row shows. */
  lines?: 1 | 2
}

/** A site's note under its name, as the button that opens the editor on it: a click on the words is the way to change them. Nothing when there is no note. */
export function SiteNoteLine({ host, mark, onChange, lines = 1 }: SiteNoteLineProps) {
  if (!mark?.note) return null
  return (
    <SiteMarkEditor host={host} mark={mark} onChange={onChange} align="start">
      <button
        type="button"
        title="Edit the note"
        aria-label={`Edit the note of ${host}`}
        className="mt-0.5 flex w-full items-start gap-1.5 rounded-sm text-left text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <MessageSquare className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
        <span className={`${lines === 2 ? "line-clamp-2" : "line-clamp-1"} break-words`}>{mark.note}</span>
      </button>
    </SiteMarkEditor>
  )
}

/** The button of an opened row that adds a note, or changes the one there is. */
export function MarkNoteAction({ host, mark, onChange }: { host: string; mark: SiteMark | null; onChange: MarkSaver }) {
  return (
    <SiteMarkEditor host={host} mark={mark} onChange={onChange}>
      <Button type="button" size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-xs text-muted-foreground">
        <MessageSquare className="h-3.5 w-3.5" aria-hidden />{mark?.note ? "Edit note" : "Add a note"}
      </Button>
    </SiteMarkEditor>
  )
}
