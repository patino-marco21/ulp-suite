"use client"

import { memo, useState, type ReactNode } from "react"
import { AlertTriangle, ChevronDown, ChevronUp, MessageSquare, Trash2 } from "lucide-react"
import { CategoryPicker, CategoryPillButton } from "@/components/category-picker"
import { fmt, SiteRowBody } from "@/components/site-count-row"
import { SiteLink } from "@/components/site-link"
import { SiteMarkCell, STATUS_STYLE } from "@/components/site-mark-cell"
import { directoryResult, type DirectorySite } from "@/lib/site-directory-input"
import { isMarkableHost, type SiteMark, type SiteMarkPatch } from "@/lib/site-marks-input"
import type { SiteCategory } from "@/lib/site-categories-input"

/**
 * The columns of the list, one string for the header and every row so they line up: select, site, category, mark, rows, remove, open. They fit a laptop
 * window with the app's own menu and the category list beside them (about 800 px for the list at 1366 wide). The three subdomain numbers and the split are in
 * the opened row, and every sort of them is in the Sort menu above the list.
 */
export const DIRECTORY_GRID = "grid grid-cols-[1.25rem_minmax(0,1fr)_14rem_7rem_6.5rem_2rem_1.25rem] items-center gap-3"

interface SiteDirectoryRowProps {
  site: DirectorySite
  mark: SiteMark | null
  selected: boolean
  onSelect: (host: string, range: boolean) => void
  onMarkChange: (host: string, patch: SiteMarkPatch) => void
  onCategoryChange: (host: string, category: SiteCategory | null) => void
  onRemove: (host: string) => void
  onOpen: (host: string) => void
  /** What an opened row adds under the numbers (the split, the dates, Recount). */
  detail: ReactNode
}

/**
 * One site of the Site Directory. The category is a button that opens the menu to move the site; Remove is a button of its own at the end of the row
 * (it asks first, in the page); the checkbox joins the site to the selection, with Shift for a range. A click anywhere else on the row opens its detail.
 * Memoised: the list is endless and can hold thousands of rows, and a click on one row must not render them all.
 */
export const SiteDirectoryRow = memo(function SiteDirectoryRow({
  site, mark, selected, onSelect, onMarkChange, onCategoryChange, onRemove, onOpen, detail,
}: SiteDirectoryRowProps) {
  const [open, setOpen] = useState(false)
  const result = directoryResult(site)
  const muted = !result.error && result.count === 0
  const toggle = () => {
    if (!open) onOpen(site.host)
    setOpen(o => !o)
  }
  return (
    <div className={`group/row relative border-b transition-colors ${selected ? "bg-primary/5" : "hover:bg-muted/30"}`}>
      {mark?.status && <span aria-hidden className={`absolute inset-y-0 left-0 w-0.5 ${STATUS_STYLE[mark.status].edge}`} />}
      <div className={`${DIRECTORY_GRID} cursor-pointer px-3 py-2.5`} onClick={toggle}>
        <input
          type="checkbox"
          checked={selected}
          aria-label={`Select ${site.host}`}
          onChange={() => {}}
          onClick={event => {
            event.stopPropagation()
            onSelect(site.host, event.shiftKey)
          }}
          className="h-4 w-4 cursor-pointer accent-[hsl(var(--primary))]"
        />

        <div className="min-w-0">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className={`truncate font-mono text-[13px] ${muted ? "text-muted-foreground" : ""}`} title={site.host}>{site.host}</span>
            <SiteLink host={site.host} />
          </span>
          {mark?.note && (
            <span className="mt-0.5 flex items-start gap-1.5 text-xs text-muted-foreground">
              <MessageSquare className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
              <span className="line-clamp-1 break-words">{mark.note}</span>
            </span>
          )}
          {result.error && (
            <span className="flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-3 w-3 shrink-0" />{result.error}
            </span>
          )}
        </div>

        <div className="min-w-0" onClick={event => event.stopPropagation()}>
          <CategoryPicker value={site.category} title={`Move ${site.host} to`} onPick={category => onCategoryChange(site.host, category)}>
            <CategoryPillButton host={site.host} category={site.category} />
          </CategoryPicker>
        </div>

        <div onClick={event => event.stopPropagation()}>
          {isMarkableHost(site.host) ? (
            <SiteMarkCell host={site.host} mark={mark} availability="ready" onChange={patch => onMarkChange(site.host, patch)} />
          ) : null}
        </div>

        <span className={`text-right text-sm tabular-nums ${muted ? "text-muted-foreground" : "font-semibold"}`}>{fmt(result.count)}</span>
        <button
          type="button"
          aria-label={`Remove ${site.host} from the directory`}
          title="Remove from the directory"
          onClick={event => {
            event.stopPropagation()
            onRemove(site.host)
          }}
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>

        <button
          type="button"
          aria-expanded={open}
          aria-label={`${open ? "Hide" : "Show"} the details of ${site.host}`}
          onClick={event => {
            event.stopPropagation()
            toggle()
          }}
          className="flex rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {open ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
        </button>
      </div>

      {open && (
        <div className="space-y-2 border-t bg-muted/20 px-4 py-3 pl-11">
          <SiteRowBody result={result} mark={mark} extra={detail} />
        </div>
      )}
    </div>
  )
})
