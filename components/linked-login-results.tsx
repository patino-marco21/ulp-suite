"use client"

import { useState } from "react"
import { AlertTriangle, ArrowRight, CheckCircle2, ChevronDown, ChevronUp, KeyRound, Layers, XCircle } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ConfidenceBadge, LookupNotes } from "@/components/linked-confidence"
import { CandidateCard } from "@/components/linked-candidate"
import { SiteChip } from "@/components/linked-click"
import { PeekRows } from "@/components/linked-rows"
import { filterCandidates, splitHints, type ConfidenceFilter, type LinkedRow } from "@/lib/linked-input"

interface LinkedLoginBlockProps {
  row: LinkedRow
  filter: ConfidenceFilter
  onCopy: (text: string, label: string) => void
  /** Opens the overview of a login as the screen of the page (fetched on demand, so a list of 100 does not open 100). */
  onOverview: (login: string) => void
}

/**
 * One login of the run, on one line: the login, the best login linked to it with how sure that is, and how many more there are. The line opens into the
 * candidates with their evidence; Overview opens everything the table holds on the login.
 */
export function LinkedLoginBlock({ row, filter, onCopy, onOverview }: LinkedLoginBlockProps) {
  const [open, setOpen] = useState(false)
  // A site pressed in "Known from" opens the rows of the login on it right under the chips.
  const [peek, setPeek] = useState<string | null>(null)
  const [showWeak, setShowWeak] = useState(false)

  if ("failed" in row) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-destructive/30 px-4 py-3">
        <XCircle className="h-4 w-4 shrink-0 text-destructive" />
        <span className="flex-1 truncate font-mono text-sm">{row.login}</span>
        <span className="shrink-0 text-xs text-destructive">{row.failed}</span>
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
    <div className="overflow-hidden rounded-lg border">
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => hasDetail && setOpen(o => !o)}
          aria-expanded={hasDetail ? open : undefined}
          title={hasDetail ? (open ? "Hide the linked logins" : "Show every linked login and why it was suggested") : undefined}
          className={`flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:bg-muted/40 ${hasDetail ? "cursor-pointer hover:bg-muted/40" : "cursor-default"}`}
        >
          {shown.length > 0
            ? <CheckCircle2 className="h-4 w-4 shrink-0 text-green-500" />
            : <XCircle className="h-4 w-4 shrink-0 text-muted-foreground" />}
          <span className="flex min-w-[11rem] flex-1 basis-[11rem] items-center gap-1.5">
            <span className="truncate font-mono text-sm" title={r.login}>{r.login}</span>
            {row.withPassword && (
              <span className="shrink-0 text-muted-foreground" title="Looked up with the password written after it">
                <KeyRound className="h-3.5 w-3.5" />
              </span>
            )}
          </span>
          {best ? (
            <span className="flex min-w-[15rem] flex-[1.2] basis-[15rem] items-center gap-2">
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate font-mono text-sm" title={best.login}>{best.login}</span>
              <ConfidenceBadge confidence={best.confidence} />
              {shown.length > 1 && <span className="shrink-0 text-xs text-muted-foreground">+{shown.length - 1} more</span>}
            </span>
          ) : (
            <span className="min-w-[15rem] flex-[1.2] basis-[15rem] text-sm text-muted-foreground">{filter === "all" ? "no linked login found" : `none at ${filter} confidence`}</span>
          )}
          {r.too_common && (
            <Badge variant="outline" className="shrink-0 text-xs font-normal" title="So many sites and passwords that the matches cannot be tied to one person">too common</Badge>
          )}
          {r.errors.length > 0 && (
            <Badge variant="outline" className="shrink-0 border-amber-500/40 text-xs font-normal text-amber-600 dark:text-amber-400">
              <AlertTriangle className="mr-1 h-3 w-3" />{r.errors.length} step{r.errors.length === 1 ? "" : "s"} failed
            </Badge>
          )}
          {hasDetail && (open
            ? <ChevronUp className="ml-auto h-4 w-4 shrink-0 text-muted-foreground" />
            : <ChevronDown className="ml-auto h-4 w-4 shrink-0 text-muted-foreground" />)}
        </button>
        <Button type="button" size="sm" variant="outline" className="mr-3 h-7 shrink-0 text-xs" title="Everything the table holds and links to this login" onClick={() => onOverview(r.login)}>
          <Layers className="mr-1 h-3.5 w-3.5" />Overview
        </Button>
      </div>

      {open && hasDetail && (
        <div className="border-t">
          {r.login_sites.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-b bg-muted/20 px-4 py-2 text-xs text-muted-foreground">
              <span>Known from</span>
              {r.login_sites.map(site => (
                <SiteChip key={site} site={site} active={peek === site} onOpen={s => setPeek(p => (p === s ? null : s))} />
              ))}
              {r.anchored && <span>Narrowed by the site or password given, so the matches are tighter.</span>}
            </div>
          )}
          {peek && <div className="border-b px-4 py-3"><PeekRows login={r.login} site={peek} onCopy={text => onCopy(text, "Password")} onClose={() => setPeek(null)} /></div>}
          {((r.held_low ?? 0) > 0 || (r.common_passwords ?? 0) > 0 || r.rare_handle) && (
            <div className="flex flex-wrap items-center gap-2 border-b bg-muted/20 px-4 py-2">
              <LookupNotes heldLow={r.held_low} commonPasswords={r.common_passwords} rareHandle={r.rare_handle} />
            </div>
          )}
          <div className="divide-y">
            {listed.map((c, i) => (
              <CandidateCard key={`${i}-${c.login}`} c={c} onOpen={onOverview} onCopy={text => onCopy(text, text === c.login ? "Login" : "Password")} />
            ))}
          </div>
          {filter === "all" && hints.collapsed && (
            <div className="border-t bg-muted/20 px-4 py-2 text-xs">
              <button type="button" className="text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => setShowWeak(v => !v)}>
                {showWeak ? "Hide the weaker hints" : `Show ${hints.weak.length} weaker hint${hints.weak.length === 1 ? "" : "s"}`}
              </button>
            </div>
          )}
          {r.candidates_total > r.candidates.length && (
            <div className="border-t bg-muted/20 px-4 py-2 text-xs text-muted-foreground">
              Showing the {r.candidates.length} strongest of {r.candidates_total} candidates
            </div>
          )}
          {r.errors.length > 0 && (
            <div className="border-t bg-amber-500/5 px-4 py-2 text-xs text-amber-600 dark:text-amber-400">
              Did not finish: {r.errors.join("; ")}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
