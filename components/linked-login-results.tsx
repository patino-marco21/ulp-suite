"use client"

import { useState } from "react"
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Copy, Layers, XCircle } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { filterCandidates, type Confidence, type ConfidenceFilter, type LinkedRow } from "@/lib/linked-input"

const CONFIDENCE_CLASS: Record<Confidence, string> = {
  high: "bg-green-500/10 text-green-500 border-green-500/30",
  medium: "bg-amber-500/10 text-amber-500 border-amber-500/30",
  low: "bg-muted text-muted-foreground border-border",
}

interface LinkedLoginBlockProps {
  row: LinkedRow
  filter: ConfidenceFilter
  onCopy: (text: string, label: string) => void
  /** Opens the overview card of this login (fetched on demand, so a list of 100 does not open 100). */
  onOverview: (login: string) => void
}

/** One login of the run: its candidates with the confidence and the evidence, the notes the answer carries, or why the lookup failed. */
export function LinkedLoginBlock({ row, filter, onCopy, onOverview }: LinkedLoginBlockProps) {
  const [open, setOpen] = useState(false)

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
  const hasDetail = shown.length > 0 || r.errors.length > 0 || r.login_sites.length > 0

  return (
    <div className="border rounded-lg overflow-hidden">
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => hasDetail && setOpen(o => !o)}
          className={`flex-1 min-w-0 flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${hasDetail ? "hover:bg-muted/40 cursor-pointer" : "cursor-default"}`}
        >
          {shown.length > 0
            ? <CheckCircle2 className="h-4 w-4 shrink-0 text-green-500" />
            : <XCircle className="h-4 w-4 shrink-0 text-muted-foreground" />}
          <span className="flex-1 font-mono text-xs truncate">{r.login}</span>
          {r.too_common && <Badge variant="outline" className="text-[10px] shrink-0">too common</Badge>}
          {r.anchored && <Badge variant="outline" className="text-[10px] shrink-0">anchored</Badge>}
          {r.errors.length > 0 && (
            <Badge variant="outline" className="text-[10px] shrink-0 text-amber-500 border-amber-500/40">
              <AlertTriangle className="mr-1 h-2.5 w-2.5" />{r.errors.length} step{r.errors.length === 1 ? "" : "s"} failed
            </Badge>
          )}
          {shown.length > 0
            ? <Badge variant="secondary" className="text-xs shrink-0">{shown.length} linked</Badge>
            : <span className="text-xs text-muted-foreground shrink-0">none found</span>}
          {hasDetail && (open
            ? <ChevronUp className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            : <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />)}
        </button>
        <Button type="button" size="sm" variant="ghost" className="h-7 mr-2 text-[11px] shrink-0" title="What the table holds for this login" onClick={() => onOverview(r.login)}>
          <Layers className="mr-1 h-3 w-3" />Overview
        </Button>
      </div>

      {open && hasDetail && (
        <div className="border-t">
          {r.login_sites.length > 0 && (
            <div className="px-4 py-1.5 text-[11px] text-muted-foreground bg-muted/20 border-b">
              Known from {r.login_sites.join(", ")}
            </div>
          )}
          {shown.map((c, i) => (
            <div key={`${i}-${c.login}`} className="flex items-start gap-3 px-4 py-2 border-t first:border-t-0 hover:bg-muted/20">
              <Badge variant="outline" className={`text-[10px] shrink-0 mt-0.5 ${CONFIDENCE_CLASS[c.confidence]}`}>{c.confidence}</Badge>
              <div className="flex-1 min-w-0">
                <div className="font-mono text-xs break-all">{c.login}</div>
                <div className="text-[11px] text-muted-foreground mt-0.5">{c.evidence}</div>
              </div>
              <Button size="sm" variant="ghost" className="h-6 text-[11px] shrink-0" title="Open the overview of this login" onClick={() => onOverview(c.login)}>
                <Layers className="mr-1 h-3 w-3" />Open
              </Button>
              <Button size="icon" variant="ghost" className="h-5 w-5 shrink-0" title="Copy login" onClick={() => onCopy(c.login, "Login")}>
                <Copy className="h-3 w-3" />
              </Button>
            </div>
          ))}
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
