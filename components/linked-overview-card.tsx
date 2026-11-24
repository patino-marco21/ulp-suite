"use client"

import { useEffect, useState } from "react"
import { AlertTriangle, Copy, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"
import { formatDay, type CountedLoginJson } from "@/lib/linked-input"

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: CountedLoginJson }

interface LinkedOverviewCardProps {
  /** The login to show, or null when the card is closed. */
  login: string | null
  onClose: () => void
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="text-sm font-medium tabular-nums">{value}</div>
    </div>
  )
}

/** The counted group of one login: what the table holds, counted and never inferred. The inferred group comes in the next slice. */
export function LinkedOverviewCard({ login, onClose }: LinkedOverviewCardProps) {
  const { toast } = useToast()
  const [state, setState] = useState<State>({ status: "loading" })

  useEffect(() => {
    if (!login) return
    const controller = new AbortController()
    setState({ status: "loading" })
    fetch("/api/lookup/counted", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login }),
      signal: controller.signal,
    })
      .then(async res => {
        const json = await res.json()
        if (!res.ok || !json.success) throw new Error(res.status === 408 ? "This login is too common to count in time." : json.error || `Counting failed (${res.status})`)
        setState({ status: "ready", data: json as CountedLoginJson })
      })
      .catch(err => {
        if (controller.signal.aborted) return
        setState({ status: "error", message: err instanceof Error ? err.message : "Counting failed" })
      })
    return () => controller.abort()
  }, [login])

  function copy(text: string) {
    navigator.clipboard.writeText(text)
    toast({ title: "Copied" })
  }

  const data = state.status === "ready" ? state.data : null
  const atLeast = data?.capped ? "at least " : ""

  return (
    <Dialog open={login !== null} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-auto">
        <DialogHeader>
          <DialogTitle className="font-mono text-base break-all">{login}</DialogTitle>
          <DialogDescription>Counted from the table (all time). The imported-window filter does not apply here.</DialogDescription>
        </DialogHeader>

        {state.status === "loading" && (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Counting…</div>
        )}
        {state.status === "error" && <p className="py-4 text-sm text-destructive">{state.message}</p>}

        {data && (
          <div className="flex flex-col gap-5">
            {data.capped && (
              <div className="flex items-start gap-2 rounded-md bg-amber-500/10 border border-amber-500/30 p-3">
                <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                <p className="text-sm">
                  Too common to attribute to one person: 500 or more site and password combinations. Every number below is a lower bound, at least that many.
                </p>
              </div>
            )}

            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">Exposure and where it appears</h3>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                <Stat label="Rows" value={`${atLeast}${data.rows.toLocaleString()}`} />
                <Stat label="Sites" value={`${atLeast}${data.sites.toLocaleString()}`} />
                <Stat label="Passwords" value={`${atLeast}${data.passwords.toLocaleString()}`} />
                <Stat label="First imported" value={formatDay(data.first_at)} />
                <Stat label="Last imported" value={formatDay(data.last_at)} />
              </div>
              {data.rows === 0 ? (
                <p className="text-sm text-muted-foreground">The table holds nothing for this login.</p>
              ) : (
                <div className="border rounded-lg overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/40">
                      <tr className="text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                        <th className="px-3 py-1.5 font-medium">Site</th>
                        <th className="px-3 py-1.5 font-medium text-right">Rows</th>
                        <th className="px-3 py-1.5 font-medium">Seen as</th>
                        <th className="px-3 py-1.5 font-medium text-right">Passwords</th>
                        <th className="px-3 py-1.5 font-medium">Last imported</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.top_sites.map(s => (
                        <tr key={s.domain} className="border-t">
                          <td className="px-3 py-1.5 font-mono">{s.domain || "(no site)"}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{s.rows.toLocaleString()}</td>
                          <td className="px-3 py-1.5 text-muted-foreground">{s.login_types.join(", ") || "—"}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{s.passwords}</td>
                          <td className="px-3 py-1.5 text-muted-foreground">{formatDay(s.last_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {data.sites > data.top_sites.length && (
                    <div className="px-3 py-1.5 text-[10px] text-muted-foreground border-t bg-muted/20">Showing the {data.top_sites.length} sites with the most rows</div>
                  )}
                </div>
              )}
            </section>

            {data.password_list.length > 0 && (
              <section className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">Passwords it uses</h3>
                <div className="border rounded-lg overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/40">
                      <tr className="text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                        <th className="px-3 py-1.5 font-medium">Password</th>
                        <th className="px-3 py-1.5 font-medium text-right">Sites</th>
                        <th className="px-3 py-1.5 font-medium text-right">Rows</th>
                        <th className="px-3 py-1.5 font-medium">Seen on</th>
                        <th className="px-3 py-1.5 w-8" />
                      </tr>
                    </thead>
                    <tbody>
                      {data.password_list.map(p => (
                        <tr key={p.password} className="border-t">
                          <td className="px-3 py-1.5 font-mono break-all">{p.password}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{p.sites}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{p.rows}</td>
                          <td className="px-3 py-1.5 font-mono text-muted-foreground">{p.domains.join(", ")}{p.sites > p.domains.length ? ", …" : ""}</td>
                          <td className="px-3 py-1.5">
                            <Button size="icon" variant="ghost" className="h-5 w-5" title="Copy password" onClick={() => copy(p.password)}>
                              <Copy className="h-3 w-3" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
