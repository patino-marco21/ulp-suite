"use client"

import {
  NO_CATEGORY_LABEL, SITE_CATEGORIES, SITE_CATEGORY_GROUPS, type CategoryCounts, type CategoryFilter,
} from "@/lib/site-categories-input"
import { CategoryDot } from "@/components/category-picker"

interface RailItemProps {
  label: string
  count: number
  active: boolean
  onClick: () => void
  disabled: boolean
  /** A group heading: a little louder, and what its categories are indented under. */
  heading?: boolean
  dot?: Parameters<typeof CategoryDot>[0]["category"] | "none"
}

function RailItem({ label, count, active, onClick, disabled, heading = false, dot }: RailItemProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-current={active ? "true" : undefined}
      onClick={onClick}
      className={`relative flex w-full items-center gap-2 rounded-md py-1 pr-2 text-left text-[13px] transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${
        heading ? "pl-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground" : "pl-6"
      } ${active ? "bg-muted font-medium text-foreground" : ""}`}
    >
      {active && <span aria-hidden className="absolute inset-y-1 left-0 w-0.5 rounded bg-primary" />}
      {dot !== undefined && dot !== "none" && <CategoryDot category={dot} />}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className={`tabular-nums text-xs ${count === 0 ? "text-muted-foreground/50" : "text-muted-foreground"}`}>{count.toLocaleString()}</span>
    </button>
  )
}

interface CategoryRailProps {
  category: CategoryFilter
  counts: CategoryCounts
  /** The counts have not come yet: the list cannot say what each entry holds. */
  disabled: boolean
  onChange: (next: CategoryFilter) => void
}

/**
 * The categories as a list down the left of the Site Directory, like folders: All sites, Not sorted yet, then the two groups with their categories. Each
 * entry shows how many sites the list would hold if it were chosen (every other filter stays as it is); the one chosen is marked; a group's heading chooses
 * the whole group.
 */
export function CategoryRail({ category, counts, disabled, onChange }: CategoryRailProps) {
  return (
    <nav aria-label="Categories" className="space-y-2">
      <div className="space-y-0.5">
        <RailItem label="All sites" count={counts.all} active={category === "all"} disabled={disabled} onClick={() => onChange("all")} />
        <RailItem label={NO_CATEGORY_LABEL} count={counts.none} active={category === "none"} disabled={disabled} onClick={() => onChange("none")} dot={null} />
      </div>
      {SITE_CATEGORY_GROUPS.map(group => {
        const filter: CategoryFilter = group.id === "crypto" ? "group:crypto" : "group:not_crypto"
        return (
          <div key={group.id} className="space-y-0.5">
            <RailItem
              heading
              label={group.label}
              count={counts[filter]}
              active={category === filter}
              disabled={disabled}
              onClick={() => onChange(filter)}
            />
            {SITE_CATEGORIES.filter(c => c.group === group.id).map(c => (
              <RailItem key={c.id} label={c.label} count={counts[c.id]} active={category === c.id} disabled={disabled} onClick={() => onChange(c.id)} dot={c.id} />
            ))}
          </div>
        )
      })}
    </nav>
  )
}
