"use client"

import { useState } from "react"
import { ChevronDown, ChevronRight, Copy, Globe, KeyRound, Layers, Shuffle, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { AliasLine, CONFIDENCE_EDGE, ConfidenceBadge } from "@/components/linked-confidence"
import { SiteChip, rowButton, stop } from "@/components/linked-click"
import { PeekRows } from "@/components/linked-rows"
import type { LinkedCandidate, LinkedOverlap } from "@/lib/linked-input"
import type { SiteMark } from "@/lib/site-marks-input"

const ADDED_SITES_SHOWN = 6
const count = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`

/** What the candidate has in common with the login, as small facts: the passwords, the sites, and how many logins use them. */
export function OverlapChips({ overlap }: { overlap?: LinkedOverlap }) {
  if (!overlap || overlap.passwords === 0) return null
  const people = overlap.people < 99 && overlap.people < overlap.sharers ? `, ${overlap.people === 1 ? "1 person" : `${overlap.people} people`}` : ""
  const chip = "inline-flex items-center gap-1 rounded-md bg-muted/60 px-1.5 py-0.5 text-xs text-foreground/80"
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className={chip} title="Passwords of the login that this one also uses"><KeyRound className="h-3 w-3" />{overlap.passwords === 1 ? "1 shared password" : `${overlap.passwords} shared passwords`}</span>
      <span className={chip} title="The sites it uses a password of the login on"><Globe className="h-3 w-3" />{count(overlap.sites, "site")}</span>
      {overlap.sharers < 99 && (
        <span className={chip} title="How many logins use that password (the same name at other providers counted once as different people)">
          <Users className="h-3 w-3" />{count(overlap.sharers, "login")} {overlap.sharers === 1 ? "uses" : "use"} it{people}
        </span>
      )}
      {(overlap.variants ?? 0) > 0 && (
        <span className={chip} title="A changed form of a password of the login: weaker than the same password, so it never raises the level">
          <Shuffle className="h-3 w-3" />{(overlap.variants ?? 0) === 1 ? "a changed form of another password" : `changed forms of ${overlap.variants} passwords`}
        </span>
      )}
    </div>
  )
}

interface CandidateCardProps {
  c: LinkedCandidate
  /** The sites this login has that the searched login does not, once they are known. */
  added?: string[]
  marks?: Record<string, SiteMark>
  onOpen: (login: string) => void
  /** Copies the text it is given: the login, or a password in the rows of a site opened under the card. */
  onCopy: (text: string) => void
}

/**
 * One linked login, the same everywhere it is shown (the overview, a list row, a lookup): the level, the login, one sentence of why, the numbers as chips, and
 * the technical evidence a press away. The whole card opens the overview of the login.
 */
export function CandidateCard({ c, added, marks = {}, onOpen, onCopy }: CandidateCardProps) {
  const [details, setDetails] = useState(false)
  // A site pressed opens the rows of this login on it right here, under the card.
  const [peek, setPeek] = useState<string | null>(null)
  return (
    <div {...rowButton(() => onOpen(c.login), `Open the overview of ${c.login}`)} className={`flex cursor-pointer flex-wrap items-start gap-x-3 gap-y-2 border-l-4 px-4 py-3 transition-colors hover:bg-muted/30 focus-visible:bg-muted/30 focus-visible:outline-none ${CONFIDENCE_EDGE[c.confidence]}`}>
      <div className="flex min-w-[15rem] flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <ConfidenceBadge confidence={c.confidence} />
          <span className="break-all font-mono text-sm font-medium">{c.login}</span>
        </div>
        {c.reason && <p className="text-[13px] leading-snug text-foreground/90">{c.reason}</p>}
        <OverlapChips overlap={c.overlap} />
        <AliasLine aliases={c.aliases} onOpen={onOpen} />
        {added && added.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 text-xs">
            <span className="text-muted-foreground">Also on {count(added.length, "more site")}:</span>
            {added.slice(0, ADDED_SITES_SHOWN).map(site => (
              <SiteChip key={site} site={site} mark={marks[site]} active={peek === site} onOpen={s => setPeek(p => (p === s ? null : s))} />
            ))}
            {added.length > ADDED_SITES_SHOWN && <span className="text-muted-foreground">+{added.length - ADDED_SITES_SHOWN} more</span>}
          </div>
        )}
        {peek && <PeekRows login={c.login} site={peek} onCopy={onCopy} onClose={() => setPeek(null)} />}
        {c.evidence && (
          <div className="text-xs">
            <button
              type="button"
              aria-expanded={details}
              className="inline-flex items-center gap-0.5 rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              onClick={e => { stop(e); setDetails(v => !v) }}
            >
              {details ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}Details
            </button>
            {details && <p className="mt-1 text-muted-foreground">{c.evidence}</p>}
          </div>
        )}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Button size="sm" variant="outline" className="h-7 text-xs" title="Open the overview of this login" onClick={e => { stop(e); onOpen(c.login) }}>
          <Layers className="mr-1 h-3.5 w-3.5" />Open
        </Button>
        <Button size="icon" variant="ghost" className="h-7 w-7" title="Copy login" onClick={e => { stop(e); onCopy(c.login) }}>
          <Copy className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  )
}
