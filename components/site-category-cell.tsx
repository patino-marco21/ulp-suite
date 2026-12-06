"use client"

import {
  NO_CATEGORY_LABEL, SITE_CATEGORIES, SITE_CATEGORY_GROUPS, categoryLabel, filterGroup, isSiteCategory, type SiteCategory, type SiteCategoryGroup,
} from "@/lib/site-categories-input"

/**
 * How each group's pill looks, wherever a category is shown. The word is always there (colour is not the only signal), and a site with no category is a
 * dashed, faint pill. Every tint works on a light and a dark page.
 */
export const CATEGORY_STYLE: Record<SiteCategoryGroup | "none", string> = {
  crypto: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200",
  not_crypto: "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200",
  none: "border-dashed text-muted-foreground",
}

interface SiteCategoryCellProps {
  host: string
  category: SiteCategory | null
  onChange: (host: string, category: SiteCategory | null) => void
}

/**
 * A site's category as a pill that is also its menu: a native select, so it works from the keyboard, on a phone and with assistive tools, with the
 * categories grouped as the filter groups them. A click on it does not open the row it is in.
 */
export function SiteCategoryCell({ host, category, onChange }: SiteCategoryCellProps) {
  const style = CATEGORY_STYLE[category === null ? "none" : (filterGroup(category) ?? "none")]
  return (
    <span className="mt-0.5 flex" onClick={event => event.stopPropagation()}>
      <select
        value={category ?? ""}
        aria-label={`Category of ${host}`}
        title={category === null ? NO_CATEGORY_LABEL : categoryLabel(category)}
        onChange={event => {
          const value = event.target.value
          onChange(host, isSiteCategory(value) ? value : null)
        }}
        className={`h-5 max-w-full cursor-pointer rounded-full border px-2 text-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${style}`}
      >
        <option value="">{NO_CATEGORY_LABEL}</option>
        {SITE_CATEGORY_GROUPS.map(group => (
          <optgroup key={group.id} label={group.label}>
            {SITE_CATEGORIES.filter(c => c.group === group.id).map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          </optgroup>
        ))}
      </select>
    </span>
  )
}
