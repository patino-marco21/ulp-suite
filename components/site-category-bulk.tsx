"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  SITE_CATEGORIES, SITE_CATEGORY_GROUPS, bulkSentence, isSiteCategory, type SiteCategory,
} from "@/lib/site-categories-input"

const TAKE_OFF = "__none__"

interface SiteCategoryBulkProps {
  /** How many sites the list holds as it is narrowed now: the number the person agrees to. */
  count: number
  busy: boolean
  /** Runs the change; the page sends `count` back to the server as what the person was shown. */
  onApply: (category: SiteCategory | null) => void
}

/**
 * "Put these in …": the way a whole narrowed list is sorted at once (search a word, then put every match in a category). The choice is not applied at
 * once: it asks first, in a sentence that names the number of sites and the category.
 */
export function SiteCategoryBulk({ count, busy, onApply }: SiteCategoryBulkProps) {
  const [pending, setPending] = useState<SiteCategory | null | undefined>(undefined)
  if (count === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Sort the sites in this list">
      {pending === undefined ? (
        <>
          <label htmlFor="bulk-category" className="text-muted-foreground">Sort these {count.toLocaleString()} site{count === 1 ? "" : "s"}:</label>
          <select
            id="bulk-category"
            value=""
            disabled={busy}
            onChange={event => {
              const value = event.target.value
              if (value === TAKE_OFF) setPending(null)
              else if (isSiteCategory(value)) setPending(value)
            }}
            className="h-7 rounded-md border bg-transparent px-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">Put them in…</option>
            {SITE_CATEGORY_GROUPS.map(group => (
              <optgroup key={group.id} label={group.label}>
                {SITE_CATEGORIES.filter(c => c.group === group.id).map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
              </optgroup>
            ))}
            <option value={TAKE_OFF}>Take the category off</option>
          </select>
        </>
      ) : (
        <>
          <span className="font-medium">{bulkSentence(count, pending)}</span>
          <Button size="sm" className="h-7 px-3 text-xs" disabled={busy} onClick={() => { onApply(pending); setPending(undefined) }}>Yes</Button>
          <Button size="sm" variant="outline" className="h-7 px-3 text-xs" disabled={busy} onClick={() => setPending(undefined)}>Cancel</Button>
        </>
      )}
    </div>
  )
}
