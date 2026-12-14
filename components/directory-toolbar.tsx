"use client"

import { Search } from "lucide-react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { ROWS_FILTERS, ROWS_FILTER_LABELS, type RowsCounts, type RowsFilter } from "@/lib/site-categories-input"
import { MARK_FILTERS, MARK_FILTER_LABELS, type MarkFilter } from "@/lib/site-marks-input"
import { SORT_CHOICES, sortChoiceValue, sortOfChoice } from "@/lib/site-directory-input"
import type { SiteSort } from "@/lib/site-counts-input"
import { TagFilterMenu } from "@/components/tag-menu"
import type { TagCounts, TagFilterItem, TagGroupCounts } from "@/lib/site-tags-input"

interface DirectoryToolbarProps {
  search: string
  onSearch: (next: string) => void
  rows: RowsFilter
  rowsCounts: RowsCounts
  onRows: (next: RowsFilter) => void
  mark: MarkFilter
  markCounts: Record<MarkFilter, number>
  onMark: (next: MarkFilter) => void
  tags: readonly TagFilterItem[]
  tagCounts: TagCounts | null
  tagGroupCounts: TagGroupCounts | null
  onTags: (next: TagFilterItem[]) => void
  sort: SiteSort | null
  onSort: (next: SiteSort | null) => void
  disabled: boolean
}

/**
 * The one line above the Site Directory list: search, which sites to look at (with rows, no rows, all), the mark, the tags and the sort. It is always one line, so it never moves
 * the page; what the list is narrowed by is named in the bar under it (DirectorySelectionBar).
 */
export function DirectoryToolbar({
  search, onSearch, rows, rowsCounts, onRows, mark, markCounts, onMark, tags, tagCounts, tagGroupCounts, onTags, sort, onSort, disabled,
}: DirectoryToolbarProps) {
  return (
    <div className="space-y-2 border-b px-6 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-72 max-w-full">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={search}
            onChange={event => onSearch(event.target.value)}
            placeholder="Search sites"
            aria-label="Search the directory"
            className="h-9 pl-8 text-sm"
            spellCheck={false}
          />
        </div>

        <div role="group" aria-label="Show sites by rows" className="inline-flex rounded-md border bg-muted/20 p-0.5">
          {ROWS_FILTERS.map(filter => (
            <button
              key={filter}
              type="button"
              disabled={disabled}
              aria-pressed={rows === filter}
              onClick={() => onRows(filter)}
              className={`rounded px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${
                rows === filter ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {ROWS_FILTER_LABELS[filter]} <span className="tabular-nums text-muted-foreground">{rowsCounts[filter].toLocaleString()}</span>
            </button>
          ))}
        </div>

        <Select value={mark} onValueChange={value => onMark(value as MarkFilter)} disabled={disabled}>
          <SelectTrigger className="h-9 w-auto gap-2 text-sm" aria-label="Filter by mark">
            <span className="text-muted-foreground">Mark</span>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {MARK_FILTERS.map(filter => (
              <SelectItem key={filter} value={filter}>
                {MARK_FILTER_LABELS[filter]} <span className="tabular-nums text-muted-foreground">{markCounts[filter].toLocaleString()}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <TagFilterMenu selected={tags} counts={tagCounts} groupCounts={tagGroupCounts} onChange={onTags} disabled={disabled} />

        <Select value={sortChoiceValue(sort)} onValueChange={value => onSort(sortOfChoice(value))}>
          <SelectTrigger className="ml-auto h-9 w-auto gap-2 text-sm" aria-label="Sort the list">
            <span className="text-muted-foreground">Sort</span>
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {SORT_CHOICES.map(choice => <SelectItem key={choice.value} value={choice.value}>{choice.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

    </div>
  )
}
