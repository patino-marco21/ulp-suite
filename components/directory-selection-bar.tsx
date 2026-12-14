"use client"

import { ChevronDown, FolderInput, Tag as TagIcon, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CategoryPicker } from "@/components/category-picker"
import { TagPicker, type TagPickMode } from "@/components/tag-menu"
import type { SiteCategory } from "@/lib/site-categories-input"
import type { SiteTag } from "@/lib/site-tags-input"

/** What narrows the list, named: it comes off with a click. */
export interface FilterTagInfo {
  label: string
  onRemove: () => void
}

function FilterTag({ label, onRemove }: FilterTagInfo) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border bg-muted/50 py-0.5 pl-2.5 pr-1 text-xs text-foreground">
      {label}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove the filter ${label}`}
        className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="h-3 w-3" aria-hidden />
      </button>
    </span>
  )
}

interface DirectorySelectionBarProps {
  /** How many sites are selected (all that match, when `matching`). */
  count: number
  /** Every site the list holds is selected, not only the ones loaded: the server is asked about the list, not about a list of hosts. */
  matching: boolean
  /** The sites the list holds, and how many are loaded on the page. */
  total: number | null
  loaded: number
  /** Every loaded site is selected and there are more in the list: offers to select them all. */
  canSelectAllMatching: boolean
  busy: boolean
  /** What the list is narrowed by (a category, a mark, a search), shown while nothing is selected so it is clear why the list is as short as it is. */
  tags: FilterTagInfo[]
  onClearTags: () => void
  onSelectAllMatching: () => void
  onClear: () => void
  onMove: (category: SiteCategory | null) => void
  /** Puts a tag on the selected sites, or takes it off them. */
  onTag: (tag: SiteTag, mode: TagPickMode) => void
  onRemove: () => void
}

const sitesWord = (n: number) => `${n.toLocaleString()} site${n === 1 ? "" : "s"}`

/**
 * The bar above the Site Directory list. It is always there and always the same height, so ticking a site never moves the rows under the pointer (the
 * second click of a run of ticks would land on the wrong row). With nothing selected it says how many sites the list holds and what it is narrowed by (tags
 * that each come off with a click); with sites selected it turns into
 * the two things to do with them, Move to a category and Remove, and the way to select the whole list. It sticks under the app's bar so it is in reach
 * however far down the selection was made, and it never acts at once: Move opens the category menu, Remove asks first.
 */
export function DirectorySelectionBar({
  count, matching, total, loaded, canSelectAllMatching, busy, tags, onClearTags, onSelectAllMatching, onClear, onMove, onTag, onRemove,
}: DirectorySelectionBarProps) {
  return (
    <div className="sticky top-[65px] z-20 h-14 bg-background py-1.5" role="region" aria-label="Selected sites">
      {count === 0 ? (
        <div className="flex h-full items-center gap-2 px-1 text-sm text-muted-foreground">
          {total !== null && <span className="font-medium tabular-nums text-foreground">{sitesWord(total)}</span>}
          {tags.map(tag => <FilterTag key={tag.label} {...tag} />)}
          {tags.length > 0 && (
            <button type="button" className="text-xs underline underline-offset-2 hover:text-foreground" onClick={onClearTags}>Clear filters</button>
          )}
          <span className="flex-1" />
          <span className="hidden text-xs xl:inline">Tick sites to move them to another category, tag them or remove them.</span>
        </div>
      ) : (
        <div className="flex h-full items-center gap-2 rounded-lg border bg-card px-3 shadow-md">
          <span className="text-sm font-semibold tabular-nums">{count.toLocaleString()} selected</span>
          <CategoryPicker value={undefined} title={`Move ${sitesWord(count)} to`} onPick={onMove}>
            <Button size="sm" variant="outline" className="h-8 gap-1.5" disabled={busy}>
              <FolderInput className="h-4 w-4" aria-hidden />Move to category<ChevronDown className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </CategoryPicker>
          <TagPicker title={`Tag ${sitesWord(count)}`} allowRemove onPick={onTag}>
            <Button size="sm" variant="outline" className="h-8 gap-1.5" disabled={busy}>
              <TagIcon className="h-4 w-4" aria-hidden />Tag<ChevronDown className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </TagPicker>
          <Button size="sm" variant="outline" className="h-8 gap-1.5 border-red-500/40 text-red-500 hover:bg-red-500/10 hover:text-red-500" disabled={busy} onClick={onRemove}>
            <Trash2 className="h-4 w-4" aria-hidden />Remove
          </Button>
          {canSelectAllMatching && total !== null && (
            <span className="ml-2 text-xs text-muted-foreground">
              {loaded.toLocaleString()} loaded.{" "}
              <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={onSelectAllMatching}>
                Select all {total.toLocaleString()} that match
              </button>
            </span>
          )}
          {matching && total !== null && <span className="ml-2 text-xs text-muted-foreground">All {total.toLocaleString()} that match, loaded or not.</span>}
          <span className="flex-1" />
          <Button size="sm" variant="ghost" className="h-8 text-muted-foreground" title="Clear the selection (Esc)" disabled={busy} onClick={onClear}>Clear selection</Button>
        </div>
      )}
    </div>
  )
}
