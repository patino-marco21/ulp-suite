"use client"

import {
  NO_CATEGORY_LABEL, ROWS_FILTERS, ROWS_FILTER_LABELS, SITE_CATEGORIES, SITE_CATEGORY_GROUPS, filterGroup,
  type CategoryCounts, type CategoryFilter, type RowsCounts, type RowsFilter,
} from "@/lib/site-categories-input"

interface ChipProps {
  label: string
  count: number
  active: boolean
  onClick: () => void
  disabled?: boolean
}

function Chip({ label, count, active, onClick, disabled }: ChipProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        active ? "border-primary bg-muted font-medium" : "hover:bg-muted"
      }`}
    >
      {label}
      <span className="tabular-nums text-muted-foreground">{count.toLocaleString()}</span>
    </button>
  )
}

interface SiteCategoryFilterProps {
  rows: RowsFilter
  rowsCounts: RowsCounts
  category: CategoryFilter
  counts: CategoryCounts
  /** The counts are not loaded yet: the chips cannot say what they show. */
  disabled: boolean
  onRows: (next: RowsFilter) => void
  onCategory: (next: CategoryFilter) => void
}

/**
 * The chips above the Site Directory list: which sites to look at (with rows, no rows, all), then the category: All, Crypto, Not crypto, Not sorted yet,
 * and under them the categories of the group chosen (every category that has a site, when no group is). Each chip shows what the list would hold if it
 * were chosen.
 */
export function SiteCategoryFilter({ rows, rowsCounts, category, counts, disabled, onRows, onCategory }: SiteCategoryFilterProps) {
  const group = filterGroup(category)
  const shown = SITE_CATEGORIES.filter(c => (group === null || c.group === group) && (counts[c.id] > 0 || category === c.id))
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Show sites by rows">
        {ROWS_FILTERS.map(filter => (
          <Chip key={filter} label={ROWS_FILTER_LABELS[filter]} count={rowsCounts[filter]} active={rows === filter} disabled={disabled} onClick={() => onRows(filter)} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Show sites by category group">
        <Chip label="All categories" count={counts.all} active={category === "all"} disabled={disabled} onClick={() => onCategory("all")} />
        {SITE_CATEGORY_GROUPS.map(g => {
          const filter: CategoryFilter = g.id === "crypto" ? "group:crypto" : "group:not_crypto"
          return <Chip key={g.id} label={g.label} count={counts[filter]} active={category === filter} disabled={disabled} onClick={() => onCategory(filter)} />
        })}
        <Chip label={NO_CATEGORY_LABEL} count={counts.none} active={category === "none"} disabled={disabled} onClick={() => onCategory("none")} />
      </div>
      {shown.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Show sites by category">
          {shown.map(c => (
            <Chip key={c.id} label={c.label} count={counts[c.id]} active={category === c.id} disabled={disabled} onClick={() => onCategory(c.id)} />
          ))}
        </div>
      )}
    </div>
  )
}
