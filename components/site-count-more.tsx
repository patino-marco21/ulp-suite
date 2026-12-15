"use client"

import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { CategoryPicker, CategoryPillButton } from "@/components/category-picker"
import { PathsSection, SplitSection, type RowUi } from "@/components/site-directory-detail"
import { Quiet, Section, WorkingNote } from "@/components/site-detail-parts"
import type { StoredState } from "@/hooks/use-site-extras"
import type { SiteCategory } from "@/lib/site-categories-input"
import { breakdownNote, pathsNote, type DirectorySite } from "@/lib/site-directory-input"

interface SiteCountPartsProps {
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

/** The three places of an opened Site Counts row that the directory's record fills (see `SiteRowDetail`). */
export interface SiteCountParts {
  /** At the right end of the line of numbers: the category. */
  meta: ReactNode
  /** Next to the subdomains: the paths with the most rows. */
  beside: ReactNode
  /** Under both, across the width: the split of the logins by type. */
  below: ReactNode
}

/** The block that stands in the paths' place while their record is being read, could not be read, or is gone. */
function PathsStandIn({ children }: { children: ReactNode }) {
  return <Section title="Paths with the most rows">{children}</Section>
}

/**
 * What an opened Site Counts row adds to the Site Directory's opened row, in the same places: the site's category beside the numbers, the paths with the
 * most rows beside the subdomains, and the split of its logins by type under them (design: docs/superpowers/specs/2026-12-06-site-counts-row-layout-design.md).
 * They are worked out when the row is opened and kept in the directory, so a second opening (here or there) is instant.
 */
export function siteCountParts({ host, site, stored, ui, windowed, onReload, onPaths, onBreakdown, onCategory }: SiteCountPartsProps): SiteCountParts {
  if (stored === "failed") {
    return {
      meta: null,
      below: null,
      beside: (
        <PathsStandIn>
          <div className="flex flex-wrap items-center gap-2" role="alert">
            <span className="text-xs text-amber-600 dark:text-amber-400">The paths and the split could not be loaded.</span>
            <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={onReload}>Try again</Button>
          </div>
        </PathsStandIn>
      ),
    }
  }
  if (stored === "missing") {
    return {
      meta: null,
      below: null,
      beside: <PathsStandIn><Quiet>This site is no longer in the Site Directory, which keeps its paths and its split. Count it again to read them.</Quiet></PathsStandIn>,
    }
  }
  if (site === null) {
    return { meta: null, below: null, beside: <PathsStandIn><WorkingNote label="Loading the paths and the split…" /></PathsStandIn> }
  }

  return {
    meta: (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        Category
        <CategoryPicker value={site.category} title={`Move ${host} to`} onPick={onCategory} align="end">
          <CategoryPillButton host={host} category={site.category} />
        </CategoryPicker>
      </div>
    ),
    beside: <PathsSection paths={site.paths} valuePages={site.value_pages} note={pathsNote(site)} empty={false} ui={ui} onPaths={onPaths} />,
    below: (
      <>
        <SplitSection breakdown={site.breakdown} note={breakdownNote(site)} empty={false} ui={ui} onBreakdown={onBreakdown} />
        {windowed && (
          <p className="text-xs text-muted-foreground">The paths and the split cover all of the site&apos;s rows, not only the ones imported in the window.</p>
        )}
      </>
    ),
  }
}
