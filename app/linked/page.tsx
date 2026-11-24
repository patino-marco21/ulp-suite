"use client"
export const dynamic = "force-dynamic"

import { useState } from "react"
import { Link2 } from "lucide-react"
import { useAuth } from "@/hooks/useAuth"
import { SegmentedToggle } from "@/components/segmented-toggle"
import { LinkedLoginPanel } from "@/components/linked-login-panel"
import { LinkedPasswordPanel } from "@/components/linked-password-panel"
import type { FindLinkedTarget } from "@/lib/linked-input"

type Mode = "login" | "password"

const MODES = [
  { value: "login", label: "Login → linked identities" },
  { value: "password", label: "Password → logins" },
] as const satisfies ReadonlyArray<{ value: Mode; label: string }>

export default function LinkedLoginsPage() {
  useAuth(true)
  const [mode, setMode] = useState<Mode>("login")
  // "Find linked" hands a login to a fresh login panel: the key remounts it, so its fields start from the login.
  const [prefill, setPrefill] = useState<{ key: number; initial?: FindLinkedTarget }>({ key: 0 })

  function findLinked(target: FindLinkedTarget) {
    setPrefill(p => ({ key: p.key + 1, initial: target }))
    setMode("login")
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b px-6 py-5 flex flex-col gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Link2 className="h-5 w-5 text-primary" />
            Linked Logins
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Which other logins belong to the same account, and which logins use a password. Heuristics with the evidence shown, not proof.
          </p>
        </div>
        <div className="max-w-md">
          <SegmentedToggle label="Lookup" value={mode} options={MODES} onChange={setMode} />
        </div>
      </div>

      {/* Both panels stay mounted, so switching modes keeps what was typed and found. */}
      <div className={mode === "login" ? "contents" : "hidden"}>
        <LinkedLoginPanel key={prefill.key} initial={prefill.initial} />
      </div>
      <div className={mode === "password" ? "contents" : "hidden"}>
        <LinkedPasswordPanel onFindLinked={findLinked} />
      </div>
    </div>
  )
}
