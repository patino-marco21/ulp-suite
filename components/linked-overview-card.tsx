"use client"

import { useRef } from "react"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { LinkedOverview } from "@/components/linked-overview"
import { detailKey, type DetailStep } from "@/lib/linked-detail"

/** What the card shows: a login, and optionally a view of stored data (a site, a password, rows) opened on top of its overview. */
export interface OverviewTarget {
  login: string
  detail?: DetailStep
}

interface LinkedOverviewCardProps {
  /** The login to show, or null when the card is closed. */
  target: OverviewTarget | null
  onClose: () => void
}

/** The overview of one login of a list, over the page. A single login is shown in the page itself (LinkedOverview), with no card. */
export function LinkedOverviewCard({ target, onClose }: LinkedOverviewCardProps) {
  // The last target stays in the card while it fades out, so the title does not blank.
  const last = useRef<OverviewTarget | null>(null)
  if (target !== null) last.current = target
  const shown = target ?? last.current

  return (
    <Dialog open={target !== null} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="flex max-h-[85vh] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        {shown !== null && <LinkedOverview key={`${shown.login}|${shown.detail ? detailKey(shown.detail) : ""}`} login={shown.login} initialDetail={shown.detail} inDialog />}
      </DialogContent>
    </Dialog>
  )
}
