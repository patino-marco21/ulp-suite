"use client"

import { useRef } from "react"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { LinkedOverview } from "@/components/linked-overview"

/** What the card shows: the overview of a login. */
export interface OverviewTarget {
  login: string
}

interface LinkedOverviewCardProps {
  /** The login to show, or null when the card is closed. */
  target: OverviewTarget | null
  onClose: () => void
}

/** The overview of one login over another page (the Credentials page). On the Linked page the overview is a screen of the page itself, never a card. */
export function LinkedOverviewCard({ target, onClose }: LinkedOverviewCardProps) {
  // The last target stays in the card while it fades out, so the title does not blank.
  const last = useRef<OverviewTarget | null>(null)
  if (target !== null) last.current = target
  const shown = target ?? last.current

  return (
    <Dialog open={target !== null} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="flex max-h-[85vh] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        {shown !== null && <LinkedOverview key={shown.login} login={shown.login} inDialog />}
      </DialogContent>
    </Dialog>
  )
}
