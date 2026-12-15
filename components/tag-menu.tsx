"use client"

import { forwardRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react"
import { Check, ChevronDown, Tag as TagIcon, X } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  SITE_TAGS, SITE_TAG_GROUPS, TAGS_SHOWN_ON_ROW, groupFilter, tagGroup, tagLabel, tagsOfGroup,
  type SiteTag, type SiteTagGroup, type TagCounts, type TagFilterItem, type TagGroupCounts,
} from "@/lib/site-tags-input"

/** The dot in front of a tag, so the group can be told at a glance; the word is always beside it (colour is never the only signal). */
const GROUP_DOT: Record<SiteTagGroup, string> = {
  kind: "bg-violet-500",
  era: "bg-slate-400",
  status: "bg-emerald-500",
  failure: "bg-red-600",
  wealth: "bg-teal-500",
  value: "bg-teal-500", // never shown on a tag's own dot (no tag's single group is 'value'); kept so the type is complete
}
/** A status says more than its group does: closed and changed read differently from operating. */
const TAG_DOT: Partial<Record<SiteTag, string>> = { status_closed: "bg-red-500", status_changed: "bg-amber-500" }

export const tagDotClass = (tag: SiteTag): string => TAG_DOT[tag] ?? GROUP_DOT[tagGroup(tag)]

/** The order a row shows its tags in when it has more than fit: what a person scans for first (a failure, a status), then what it is, then who used it, then when. */
const ROW_PRIORITY: readonly SiteTagGroup[] = ["failure", "status", "kind", "wealth", "era"]

/** The tags a row shows, and how many more there are. */
export function rowTags(tags: readonly SiteTag[]): { shown: SiteTag[]; more: number } {
  const ranked = [...tags].sort((a, b) => ROW_PRIORITY.indexOf(tagGroup(a)) - ROW_PRIORITY.indexOf(tagGroup(b)))
  return { shown: ranked.slice(0, TAGS_SHOWN_ON_ROW), more: Math.max(0, ranked.length - TAGS_SHOWN_ON_ROW) }
}

interface TagChipProps {
  tag: SiteTag
  /** Shown as a small x that takes the tag off (the opened row). */
  onRemove?: () => void
  className?: string
}

/** One tag: the dot of its group and its name. Its title names the group, so a year reads as "Early-crypto lists: Listed 2012–13". */
export function TagChip({ tag, onRemove, className = "" }: TagChipProps) {
  const group = SITE_TAG_GROUPS.find(g => g.id === tagGroup(tag))!
  return (
    <span
      title={`${group.label}: ${tagLabel(tag)}`}
      className={`inline-flex h-5 max-w-full items-center gap-1.5 rounded-full border bg-muted/40 pl-2 text-[11px] leading-none ${onRemove ? "pr-1" : "pr-2"} ${className}`}
    >
      <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${tagDotClass(tag)}`} />
      <span className="truncate">{tagLabel(tag)}</span>
      {onRemove && (
        <button
          type="button"
          onClick={event => {
            event.stopPropagation()
            onRemove()
          }}
          aria-label={`Take the tag ${tagLabel(tag)} off`}
          className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-3 w-3" aria-hidden />
        </button>
      )}
    </span>
  )
}

/** The tags of a row: the first few, then "+N". All of them are in the title. */
export function RowTags({ tags }: { tags: readonly SiteTag[] }) {
  if (tags.length === 0) return null
  const { shown, more } = rowTags(tags)
  return (
    <span role="group" className="mt-1 flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden" title={tags.map(tagLabel).join(" · ")} aria-label={`Tags: ${tags.map(tagLabel).join(", ")}`}>
      {shown.map(tag => <TagChip key={tag} tag={tag} className="shrink" />)}
      {more > 0 && <span className="shrink-0 text-[11px] text-muted-foreground">+{more}</span>}
    </span>
  )
}

const item = "flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[13px] hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"


/** The groups in two columns of about the same length, so every tag is in view at once on a laptop: what it is, the early-crypto lists and the status on the left, the failure, how wealthy holders used it and the derived "Holds value" toggle on the right. */
const COLUMNS: ReadonlyArray<readonly SiteTagGroup[]> = [["kind", "era", "status"], ["failure", "wealth", "value"]]

interface TagGridProps {
  /** One entry of a group: what it looks like and what a click does. */
  renderTag: (tag: SiteTag) => ReactNode
  /** The tags to offer; every tag when not given. */
  offer?: readonly SiteTag[]
  /** The heading of a group when it is more than a label (the Tags filter makes it a button that chooses the whole group); a plain label when not given. */
  renderHeading?: (group: (typeof SITE_TAG_GROUPS)[number]) => ReactNode
}

function TagGrid({ renderTag, offer, renderHeading }: TagGridProps) {
  const offered = (group: SiteTagGroup) => tagsOfGroup(group).filter(tag => !offer || offer.includes(tag))
  return (
    <div className="grid grid-cols-2 gap-x-3">
      {COLUMNS.map((groups, i) => (
        <div key={i} className="min-w-0">
          {groups.map(id => {
            const group = SITE_TAG_GROUPS.find(g => g.id === id)!
            // A derived group (its tags already listed under another heading) is only a toggle: nothing to pick, so the "Add a tag" / selection-bar
            // picker (no renderHeading) leaves it out entirely rather than show an empty heading.
            if (group.derivedOnly && !renderHeading) return null
            const tags = offered(id)
            if (tags.length === 0 && !group.derivedOnly) return null
            return (
              <div key={id} role="group" aria-label={group.label} className="pb-1">
                {renderHeading ? renderHeading(group) : (
                  <p className="px-2 pb-0.5 pt-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground" title={group.hint}>{group.label}</p>
                )}
                {!group.derivedOnly && tags.map(tag => renderTag(tag))}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

interface TagFilterBodyProps {
  /** What the list is narrowed by: tags, and groups (written `group:<id>`). */
  selected: readonly TagFilterItem[]
  /** How many sites of the list have each tag: null before the first answer. */
  counts: TagCounts | null
  /** How many sites of the list have at least one tag of each group: null before the first answer. */
  groupCounts: TagGroupCounts | null
  onChange: (next: TagFilterItem[]) => void
}

/**
 * What the Tags menu holds: a line saying what choosing does, and every tag under its group with the number of sites of the list that have it. A group's
 * heading is a button too: it chooses every site that has at least one tag of the group, with the number of those sites beside it.
 */
export function TagFilterBody({ selected, counts, groupCounts, onChange }: TagFilterBodyProps) {
  const toggle = (item: TagFilterItem) => onChange(selected.includes(item) ? selected.filter(t => t !== item) : [...selected, item])
  return (
    <>
      <div className="flex items-center justify-between border-b px-3 py-2">
        <p className="text-xs font-medium">Show sites that have all the tags you pick</p>
        <button
          type="button"
          disabled={selected.length === 0}
          onClick={() => onChange([])}
          className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:opacity-40 disabled:no-underline"
        >
          Clear tags
        </button>
      </div>
      <div className="max-h-[min(34rem,75vh)] overflow-y-auto p-1.5" role="menu">
        <TagGrid
          renderHeading={group => {
            const filter = groupFilter(group.id)
            const on = selected.includes(filter)
            const count = groupCounts?.[group.id] ?? 0
            return (
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={on}
                aria-label={`${group.label}: every site with any of its tags`}
                title={`${group.hint}. Click to show every site that has any tag of this group.`}
                onClick={() => toggle(filter)}
                className={`${item} mt-1 text-[11px] font-semibold uppercase tracking-wider ${on ? "text-foreground" : "text-muted-foreground"}`}
              >
                <span aria-hidden className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/50"}`}>
                  {on && <Check className="h-3 w-3" />}
                </span>
                <span className="min-w-0 flex-1 truncate">{group.label}</span>
                <span className={`tabular-nums text-xs font-normal normal-case tracking-normal ${count === 0 ? "text-muted-foreground/50" : "text-muted-foreground"}`}>{count.toLocaleString()}</span>
              </button>
            )
          }}
          renderTag={tag => {
            const on = selected.includes(tag)
            const count = counts?.[tag] ?? 0
            return (
              <button key={tag} type="button" role="menuitemcheckbox" aria-checked={on} onClick={() => toggle(tag)} className={item}>
                <span aria-hidden className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/50"}`}>
                  {on && <Check className="h-3 w-3" />}
                </span>
                <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${tagDotClass(tag)}`} />
                <span className={`min-w-0 flex-1 truncate ${count === 0 && !on ? "text-muted-foreground" : ""}`}>{tagLabel(tag)}</span>
                <span className={`tabular-nums text-xs ${count === 0 ? "text-muted-foreground/50" : "text-muted-foreground"}`}>{count.toLocaleString()}</span>
              </button>
            )
          }}
        />
      </div>
    </>
  )
}

interface TagFilterMenuProps extends TagFilterBodyProps {
  disabled?: boolean
}

/**
 * The Tags button of the toolbar and its menu. Tags are chosen together (a site must have all of them) and the menu stays open while they are, so a second tag
 * is one more click.
 */
export function TagFilterMenu({ selected, counts, groupCounts, onChange, disabled = false }: TagFilterMenuProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={selected.length === 0 ? "Filter by tag" : `Filter by tag: ${selected.length} chosen`}
          className="inline-flex h-9 items-center gap-2 rounded-md border bg-background px-3 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <TagIcon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
          <span className="text-muted-foreground">Tags</span>
          {selected.length > 0 && <span className="rounded-full bg-primary px-1.5 text-xs font-medium tabular-nums text-primary-foreground">{selected.length}</span>}
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[36rem] p-0">
        <TagFilterBody selected={selected} counts={counts} groupCounts={groupCounts} onChange={onChange} />
      </PopoverContent>
    </Popover>
  )
}

export type TagPickMode = "add" | "remove"

interface TagPickBodyProps {
  title: string
  /** The tags the menu offers; every tag when not given (the opened row offers the ones the site does not have). */
  offer?: readonly SiteTag[]
  /** Offer "Take off" as well as "Add" (a selection of many sites: some may have a tag, some not). */
  allowRemove?: boolean
  mode: TagPickMode
  onMode: (mode: TagPickMode) => void
  onPick: (tag: SiteTag) => void
}

/** What a tag picker holds: a heading (with Add / Take off when sites may differ), and the tags to choose from. */
export function TagPickBody({ title, offer, allowRemove = false, mode, onMode, onPick }: TagPickBodyProps) {
  return (
    <>
      <div className="flex items-center justify-between gap-3 border-b px-3 py-2">
        <p className="text-xs font-medium">{title}</p>
        {allowRemove && (
          <div role="group" aria-label="What to do with the tag" className="inline-flex rounded-md border bg-muted/20 p-0.5 text-xs">
            {(["add", "remove"] as const).map(m => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => onMode(m)}
                className={`rounded px-2.5 py-1 transition-colors ${mode === m ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                {m === "add" ? "Add" : "Take off"}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="max-h-[min(34rem,75vh)] overflow-y-auto p-1.5" role="menu">
        <TagGrid
          offer={offer}
          renderTag={tag => (
            <button key={tag} type="button" role="menuitem" onClick={() => onPick(tag)} className={item}>
              <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${tagDotClass(tag)}`} />
              <span className="min-w-0 flex-1 truncate">{tagLabel(tag)}</span>
            </button>
          )}
        />
      </div>
    </>
  )
}

interface TagPickerProps extends Pick<TagPickBodyProps, "title" | "offer" | "allowRemove"> {
  /** The button that opens the menu. */
  children: ReactNode
  /** Called with the tag chosen and whether to put it on or take it off. */
  onPick: (tag: SiteTag, mode: TagPickMode) => void
  align?: "start" | "center" | "end"
}

/** A tag menu in a popover that opens from `children` and closes when a tag is chosen: the opened row's "Add a tag" and the selection bar's "Tag". */
export function TagPicker({ children, title, onPick, offer, allowRemove = false, align = "start" }: TagPickerProps) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<TagPickMode>("add")
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align={align} className="w-[36rem] p-0" onClick={event => event.stopPropagation()}>
        <TagPickBody
          title={title}
          offer={offer}
          allowRemove={allowRemove}
          mode={mode}
          onMode={setMode}
          onPick={tag => {
            setOpen(false)
            onPick(tag, allowRemove ? mode : "add")
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

/** The count of tags on the whole list, for a heading or a test: every tag in the list is in the menu once. */
export const TAG_COUNT = SITE_TAGS.length

interface AddTagButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label?: string
}

/** The "Add a tag" button of the opened row. It passes what a popover trigger hands it (its ref, its click, its open state) on to the button: without that the menu never opens. */
export const AddTagButton = forwardRef<HTMLButtonElement, AddTagButtonProps>(function AddTagButton({ label = "Add a tag", className = "", ...rest }, ref) {
  return (
    <button
      type="button"
      {...rest}
      ref={ref}
      className={`inline-flex h-6 items-center gap-1 rounded-full border border-dashed px-2 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}
    >
      <TagIcon className="h-3 w-3" aria-hidden />
      {label}
    </button>
  )
})
