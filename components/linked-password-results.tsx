"use client"

import { Fragment, useState } from "react"
import { AlertTriangle, Layers } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Stat } from "@/components/linked-stat"
import { SiteChip, rowButton, stop } from "@/components/linked-click"
import { PeekRows } from "@/components/linked-rows"
import { Loading, SectionHead, TABLE } from "@/components/linked-ui"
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
  /** Open the overview of the login of a row, as the screen of the page. */
  onOverview: (row: PasswordRowJson) => void
  /** The same password, looked up on one site only. */
  onNarrowSite: (site: string) => void
  onCopy: (text: string) => void
}

/** What a password opens: the counted summary of everything that uses it, then the logins that use it. */
export function LinkedPasswordResults({ view, summary, onOverview, onNarrowSite, onCopy }: LinkedPasswordResultsProps) {
  // A site pressed in a row opens the rows of that login on it, right under the row.
  const [peek, setPeek] = useState<{ login: string; site: string } | null>(null)
  const summaryAtLeast = summary.status === "ready" && summary.data.capped ? "at least " : ""
  return (
    <div className="flex flex-col gap-3">
      {summary.status === "loading" && (
        <Loading what="Counting…" />
      )}
      {summary.status === "error" && <p className="text-sm text-amber-600 dark:text-amber-400">The counted summary did not finish: {summary.message}</p>}
      {summary.status === "ready" && (
        <div className="flex flex-col gap-2">
          <SectionHead title="Counted from the table" hint="Every login and site, all time." />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2">
            <Stat label="Rows" value={`${summaryAtLeast}${summary.data.rows.toLocaleString()}`} />
            <Stat label="Logins" value={`${summaryAtLeast}${summary.data.logins.toLocaleString()}`} />
            <Stat label="Sites" value={`${summaryAtLeast}${summary.data.sites.toLocaleString()}`} />
            <Stat label="First imported" value={formatDay(summary.data.first_at)} />
            <Stat label="Last imported" value={formatDay(summary.data.last_at)} />
          </div>
          {summary.data.capped && (
            <p className="text-xs text-muted-foreground">Very common: the count stopped at 100,000 matching rows, so these are lower bounds.</p>
          )}
          {summary.data.top_sites.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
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
          <SectionHead
            title="Logins that use it"
            hint={view.hasMore
              ? `Showing the first ${view.rows.length}; more exist. Raise "Logins to show" under Options to see more.`
              : `${view.rows.length} login${view.rows.length === 1 ? "" : "s"} listed. Press a login, or Overview, for everything the table holds on it.`}
          />
          {view.partial && (
            <div className="flex items-start gap-2 rounded-md bg-amber-500/10 border border-amber-500/30 p-3">
              <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
              <p className="text-sm">The scan stopped at 100,000 matching rows, so this is the start of a longer list. Narrow it with a site (under Options) to see the rest.</p>
            </div>
          )}
          {view.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No login uses this password.</p>
          ) : (
            <div className={TABLE.wrap}>
              <table className={TABLE.table}>
                <thead className={TABLE.head}>
                  <tr>
                    <th className={TABLE.th}>Login</th>
                    <th className={TABLE.th}>Type</th>
                    <th className={TABLE.thRight}>Sites</th>
                    <th className={TABLE.th}>Seen on</th>
                    <th className={TABLE.thRight}>Rows</th>
                    <th className="w-32 px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((row, i) => (
                    <Fragment key={`${i}-${row.login}`}>
                      <tr {...rowButton(() => onOverview(row), `Open the overview of ${row.login}`)} className={TABLE.rowOpen}>
                        <td className={`${TABLE.td} max-w-[240px] truncate font-mono font-medium`} title={row.login}>{row.login}</td>
                        <td className={`${TABLE.td} text-muted-foreground`}>{row.login_type || "—"}</td>
                        <td className={TABLE.tdRight}>{row.sites}</td>
                        <td className={TABLE.td}>
                          <div className="flex flex-wrap items-center gap-1">
                            {row.domains.map(d => (
                              <SiteChip key={d} site={d} active={peek?.login === row.login && peek.site === d} onOpen={site => setPeek(p => (p?.login === row.login && p.site === site ? null : { login: row.login, site }))} />
                            ))}
                            {row.sites > row.domains.length && <span className="text-xs text-muted-foreground">+{row.sites - row.domains.length} more</span>}
                          </div>
                        </td>
                        <td className={TABLE.tdRight}>{row.rows}</td>
                        <td className={`${TABLE.td} whitespace-nowrap text-right`}>
                          <Button size="sm" variant="outline" className="h-7 text-xs" title="Everything the table holds and links to this login, looked up for the other kind of login and pinned to its site when it has only one" onClick={e => { stop(e); onOverview(row) }}>
                            <Layers className="mr-1 h-3.5 w-3.5" />Overview
                          </Button>
                        </td>
                      </tr>
                      {peek?.login === row.login && (
                        <tr className="border-t bg-muted/20">
                          <td colSpan={6} className="px-4 py-3"><PeekRows login={row.login} site={peek.site} onCopy={onCopy} onClose={() => setPeek(null)} /></td>
                        </tr>
                      )}
                    </Fragment>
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
