"use client"

import type { KeyboardEvent, MouseEvent } from "react"
import { MarkIcon } from "@/components/site-mark-cell"
import { markTitle, type SiteMark } from "@/lib/site-marks-input"

/**
 * The props that make a whole row (a table row, a card) a button: a click, and Enter or Space when the row itself has the focus. A button or a link inside
 * the row keeps its own click (`stop`), and a key pressed inside it is not the row's.
 */
export function rowButton(onActivate: () => void, label: string) {
  return {
    role: "button" as const,
    tabIndex: 0,
    "aria-label": label,
    onClick: () => onActivate(),
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget) return
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault()
        onActivate()
      }
    },
  }
}

/** A click on something inside a clickable row that must not also be a click on the row. */
export const stop = (e: MouseEvent) => e.stopPropagation()

/** A site anywhere on the page: pressing it opens the rows and counts of that site. */
export function SiteChip({ site, onOpen, mark, className = "" }: { site: string; onOpen: (site: string) => void; mark?: SiteMark | null; className?: string }) {
  return (
    <button
      type="button"
      onClick={e => { e.stopPropagation(); onOpen(site) }}
      title={mark?.status ? `Show the rows on ${site}\n${markTitle(mark)}` : `Show the rows on ${site}`}
      className={`inline-flex max-w-full items-center gap-1 truncate rounded-md border px-1.5 py-0.5 font-mono text-xs transition-colors hover:border-foreground/40 hover:bg-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${className}`}
    >
      {mark?.status && <MarkIcon status={mark.status} className="h-3 w-3 shrink-0" />}
      <span className="truncate">{site || "(no site)"}</span>
    </button>
  )
}
