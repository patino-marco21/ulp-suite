import { Badge } from "@/components/ui/badge"
import type { Confidence, LinkedOverlap } from "@/lib/linked-input"

export const CONFIDENCE_CLASS: Record<Confidence, string> = {
  high: "bg-green-500/10 text-green-500 border-green-500/30",
  medium: "bg-amber-500/10 text-amber-500 border-amber-500/30",
  low: "bg-muted text-muted-foreground border-border",
}

/** What each level means in the words of the evidence (lib/login-association.ts, confidenceOf): the sites it uses a password of the login on, against how many people use that password. */
export const CONFIDENCE_MEANING: Record<Confidence, string> = {
  high: "it uses a password of the login on ten or more sites, or two of its passwords, and few people use that password or it is on twice as many sites as people",
  medium: "it uses a password of the login on three or more sites, as many sites as people who use it, or a password almost nobody else uses",
  low: "a weak hint: a few sites on a password that many people use, a changed form of a password, or only the same name",
}

export function ConfidenceBadge({ confidence, className = "" }: { confidence: Confidence; className?: string }) {
  return (
    <Badge variant="outline" title={`${confidence}: ${CONFIDENCE_MEANING[confidence]}`} className={`text-[10px] shrink-0 ${CONFIDENCE_CLASS[confidence]} ${className}`}>
      {confidence}
    </Badge>
  )
}

/** What the candidate has in common with the login, in numbers: the sites it uses a password of the login on and how many logins (and different people) use that password; under it, why that is the level it has. */
export function OverlapLine({ overlap, reason }: { overlap?: LinkedOverlap; reason?: string }) {
  if (!overlap || overlap.passwords === 0) return reason ? <div className="mt-0.5 text-[11px] text-muted-foreground">{reason}</div> : null
  const s = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`
  return (
    <>
      <div className="mt-0.5 text-[11px] text-foreground/80" title="The sites it uses a password of the login on, and how many logins use that password (the same name at other providers counted once as different people)">
        Uses {overlap.passwords === 1 ? "a password" : `${overlap.passwords} passwords`} of the login on {s(overlap.sites, "site")}
        {overlap.sharers < 99 ? ` · ${s(overlap.sharers, "login")} use${overlap.sharers === 1 ? "s" : ""} it` : ""}
        {overlap.people < 99 && overlap.people < overlap.sharers ? `, ${s(overlap.people, "different person").replace("persons", "people")}` : ""}
        {(overlap.variants ?? 0) > 0 ? ` · also a changed form of ${(overlap.variants ?? 0) === 1 ? "another password" : `${overlap.variants} passwords`}` : ""}
      </div>
      {reason && <div className="text-[11px] text-muted-foreground" title="Why it has this level">{reason}</div>}
    </>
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
        <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-500" title="This login is on more than 5 sites, so it may be several people: every link stays low until a site or a password pins it. Use Link by this site on a site below.">
          {held} link{held === 1 ? "" : "s"} held at low: not pinned to a site
        </Badge>
      )}
      {rareHandle && (
        <Badge variant="outline" className="text-[10px] border-green-500/40 text-green-600" title="The name is 12 characters or more and one or two addresses carry it, so it is one person: the many-sites rule did not hold its links at low">
          rare name
        </Badge>
      )}
      {common > 0 && (
        <Badge variant="outline" className="text-[10px]" title="Used by 300 or more logins, so it says nothing about who the login is: it was left out">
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
    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
      <span>Also seen as</span>
      {aliases.map(a => (
        onOpen
          ? <button key={a} type="button" title="Open the overview of this login" className="break-all font-mono underline-offset-2 hover:text-foreground hover:underline" onClick={e => { e.stopPropagation(); onOpen(a) }}>{a}</button>
          : <span key={a} className="break-all font-mono">{a}</span>
      ))}
    </div>
  )
}

/** One short paragraph that says how to read the three levels, shown wherever candidates are listed. */
export function ConfidenceLegend() {
  return (
    <p className="text-[11px] leading-relaxed text-muted-foreground">
      <span className="font-medium text-foreground">How sure:</span>{" "}
      <span className="text-green-500">High</span> {CONFIDENCE_MEANING.high} · <span className="text-amber-500">Medium</span> {CONFIDENCE_MEANING.medium} ·{" "}
      <span>Low</span> {CONFIDENCE_MEANING.low}. These are guesses: the line under each login says why it was suggested.
    </p>
  )
}
