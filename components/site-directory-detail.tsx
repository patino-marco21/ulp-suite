"use client"

import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { BreakdownBar, BreakdownLegend } from "@/components/breakdown-bar"
import { formatRelativeTimeInline } from "@/lib/format-relative-time"
import { breakdownNote, formatShare, pathsNote, type DirectorySite } from "@/lib/site-directory-input"

const ago = formatRelativeTimeInline

/** What the page knows about one row beyond the site: whether its split is being worked out or failed, and whether it is being counted again. */
export interface RowUi {
  breakdown: "idle" | "working" | "failed"
  error: string | null
  /** The paths with the most rows: whether they are being read, or the read failed (and why). */
  paths: "idle" | "working" | "failed"
  pathsError: string | null
  recounting: boolean
}

export const IDLE_UI: RowUi = { breakdown: "idle", error: null, paths: "idle", pathsError: null, recounting: false }

/** The wait for a split. A very broad site takes several seconds, so after four the note says so; it owns its timer so the page does not render for it. */
function WorkingNote({ label = "Working out the split…" }: { label?: string }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), 4000)
    return () => clearTimeout(id)
  }, [])
  return (
    <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
      <Loader2 className="h-3.5 w-3.5 animate-spin" />{label}{slow ? " A very broad site takes several seconds." : ""}
    </p>
  )
}

interface SiteDirectoryDetailProps {
  site: DirectorySite
  ui: RowUi
  onBreakdown: () => void
  onPaths: () => void
  onRecount: () => void
  onRemove: () => void
}

/** What an opened directory row adds to the Site Counts detail: when the numbers were taken, the split by login type, the site's history and its actions. */
export function SiteDirectoryDetail({ site, ui, onBreakdown, onPaths, onRecount, onRemove }: SiteDirectoryDetailProps) {
  const note = breakdownNote(site)
  const { paths } = site
  const staleNote = pathsNote(site)
  const { breakdown } = site

  return (
    <div className="space-y-3">
      <p className="text-[11px] text-muted-foreground">
        {site.counted_at ? `Counted ${ago(site.counted_at)}` : "Not counted yet. The next refresh counts it."}
        {site.count_error && !site.counted_at ? ` (${site.count_error})` : ""}
      </p>

      <div className="space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Paths with the most rows</p>
        {site.count === 0 && <p className="text-xs text-muted-foreground">No rows, so no paths.</p>}
        {site.count !== 0 && ui.paths === "working" && <WorkingNote label="Reading the paths…" />}
        {site.count !== 0 && ui.paths !== "working" && paths && paths.items.length > 0 && (
          <ul className="text-xs font-mono">
            {paths.items.map(item => (
              <li key={item.path} className="flex justify-between gap-4 py-0.5">
                <span className="truncate" title={item.path}>{item.path}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {item.count.toLocaleString()}
                  {paths.with_path > 0 && <span className="ml-2 inline-block w-12 text-right">{formatShare((item.count / paths.with_path) * 100)}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {site.count !== 0 && ui.paths !== "working" && paths && paths.items.length === 0 && (
          <p className="text-xs text-muted-foreground">No paths: every row is the bare host.</p>
        )}
        {paths && ui.paths !== "working" && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
            <span>
              {paths.with_path.toLocaleString()} row{paths.with_path === 1 ? "" : "s"} with a path · {paths.no_path.toLocaleString()} with the host only
              {paths.left_out > 0 ? ` · ${paths.left_out.toLocaleString()} left out (not an address)` : ""}. Read {ago(paths.at)}.{staleNote ? ` ${staleNote}` : ""}
            </span>
            <Button size="sm" variant="ghost" className="h-5 px-1.5 text-[10px]" onClick={onPaths}>Refresh</Button>
          </p>
        )}
        {ui.paths === "failed" && (
          <div className="flex flex-wrap items-center gap-2" role="alert">
            <span className="text-xs text-amber-600 dark:text-amber-400">{ui.pathsError ?? "The paths could not be read."}</span>
            <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={onPaths}>Try again</Button>
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Logins by type</p>
        {site.count === 0 && <p className="text-xs text-muted-foreground">No rows, so nothing to split.</p>}
        {site.count !== 0 && ui.breakdown === "working" && <WorkingNote />}
        {site.count !== 0 && ui.breakdown !== "working" && breakdown && (
          <div className="space-y-2">
            <BreakdownBar breakdown={breakdown} className="h-2.5" />
            <BreakdownLegend breakdown={breakdown} />
            <p className="text-[11px] text-muted-foreground">
              Worked out {ago(breakdown.at)}.{note ? ` ${note}` : ""}
            </p>
          </div>
        )}
        {ui.breakdown === "failed" && (
          <div className="flex flex-wrap items-center gap-2" role="alert">
            <span className="text-xs text-amber-600 dark:text-amber-400">{ui.error ?? "The split could not be worked out."}</span>
            <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={onBreakdown}>Try again</Button>
          </div>
        )}
      </div>

      <p className="text-[11px] text-muted-foreground">
        Added {ago(site.first_added_at)} · counted {site.times_counted.toLocaleString()} time{site.times_counted === 1 ? "" : "s"}
        {site.last_counted_at ? ` · last ${ago(site.last_counted_at)}` : ""}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" className="h-7 text-xs" disabled={ui.recounting} onClick={onRecount}>
          {ui.recounting && <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />}Recount
        </Button>
        <Button size="sm" variant="ghost" className="h-7 text-xs text-muted-foreground hover:text-red-500" onClick={onRemove}>Remove from the directory</Button>
      </div>
    </div>
  )
}
