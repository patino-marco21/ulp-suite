"use client"

import { useEffect, useState, type ReactNode } from "react"
import { Loader2 } from "lucide-react"

/**
 * The small parts the opened row of the Site Directory and the opened row of Site Counts share: the block with its heading, the quiet line, and the wait.
 * They are here and not in the detail, because the detail reads a number format from the Site Counts row and the row would then read them from the detail.
 */

/** The wait for a split or for paths. A very broad site takes several seconds, so after four the note says so; it owns its timer so the page does not render for it. */
export function WorkingNote({ label }: { label: string }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), 4000)
    return () => clearTimeout(id)
  }, [])
  return (
    <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
      <Loader2 className="h-3.5 w-3.5 animate-spin" />{label}{slow ? " A very broad site takes several seconds." : ""}
    </p>
  )
}

/** One block of the opened row: a small heading (with what it is a part of, when it is, and an action of the block at its right end) and its content. */
export function Section({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-2">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h3 className="flex items-baseline gap-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          {title}
          {hint && <span className="font-normal normal-case tracking-normal">{hint}</span>}
        </h3>
        {action}
      </div>
      {children}
    </section>
  )
}

export const Quiet = ({ children }: { children: ReactNode }) => <p className="text-xs text-muted-foreground">{children}</p>

