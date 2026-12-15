"use client"

import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { BreakdownBar, BreakdownLegend } from "@/components/breakdown-bar"
import { fmt } from "@/components/site-count-row"
import { Quiet, Section, WorkingNote } from "@/components/site-detail-parts"
import { SiteLink } from "@/components/site-link"
import { MarkNoteAction, type MarkSaver } from "@/components/site-mark-cell"
import { AddTagButton, TagChip, TagPicker } from "@/components/tag-menu"
import { formatRelativeTimeInline } from "@/lib/format-relative-time"
import { VALUE_PAGES_HINT, breakdownNote, formatShare, pathsNote, type Breakdown, type DirectorySite, type SitePaths, type SiteValuePages } from "@/lib/site-directory-input"
import type { SiteMark } from "@/lib/site-marks-input"
import { SITE_TAG_IDS, type SiteTag } from "@/lib/site-tags-input"

const ago = formatRelativeTimeInline

/** What the page knows about one row beyond the site: whether its split and its paths are being worked out or failed, and whether it is being counted again. */
export interface RowUi {
  breakdown: "idle" | "working" | "failed"
  error: string | null
  /** The paths with the most rows: whether they are being read, or the read failed (and why). */
  paths: "idle" | "working" | "failed"
  pathsError: string | null
  recounting: boolean
}

export const IDLE_UI: RowUi = { breakdown: "idle", error: null, paths: "idle", pathsError: null, recounting: false }

interface PathsSectionProps {
  paths: SitePaths | null
  /** How many of the site's rows sit on a value page, worked out alongside the paths; shown as a chip once there is at least one. */
  valuePages: SiteValuePages | null
  /** The sentence for paths read over another number of rows than the site has now (`pathsNote`); null when there is none. */
  note: string | null
  /** The site has no rows, so there is nothing to read. */
  empty: boolean
  ui: RowUi
  onPaths: () => void
}

/**
 * The paths with the most rows of a site, each with its rows, its share and the arrow that opens it; under them what they were read over, and Refresh and
 * Try again. The Site Directory's opened row and the Site Counts row show the same block. The value pages chip rides along: it is worked out in the same
 * read as the paths, so it needs no state and no button of its own, and says nothing while there is none (zero is not shown as a zero).
 */
export function PathsSection({ paths, valuePages, note, empty, ui, onPaths }: PathsSectionProps) {
  return (
    <Section
      title="Paths with the most rows"
      action={!empty && paths && ui.paths !== "working" ? (
        <Button size="sm" variant="ghost" className="h-6 px-2 text-xs text-muted-foreground" onClick={onPaths}>Refresh</Button>
      ) : undefined}
    >
      {empty && <Quiet>No rows, so no paths.</Quiet>}
      {!empty && ui.paths === "working" && <WorkingNote label="Reading the paths…" />}
      {!empty && ui.paths !== "working" && paths && paths.items.length > 0 && (
        <ul className="divide-y divide-border/60">
          {paths.items.map(item => (
            <li key={item.path} className="flex items-center justify-between gap-4 py-1">
              <span className="flex min-w-0 items-center gap-1">
                <span className="truncate font-mono text-xs" title={item.path}>{item.path}</span>
                <SiteLink address={item.path} />
              </span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {item.count.toLocaleString()}
                {paths.with_path > 0 && <span className="ml-2 inline-block w-12 text-right">{formatShare((item.count / paths.with_path) * 100)}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!empty && ui.paths !== "working" && paths && paths.items.length === 0 && <Quiet>No paths: every row is the bare host.</Quiet>}
      {paths && ui.paths !== "working" && (
        <p className="text-xs text-muted-foreground">
          {paths.with_path.toLocaleString()} with a path · {paths.no_path.toLocaleString()} host only
          {paths.left_out > 0 ? ` · ${paths.left_out.toLocaleString()} left out (not an address)` : ""} · read {ago(paths.at)}.{note ? ` ${note}` : ""}
        </p>
      )}
      {!empty && valuePages && valuePages.count >= 1 && (
        <span
          title={VALUE_PAGES_HINT}
          className="mt-1 inline-flex h-5 items-center gap-1.5 rounded-full border bg-muted/40 px-2 text-[11px] leading-none text-muted-foreground"
        >
          {valuePages.count.toLocaleString()} on value pages
        </span>
      )}
      {ui.paths === "failed" && (
        <div className="flex flex-wrap items-center gap-2" role="alert">
          <span className="text-xs text-amber-600 dark:text-amber-400">{ui.pathsError ?? "The paths could not be read."}</span>
          <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={onPaths}>Try again</Button>
        </div>
      )}
    </Section>
  )
}

interface SplitSectionProps {
  breakdown: Breakdown | null
  /** The sentence for a split made over another number of rows than the site has now (`breakdownNote`); null when there is none. */
  note: string | null
  /** The site has no rows, so there is nothing to split. */
  empty: boolean
  ui: RowUi
  onBreakdown: () => void
}

/** The split of a site's logins by type across the width, with when it was worked out, and Try again. Shared by the Site Directory and Site Counts. */
export function SplitSection({ breakdown, note, empty, ui, onBreakdown }: SplitSectionProps) {
  return (
    <Section title="Logins by type">
      {empty && <Quiet>No rows, so nothing to split.</Quiet>}
      {!empty && ui.breakdown === "working" && <WorkingNote label="Working out the split…" />}
      {!empty && ui.breakdown !== "working" && breakdown && (
        <div className="space-y-2">
          <BreakdownBar breakdown={breakdown} className="h-2.5" />
          <BreakdownLegend breakdown={breakdown} />
          <p className="text-xs text-muted-foreground">
            Worked out {ago(breakdown.at)}.{note ? ` ${note}` : ""}
          </p>
        </div>
      )}
      {ui.breakdown === "failed" && (
        <div className="flex flex-wrap items-center gap-2" role="alert">
          <span className="text-xs text-amber-600 dark:text-amber-400">{ui.error ?? "The split could not be worked out."}</span>
          <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={onBreakdown}>Try again</Button>
        </div>
      )}
    </Section>
  )
}

interface SiteDirectoryDetailProps {
  site: DirectorySite
  /** The site's mark: its whole note is shown first (the row shows a line of it). */
  mark: SiteMark | null
  ui: RowUi
  /** Saves a change of the site's mark: the opened row can then add a note or edit the one there is. */
  onMarkChange?: MarkSaver
  /** Adds and takes off tags of this site; without it the tags are shown and cannot be changed. */
  onTagsChange?: (add: SiteTag[], remove: SiteTag[]) => void
  onBreakdown: () => void
  onPaths: () => void
  onRecount: () => void
  onRemove: () => void
}

/**
 * What an opened Site Directory row shows, top to bottom: the note of its mark, how many rows it has and where (with when that was counted and Recount),
 * the subdomains and the paths with the most rows side by side, the split of its logins by type across the width, and last its history and Remove.
 */
export function SiteDirectoryDetail({ site, mark, ui, onMarkChange, onTagsChange, onBreakdown, onPaths, onRecount, onRemove }: SiteDirectoryDetailProps) {
  const note = breakdownNote(site)
  const { breakdown, paths } = site
  const staleNote = pathsNote(site)
  const subs = site.top_subdomains

  return (
    <div className="space-y-5">
      {mark?.note && (
        <div className="flex items-start justify-between gap-3 rounded-md border bg-background/60 px-3 py-2">
          <div className="min-w-0">
            <p className="whitespace-pre-wrap break-words text-sm">{mark.note}</p>
            {mark.updated_by && mark.updated_at && (
              <p className="mt-1 text-xs text-muted-foreground">{mark.updated_by}, {ago(mark.updated_at)}</p>
            )}
          </div>
          {onMarkChange && <MarkNoteAction host={site.host} mark={mark} onChange={onMarkChange} />}
        </div>
      )}
      {!mark?.note && onMarkChange && (
        <div className="-ml-2"><MarkNoteAction host={site.host} mark={mark} onChange={onMarkChange} /></div>
      )}

      <div className="flex flex-wrap items-center gap-1.5" aria-label={`Tags of ${site.host}`}>
        <span className="mr-1 text-xs text-muted-foreground">Tags</span>
        {site.tags.map(tag => <TagChip key={tag} tag={tag} onRemove={onTagsChange ? () => onTagsChange([], [tag]) : undefined} />)}
        {site.tags.length === 0 && !onTagsChange && <span className="text-xs text-muted-foreground">None</span>}
        {onTagsChange && (
          <TagPicker
            title={`Add a tag to ${site.host}`}
            offer={SITE_TAG_IDS.filter(tag => !site.tags.includes(tag))}
            onPick={tag => onTagsChange([tag], [])}
          >
            <AddTagButton label={site.tags.length === 0 ? "Add a tag" : "Add"} />
          </TagPicker>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <p className="text-sm">
          <span className="font-semibold tabular-nums">{fmt(site.count)}</span> rows
          {site.count !== null && site.count > 0 && (
            <span className="text-muted-foreground">
              {" · "}<span className="tabular-nums">{fmt(site.host_count)}</span> on the site itself
              {site.subdomain_count === null
                ? " · subdomains not counted"
                : <>{" · "}<span className="tabular-nums">{fmt(site.subdomain_count)}</span> on {fmt(site.subdomains)} subdomain{site.subdomains === 1 ? "" : "s"}</>}
            </span>
          )}
        </p>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span>
            {site.counted_at ? `Counted ${ago(site.counted_at)}` : "Not counted yet. The next refresh counts it."}
            {site.count_error && !site.counted_at ? ` (${site.count_error})` : ""}
          </span>
          <Button size="sm" variant="outline" className="h-7 text-xs" disabled={ui.recounting} onClick={onRecount}>
            {ui.recounting && <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />}Recount
          </Button>
        </div>
      </div>

      <div className="grid gap-x-10 gap-y-5 lg:grid-cols-2">
        <Section
          title="Subdomains with the most rows"
          hint={site.subdomains !== null && site.subdomains > subs.length && subs.length > 0 ? `${subs.length} of ${site.subdomains.toLocaleString()}` : undefined}
        >
          {site.count === 0 ? (
            <Quiet>No rows.</Quiet>
          ) : subs.length > 0 ? (
            <ul className="divide-y divide-border/60">
              {subs.map(s => (
                <li key={s.domain} className="flex items-center justify-between gap-4 py-1">
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="truncate font-mono text-xs" title={s.domain}>{s.domain}</span>
                    <SiteLink host={s.domain} />
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{s.count.toLocaleString()}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Quiet>{site.subdomain_count === null ? "Not counted yet." : "No subdomains."}</Quiet>
          )}
        </Section>

        <PathsSection paths={paths} valuePages={site.value_pages} note={staleNote} empty={site.count === 0} ui={ui} onPaths={onPaths} />
      </div>

      <SplitSection breakdown={breakdown} note={note} empty={site.count === 0} ui={ui} onBreakdown={onBreakdown} />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs text-muted-foreground">
        <span>
          Added {ago(site.first_added_at)} · counted {site.times_counted.toLocaleString()} time{site.times_counted === 1 ? "" : "s"}
          {site.last_counted_at ? ` · last ${ago(site.last_counted_at)}` : ""}
        </span>
        <Button size="sm" variant="ghost" className="h-7 text-xs text-muted-foreground hover:text-red-500" onClick={onRemove}>Remove from the directory</Button>
      </div>
    </div>
  )
}
