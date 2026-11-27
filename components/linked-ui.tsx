"use client"

import type { ReactNode } from "react"
import { Loader2 } from "lucide-react"
import { classifyLogin } from "@/lib/linked-input"

/** A step that is still being read. One look for every part of the page. */
export function Loading({ what }: { what: string }) {
  return <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{what}</div>
}

/** A heading with one line under it that says what the part is and how to use it. */
export function SectionHead({ title, hint, children }: { title: ReactNode; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
      <div className="min-w-0">
        <h3 className="text-sm font-semibold">{title}</h3>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </div>
  )
}

/** The classes every table of the page shares: sentence-case heads, 13 px cells, a row that answers the pointer. */
export const TABLE = {
  wrap: "overflow-x-auto rounded-lg border",
  table: "w-full text-[13px]",
  head: "bg-muted/40",
  th: "px-3 py-2 text-left text-xs font-medium text-muted-foreground",
  thRight: "px-3 py-2 text-right text-xs font-medium text-muted-foreground",
  td: "px-3 py-2",
  tdRight: "px-3 py-2 text-right tabular-nums",
  row: "border-t",
  rowOpen: "cursor-pointer border-t hover:bg-muted/30 focus-visible:bg-muted/30 focus-visible:outline-none",
} as const

const KIND_WORD = { email: "e-mail", phone: "phone", username: "username" } as const

/** What a login was read as, in a word, so a long string is not the only thing to go by. */
export function KindPill({ login, className = "" }: { login: string; className?: string }) {
  return <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground ${className}`}>{KIND_WORD[classifyLogin(login)]}</span>
}
