"use client"

import { HelpCircle } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { Confidence } from "@/lib/linked-input"

export const CONFIDENCE_CLASS: Record<Confidence, string> = {
  high: "border-green-500/40 bg-green-500/10 text-green-600 dark:text-green-400",
  medium: "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400",
  low: "border-border bg-muted text-muted-foreground",
}

/** The colour of the left edge of a card, so a column of them can be read down the page. */
export const CONFIDENCE_EDGE: Record<Confidence, string> = {
  high: "border-l-green-500",
  medium: "border-l-amber-500",
  low: "border-l-border",
}

const METER: Record<Confidence, number> = { high: 3, medium: 2, low: 1 }

/** The three levels in plain words: a group heading and what the level says about the login. */
export const CONFIDENCE_GROUP: Record<Confidence, { title: string; gist: string }> = {
  high: { title: "Likely the same person", gist: "Shares a password with this login on many sites, and few people use that password." },
  medium: { title: "Possibly the same person", gist: "Shares a password with this login on a few sites, or a password almost nobody else uses." },
  low: { title: "Weak hints", gist: "A password many people use, a changed form of a password, or only the same name. Worth a look, not proof." },
}

/** What each level means in the words of the evidence (lib/login-association.ts, confidenceOf): the sites it uses a password of the login on, against how many people use that password. */
export const CONFIDENCE_MEANING: Record<Confidence, string> = {
  high: "it uses a password of the login on ten or more sites, or two of its passwords, and few people use that password or it is on twice as many sites as people",
  medium: "it uses a password of the login on three or more sites, as many sites as people who use it, or a password almost nobody else uses",
  low: "a weak hint: a few sites on a password that many people use, a changed form of a password, or only the same name",
}

/** The level as a word and a three-step meter, so it does not rest on colour alone. */
export function ConfidenceBadge({ confidence, className = "" }: { confidence: Confidence; className?: string }) {
  const steps = METER[confidence]
  return (
    <span
      title={`${confidence}: ${CONFIDENCE_MEANING[confidence]}`}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium capitalize ${CONFIDENCE_CLASS[confidence]} ${className}`}
    >
      <span aria-hidden className="flex items-end gap-px">
        {[1, 2, 3].map(i => <span key={i} className={`w-[3px] rounded-[1px] bg-current ${i === 1 ? "h-1.5" : i === 2 ? "h-2" : "h-2.5"} ${i <= steps ? "" : "opacity-25"}`} />)}
      </span>
      {confidence}
    </span>
  )
}

/** What a lookup held back or left out, said in the open: links held at low by the many-sites rule, and passwords too common to say anything. */
export function LookupNotes({ heldLow, commonPasswords, rareHandle }: { heldLow?: number; commonPasswords?: number; rareHandle?: boolean }) {
  const held = heldLow ?? 0
  const common = commonPasswords ?? 0
  if (held === 0 && common === 0 && !rareHandle) return null
  return (
    <>
      {held > 0 && (
        <Badge variant="outline" className="border-amber-500/40 text-xs font-normal text-amber-600 dark:text-amber-400" title="This login is on more than 5 sites, so it may be several people: every link stays low until a site or a password pins it. Use Link by this site on a site in the Sites tab.">
          {held} link{held === 1 ? "" : "s"} held at low: not pinned to a site
        </Badge>
      )}
      {rareHandle && (
        <Badge variant="outline" className="border-green-500/40 text-xs font-normal text-green-600 dark:text-green-400" title="The name is 12 characters or more and one or two addresses carry it, so it is one person: the many-sites rule did not hold its links at low">
          rare name
        </Badge>
      )}
      {common > 0 && (
        <Badge variant="outline" className="text-xs font-normal" title="Used by 300 or more logins, so it says nothing about who the login is: it was left out">
          {common} common password{common === 1 ? "" : "s"} left out
        </Badge>
      )}
    </>
  )
}

/** The same person written another way (another provider, a separator, a number at the end), beside the entry instead of listed apart. */
export function AliasLine({ aliases, onOpen }: { aliases?: string[]; onOpen?: (login: string) => void }) {
  if (!aliases || aliases.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
      <span>Also seen as</span>
      {aliases.map(a => (
        onOpen
          ? <button key={a} type="button" title="Open the overview of this login" className="break-all rounded font-mono underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" onClick={e => { e.stopPropagation(); onOpen(a) }}>{a}</button>
          : <span key={a} className="break-all font-mono">{a}</span>
      ))}
    </div>
  )
}

/** The three levels, each as its badge and one plain sentence. Shown on the empty page and behind "How sure?". */
export function ConfidenceGuide() {
  return (
    <div className="flex flex-col gap-2.5">
      {(["high", "medium", "low"] as const).map(level => (
        <div key={level} className="flex items-start gap-3">
          <ConfidenceBadge confidence={level} className="mt-0.5 w-[4.5rem] justify-center" />
          <div className="min-w-0 text-sm">
            <div className="font-medium">{CONFIDENCE_GROUP[level].title}</div>
            <div className="text-xs text-muted-foreground">{CONFIDENCE_GROUP[level].gist}</div>
          </div>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">These are guesses from shared passwords: each login says why it was suggested, and none is proof.</p>
    </div>
  )
}

/** "How sure?": the three levels on demand, where the levels are shown. */
export function HowSure() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex items-center gap-1 rounded text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
          <HelpCircle className="h-3.5 w-3.5" />How sure?
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] max-w-[90vw]">
        <ConfidenceGuide />
      </PopoverContent>
    </Popover>
  )
}
