"use client"

import { AlertTriangle, Layers, Link2, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Stat } from "@/components/linked-stat"
import { SiteChip, rowButton, stop } from "@/components/linked-click"
import type { OverviewTarget } from "@/components/linked-overview-card"
import { formatDay, type CountedPasswordSummaryJson, type PasswordRowJson } from "@/lib/linked-input"

export type PasswordViewState =
  | { kind: "rows"; rows: PasswordRowJson[]; hasMore: boolean; partial: boolean }
  | { kind: "timeout" }

export type SummaryState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: CountedPasswordSummaryJson }

interface LinkedPasswordResultsProps {
  view: PasswordViewState
  summary: SummaryState
  onOverview: (login: string) => void
  /** Open the overview of a login with a view of its stored data (a site pressed) on top. */
  onDetail: (target: OverviewTarget) => void
  /** The same password, looked up on one site only. */
  onNarrowSite: (site: string) => void
  onFindLinked: (row: PasswordRowJson) => void
}

/** What a password opens: the counted summary of everything that uses it, then the logins that use it. */
export function LinkedPasswordResults({ view, summary, onOverview, onDetail, onNarrowSite, onFindLinked }: LinkedPasswordResultsProps) {
  const summaryAtLeast = summary.status === "ready" && summary.data.capped ? "at least " : ""
  return (
    <div className="flex flex-col gap-3">
      {summary.status === "loading" && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Counting…</div>
      )}
      {summary.status === "error" && <p className="text-xs text-amber-500">The counted summary did not finish: {summary.message}</p>}
      {summary.status === "ready" && (
        <div className="flex flex-col gap-2">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Counted from the table · every login and site, all time</div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            <Stat label="Rows" value={`${summaryAtLeast}${summary.data.rows.toLocaleString()}`} />
            <Stat label="Logins" value={`${summaryAtLeast}${summary.data.logins.toLocaleString()}`} />
            <Stat label="Sites" value={`${summaryAtLeast}${summary.data.sites.toLocaleString()}`} />
            <Stat label="First imported" value={formatDay(summary.data.first_at)} />
            <Stat label="Last imported" value={formatDay(summary.data.last_at)} />
          </div>
          {summary.data.capped && (
            <p className="text-[11px] text-muted-foreground">Very common: the count stopped at 100,000 matching rows, so these are lower bounds.</p>
          )}
          {summary.data.top_sites.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
              <span>Top sites (press one to look at this password there only):</span>
              {summary.data.top_sites.map(s => (
                s.domain
                  ? <span key={s.domain} className="inline-flex items-center gap-1"><SiteChip site={s.domain} onOpen={onNarrowSite} /><span>{s.rows.toLocaleString()}</span></span>
                  : <span key="(no site)">(no site) {s.rows.toLocaleString()}</span>
              ))}
            </div>
          )}
        </div>
      )}

      {view.kind === "timeout" && (
        <div className="flex items-start gap-2 rounded-md bg-amber-500/10 border border-amber-500/30 p-3">
          <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
          <p className="text-sm">This password is too common to scan in time. Narrow it with a site (under Options) and try again.</p>
        </div>
      )}

      {view.kind === "rows" && (
        <>
          <div className="flex flex-col gap-0.5">
            <h3 className="text-sm font-semibold">Logins that use it</h3>
            <p className="text-[11px] text-muted-foreground">
              {view.hasMore
                ? `Showing the first ${view.rows.length}; more exist. Raise "Logins to show" under Options to see more.`
                : `${view.rows.length} login${view.rows.length === 1 ? "" : "s"} listed. Press a login, or Overview, for everything the table holds on it.`}
            </p>
          </div>
          {view.partial && (
            <div className="flex items-start gap-2 rounded-md bg-amber-500/10 border border-amber-500/30 p-3">
              <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
              <p className="text-sm">The scan stopped at 100,000 matching rows, so this is the start of a longer list. Narrow it with a site (under Options) to see the rest.</p>
            </div>
          )}
          {view.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No login uses this password.</p>
          ) : (
            <div className="border rounded-lg overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/40">
                  <tr className="text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-3 py-1.5 font-medium">Login</th>
                    <th className="px-3 py-1.5 font-medium">Type</th>
                    <th className="px-3 py-1.5 font-medium text-right">Sites</th>
                    <th className="px-3 py-1.5 font-medium">Seen on</th>
                    <th className="px-3 py-1.5 font-medium text-right">Rows</th>
                    <th className="px-3 py-1.5 w-48" />
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((row, i) => (
                    <tr key={`${i}-${row.login}`} {...rowButton(() => onOverview(row.login), `Open the overview of ${row.login}`)} className="cursor-pointer border-t hover:bg-muted/30">
                      <td className="px-3 py-1.5 font-mono max-w-[220px] truncate" title={row.login}>
                        <button type="button" className="max-w-full truncate text-left underline-offset-2 hover:underline" onClick={e => { stop(e); onOverview(row.login) }}>{row.login}</button>
                      </td>
                      <td className="px-3 py-1.5 text-muted-foreground">{row.login_type || "—"}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{row.sites}</td>
                      <td className="px-3 py-1.5">
                        <div className="flex flex-wrap items-center gap-1">
                          {row.domains.map(d => <SiteChip key={d} site={d} onOpen={site => onDetail({ login: row.login, detail: { kind: "rows", login: row.login, site } })} />)}
                          {row.sites > row.domains.length && <span className="text-[10px] text-muted-foreground">+{row.sites - row.domains.length} more</span>}
                        </div>
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{row.rows}</td>
                      <td className="px-3 py-1.5 whitespace-nowrap">
                        <Button size="sm" variant="ghost" className="h-6 text-[11px]" title="Everything the table holds and links to this login" onClick={e => { stop(e); onOverview(row.login) }}>
                          <Layers className="mr-1 h-3 w-3" />Overview
                        </Button>
                        <Button size="sm" variant="ghost" className="h-6 text-[11px]" title="Look this login up as a login, pinned to its site when it has only one" onClick={e => { stop(e); onFindLinked(row) }}>
                          <Link2 className="mr-1 h-3 w-3" />Find linked
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}
