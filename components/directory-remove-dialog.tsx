"use client"

import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"

interface DirectoryRemoveDialogProps {
  open: boolean
  /** The site, when there is only one; its name is the title. */
  host: string | null
  count: number
  busy: boolean
  onConfirm: () => void
  onCancel: () => void
}

/** What asks before sites are taken out of the directory: one site by name, several by number, and what is kept and what is not. */
export function DirectoryRemoveDialog({ open, host, count, busy, onConfirm, onCancel }: DirectoryRemoveDialogProps) {
  const many = host === null
  return (
    <AlertDialog open={open} onOpenChange={next => { if (!next && !busy) onCancel() }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{many ? `Remove ${count.toLocaleString()} site${count === 1 ? "" : "s"} from the directory?` : `Remove ${host} from the directory?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {many ? "They leave" : "It leaves"} the list and {many ? "their" : "its"} counts are forgotten. {many ? "Their" : "Its"} category and mark are kept, and a site comes back, with its history reset, if you count it again.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={busy} onClick={onConfirm} autoFocus>{busy ? "Removing…" : "Remove"}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
