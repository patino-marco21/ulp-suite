"use client"

import { Button } from "@/components/ui/button"
import { CategoryPicker, CategoryPillButton } from "@/components/category-picker"
import { PathsSection, Quiet, SplitSection, WorkingNote, type RowUi } from "@/components/site-directory-detail"
import type { StoredState } from "@/hooks/use-site-extras"
import type { SiteCategory } from "@/lib/site-categories-input"
import { breakdownNote, pathsNote, type DirectorySite } from "@/lib/site-directory-input"

interface SiteCountMoreProps {
  host: string
  /** The site as the directory keeps it; null until it has been read. */
  site: DirectorySite | null
  stored: StoredState
  ui: RowUi
  /** The count was made over an imported window: the paths and the split are not, and the row says so. */
  windowed: boolean
  onReload: () => void
  onPaths: () => void
  onBreakdown: () => void
  onCategory: (category: SiteCategory | null) => void
}

/**
 * What an opened Site Counts row shows under its numbers and its subdomains (the Site Directory's opened row shows the same blocks): the site's category, the
 * paths with the most rows, and the split of its logins by type. They are worked out when the row is opened, and kept in the directory, so a second opening
 * (here or there) is instant.
 */
export function SiteCountMore({ host, site, stored, ui, windowed, onReload, onPaths, onBreakdown, onCategory }: SiteCountMoreProps) {
  if (stored === "failed") {
    return (
      <div className="flex flex-wrap items-center gap-2 pt-1" role="alert">
        <span className="text-xs text-amber-600 dark:text-amber-400">The paths and the split could not be loaded.</span>
        <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={onReload}>Try again</Button>
      </div>
    )
  }
  if (stored === "missing") {
    return <Quiet>This site is no longer in the Site Directory, which keeps its paths and its split. Count it again to read them.</Quiet>
  }
  if (site === null) return <WorkingNote label="Loading the paths and the split…" />

  return (
    <div className="space-y-4 pt-1">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          Category
          <CategoryPicker value={site.category} title={`Move ${host} to`} onPick={onCategory}>
            <CategoryPillButton host={host} category={site.category} />
          </CategoryPicker>
        </div>
        {windowed && (
          <p className="text-xs text-muted-foreground">The paths and the split cover all of the site&apos;s rows, not only the ones imported in the window.</p>
        )}
      </div>
      <div className="grid gap-x-10 gap-y-5 lg:grid-cols-2">
        <PathsSection paths={site.paths} note={pathsNote(site)} empty={false} ui={ui} onPaths={onPaths} />
        <SplitSection breakdown={site.breakdown} note={breakdownNote(site)} empty={false} ui={ui} onBreakdown={onBreakdown} />
      </div>
    </div>
  )
}
