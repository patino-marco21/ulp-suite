import { Badge } from "@/components/ui/badge"
import type { Confidence } from "@/lib/linked-input"

export const CONFIDENCE_CLASS: Record<Confidence, string> = {
  high: "bg-green-500/10 text-green-500 border-green-500/30",
  medium: "bg-amber-500/10 text-amber-500 border-amber-500/30",
  low: "bg-muted text-muted-foreground border-border",
}

/** What each level means in the words of the evidence (lib/login-association.ts, confidenceOf): the password shared by few logins is the strong signal. */
export const CONFIDENCE_MEANING: Record<Confidence, string> = {
  high: "a password almost nobody else uses ties them together",
  medium: "they share a password that only a few logins use",
  low: "a weak hint, often only the same handle, which may be another person",
}

export function ConfidenceBadge({ confidence, className = "" }: { confidence: Confidence; className?: string }) {
  return (
    <Badge variant="outline" title={`${confidence}: ${CONFIDENCE_MEANING[confidence]}`} className={`text-[10px] shrink-0 ${CONFIDENCE_CLASS[confidence]} ${className}`}>
      {confidence}
    </Badge>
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
