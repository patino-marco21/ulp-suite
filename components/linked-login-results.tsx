"use client"

import { useState } from "react"
import { AlertTriangle, ArrowRight, CheckCircle2, ChevronDown, ChevronUp, Copy, KeyRound, Layers, XCircle } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { AliasLine, ConfidenceBadge, LookupNotes, OverlapLine } from "@/components/linked-confidence"
import { SiteChip, rowButton, stop } from "@/components/linked-click"
import type { OverviewTarget } from "@/components/linked-overview-card"
import { filterCandidates, splitHints, type ConfidenceFilter, type LinkedRow } from "@/lib/linked-input"

interface LinkedLoginBlockProps {
  row: LinkedRow
  filter: ConfidenceFilter
  onCopy: (text: string, label: string) => void
  /** Opens the overview card of this login (fetched on demand, so a list of 100 does not open 100). */
  onOverview: (login: string) => void
  /** Open the overview of a login with a view of its stored data (a site pressed) on top. */
  onDetail: (target: OverviewTarget) => void
}

/**
 * One login of the run, on one line: the login, the best login linked to it with how sure that is, and how many more there are. The line opens into the
 * candidates with their evidence; Overview opens everything the table holds on the login.
 */
export function LinkedLoginBlock({ row, filter, onCopy, onOverview, onDetail }: LinkedLoginBlockProps) {
  const [open, setOpen] = useState(false)
  const [showWeak, setShowWeak] = useState(false)

  if ("failed" in row) {
    return (
      <div className="border border-destructive/30 rounded-lg px-4 py-2.5 flex items-center gap-3">
        <XCircle className="h-4 w-4 shrink-0 text-destructive" />
        <span className="flex-1 font-mono text-xs truncate">{row.login}</span>
        <span className="text-xs text-destructive shrink-0">{row.failed}</span>
      </div>
    )
  }

  const r = row.result
  const shown = filterCandidates(r.candidates, filter)
  const best = shown[0]
  // Under "All" the weak hints sit behind a button when something stronger is listed; a confidence filter already chose what to show.
  const hints = splitHints(shown)
  const listed = filter === "all" && hints.collapsed && !showWeak ? hints.strong : shown
  const hasDetail = shown.length > 0 || r.errors.length > 0 || r.login_sites.length > 0

  return (
    <div className="border rounded-lg overflow-hidden">
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => hasDetail && setOpen(o => !o)}
          aria-expanded={hasDetail ? open : undefined}
          title={hasDetail ? (open ? "Hide the evidence" : "Show every linked login and why it was suggested") : undefined}
          className={`flex-1 min-w-0 flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${hasDetail ? "hover:bg-muted/40 cursor-pointer" : "cursor-default"}`}
        >
          {shown.length > 0
            ? <CheckCircle2 className="h-4 w-4 shrink-0 text-green-500" />
            : <XCircle className="h-4 w-4 shrink-0 text-muted-foreground" />}
          <span className="flex flex-1 basis-0 min-w-0 items-center gap-1.5">
            <span className="font-mono text-xs truncate" title={r.login}>{r.login}</span>
            {row.withPassword && (
              <span className="shrink-0 text-muted-foreground" title="Looked up with the password written after it">
                <KeyRound className="h-3 w-3" />
              </span>
            )}
          </span>
          {best ? (
            <span className="flex flex-[1.2] basis-0 min-w-0 items-center gap-2">
              <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" />
              <span className="font-mono text-xs truncate" title={best.login}>{best.login}</span>
              <ConfidenceBadge confidence={best.confidence} />
              {shown.length > 1 && <span className="text-[11px] text-muted-foreground shrink-0">+{shown.length - 1} more</span>}
            </span>
          ) : (
            <span className="flex-[1.2] basis-0 text-xs text-muted-foreground">{filter === "all" ? "no linked login found" : `none at ${filter} confidence`}</span>
          )}
          {r.too_common && (
            <Badge variant="outline" className="text-[10px] shrink-0" title="So many sites and passwords that the matches cannot be tied to one person">too common</Badge>
          )}
          {r.errors.length > 0 && (
            <Badge variant="outline" className="text-[10px] shrink-0 text-amber-500 border-amber-500/40">
              <AlertTriangle className="mr-1 h-2.5 w-2.5" />{r.errors.length} step{r.errors.length === 1 ? "" : "s"} failed
            </Badge>
          )}
          {hasDetail && (open
            ? <ChevronUp className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            : <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />)}
        </button>
        <Button type="button" size="sm" variant="ghost" className="h-7 mr-2 text-[11px] shrink-0" title="Everything the table holds and links to this login" onClick={() => onOverview(r.login)}>
          <Layers className="mr-1 h-3 w-3" />Overview
        </Button>
      </div>

      {open && hasDetail && (
        <div className="border-t">
          {r.login_sites.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 px-4 py-1.5 text-[11px] text-muted-foreground bg-muted/20 border-b">
              <span>Known from</span>
              {r.login_sites.map(site => (
                <SiteChip key={site} site={site} onOpen={s => onDetail({ login: r.login, detail: { kind: "site", login: r.login, site: s } })} />
              ))}
              <span>{r.anchored ? ". Narrowed by the site or password given, so the matches are tighter." : ""}</span>
            </div>
          )}
          {((r.held_low ?? 0) > 0 || (r.common_passwords ?? 0) > 0 || r.rare_handle) && (
            <div className="flex flex-wrap items-center gap-2 px-4 py-1.5 border-b bg-muted/20">
              <LookupNotes heldLow={r.held_low} commonPasswords={r.common_passwords} rareHandle={r.rare_handle} />
            </div>
          )}
          {listed.map((c, i) => (
            <div key={`${i}-${c.login}`} {...rowButton(() => onOverview(c.login), `Open the overview of ${c.login}`)} className="flex cursor-pointer items-start gap-3 px-4 py-2 border-t first:border-t-0 hover:bg-muted/30">
              <ConfidenceBadge confidence={c.confidence} className="mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="font-mono text-xs break-all">{c.login}</div>
                <OverlapLine overlap={c.overlap} reason={c.reason} />
                <div className="text-[11px] text-muted-foreground mt-0.5">{c.evidence}</div>
                <AliasLine aliases={c.aliases} onOpen={onOverview} />
              </div>
              <Button size="sm" variant="ghost" className="h-6 text-[11px] shrink-0" title="Open the overview of this login" onClick={e => { stop(e); onOverview(c.login) }}>
                <Layers className="mr-1 h-3 w-3" />Open
              </Button>
              <Button size="icon" variant="ghost" className="h-5 w-5 shrink-0" title="Copy login" onClick={e => { stop(e); onCopy(c.login, "Login") }}>
                <Copy className="h-3 w-3" />
              </Button>
            </div>
          ))}
          {filter === "all" && hints.collapsed && (
            <div className="px-4 py-1.5 text-[11px] border-t bg-muted/20">
              <button type="button" className="text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => setShowWeak(v => !v)}>
                {showWeak ? "Hide the weaker hints" : `Show ${hints.weak.length} weaker hint${hints.weak.length === 1 ? "" : "s"}`}
              </button>
            </div>
          )}
          {r.candidates_total > r.candidates.length && (
            <div className="px-4 py-1.5 text-[10px] text-muted-foreground border-t bg-muted/20">
              Showing the {r.candidates.length} strongest of {r.candidates_total} candidates
            </div>
          )}
          {r.errors.length > 0 && (
            <div className="px-4 py-1.5 text-[11px] text-amber-500 border-t bg-amber-500/5">
              Did not finish: {r.errors.join("; ")}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
