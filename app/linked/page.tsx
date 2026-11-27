"use client"
export const dynamic = "force-dynamic"

import { Link2 } from "lucide-react"
import { useAuth } from "@/hooks/useAuth"
import { LinkedPanel } from "@/components/linked-panel"

export default function LinkedLoginsPage() {
  useAuth(true)

  return (
    <div className="flex h-full flex-col">
      <div className="border-b px-6 py-4">
        <h1 className="flex items-center gap-2 text-xl font-bold">
          <Link2 className="h-5 w-5 text-primary" />
          Linked Logins
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Paste an e-mail, a username, a phone or a password to see which other logins look like the same person, and what the table holds on it.
        </p>
      </div>
      <LinkedPanel />
    </div>
  )
}
