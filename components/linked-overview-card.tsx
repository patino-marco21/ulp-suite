"use client"

import { useRef } from "react"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { LinkedOverview } from "@/components/linked-overview"

interface LinkedOverviewCardProps {
  /** The login to show, or null when the card is closed. */
  login: string | null
  onClose: () => void
}

/** The overview of one login of a list, over the page. A single login is shown in the page itself (LinkedOverview), with no card. */
export function LinkedOverviewCard({ login, onClose }: LinkedOverviewCardProps) {
  // The last login stays in the card while it fades out, so the title does not blank.
  const last = useRef<string | null>(null)
  if (login !== null) last.current = login
  const shown = login ?? last.current

  return (
    <Dialog open={login !== null} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="flex max-h-[85vh] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        {shown !== null && <LinkedOverview key={shown} login={shown} inDialog />}
      </DialogContent>
    </Dialog>
  )
}
