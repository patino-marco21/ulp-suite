"use client"
export const dynamic = "force-dynamic"

import { Link2 } from "lucide-react"
import { useAuth } from "@/hooks/useAuth"
import { LinkedPanel } from "@/components/linked-panel"

export default function LinkedLoginsPage() {
  useAuth(true)

  return (
    <div className="flex h-full flex-col">
      <div className="border-b px-6 py-5">
        <h1 className="text-xl font-bold flex items-center gap-2">
          <Link2 className="h-5 w-5 text-primary" />
          Linked Logins
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Paste an e-mail, a username, a phone or a password. See what the table holds on it, and which other logins look like the same person.
          Guesses show their evidence; they are not proof.
        </p>
      </div>
      <LinkedPanel />
    </div>
  )
}
