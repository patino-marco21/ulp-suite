"use client"

import { useEffect, useState } from "react"
import { AlertTriangle, Copy, Download, Layers, Loader2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { SegmentedToggle } from "@/components/segmented-toggle"
import { useToast } from "@/hooks/use-toast"
import {
  buildAssociateBody, classifyLogin, formatDay,
  type AssociateResultJson, type Confidence, type CountedLoginJson, type PasswordRowJson, type WantChoice,
} from "@/lib/linked-input"
import { REUSE_LIMITS, overviewCsv, reusablePasswords, summarizeReuse, type ReuseGroup } from "@/lib/linked-reuse"

type Load<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T }

const JSON_HEADERS = { "Content-Type": "application/json" }

const WANT_OPTIONS = [
  { value: "auto", label: "Auto" },
  { value: "email", label: "E-mail" },
  { value: "username", label: "Username" },
  { value: "phone", label: "Phone" },
] as const satisfies ReadonlyArray<{ value: WantChoice; label: string }>

const CONFIDENCE_CLASS: Record<Confidence, string> = {
  high: "bg-green-500/10 text-green-500 border-green-500/30",
  medium: "bg-amber-500/10 text-amber-500 border-amber-500/30",
  low: "bg-muted text-muted-foreground border-border",
}

interface LinkedOverviewCardProps {
  /** The login to show, or null when the card is closed. */
  login: string | null
  onClose: () => void
  /** Opens the overview of another login named in this one (a candidate, a sharer of a password): the way to follow a link by hand. */
  onOpenLogin: (login: string) => void
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="text-sm font-medium tabular-nums">{value}</div>
    </div>
  )
}

function Loading({ what }: { what: string }) {
  return <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{what}</div>
}

/**
 * Everything the table holds and links to one login, in two groups so that a guess never looks like a fact: what is counted from the table, and what is
 * inferred (with its evidence). Every section is its own request, so the quick counts appear first and a slow association never holds the rest.
 */
export function LinkedOverviewCard({ login, onClose, onOpenLogin }: LinkedOverviewCardProps) {
  const { toast } = useToast()
  const [counted, setCounted] = useState<Load<CountedLoginJson>>({ status: "loading" })
  const [linked, setLinked] = useState<Load<AssociateResultJson>>({ status: "loading" })
  const [reuse, setReuse] = useState<Load<ReuseGroup[]>>({ status: "loading" })
  const [want, setWant] = useState<WantChoice>("auto")

  // The counted group.
  useEffect(() => {
    if (!login) return
    const controller = new AbortController()
    setCounted({ status: "loading" })
    setWant("auto")
    fetch("/api/lookup/counted", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ login }), signal: controller.signal })
      .then(async res => {
        const json = await res.json()
        if (!res.ok || !json.success) throw new Error(res.status === 408 ? "This login is too common to count in time." : json.error || `Counting failed (${res.status})`)
        setCounted({ status: "ready", data: json as CountedLoginJson })
      })
      .catch(err => {
        if (controller.signal.aborted) return
        setCounted({ status: "error", message: err instanceof Error ? err.message : "Counting failed" })
      })
    return () => controller.abort()
  }, [login])

  // Linked identities: the association of this login, for the kind of login asked for.
  useEffect(() => {
    if (!login) return
    const controller = new AbortController()
    setLinked({ status: "loading" })
    const body = buildAssociateBody([{ login, kind: classifyLogin(login) }], { want, site: "", password: "", after: null, before: null })
    fetch("/api/lookup/associate", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body), signal: controller.signal })
      .then(async res => {
        const json = await res.json()
        if (!res.ok || !json.success) throw new Error(json.error || `Lookup failed (${res.status})`)
        setLinked({ status: "ready", data: (json.results as AssociateResultJson[])[0] })
      })
      .catch(err => {
        if (controller.signal.aborted) return
        setLinked({ status: "error", message: err instanceof Error ? err.message : "Lookup failed" })
      })
    return () => controller.abort()
  }, [login, want])

  // Password reuse: the other logins that share the passwords this login uses. It waits for the counted group, which says which passwords those are.
  useEffect(() => {
    if (!login) return
    if (counted.status === "error") {
      setReuse({ status: "error", message: "The passwords could not be counted, so reuse was not checked." })
      return
    }
    if (counted.status !== "ready") {
      setReuse({ status: "loading" })
      return
    }
    const passwords = reusablePasswords(counted.data.password_list)
    if (passwords.length === 0) {
      setReuse({ status: "ready", data: [] })
      return
    }
    const controller = new AbortController()
    setReuse({ status: "loading" })
    Promise.all(passwords.map(async (password): Promise<ReuseGroup> => {
      const res = await fetch("/api/lookup/password", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ password, type: "any", limit: REUSE_LIMITS.sharersShown }),
        signal: controller.signal,
      })
      const json = await res.json()
      if (res.status === 408) return { password, sharers: [], tooMany: true }
      if (!res.ok || !json.success) throw new Error(json.error || `Lookup failed (${res.status})`)
      return summarizeReuse(login, password, json.results as PasswordRowJson[], Boolean(json.has_more), Boolean(json.partial))
    }))
      .then(groups => setReuse({ status: "ready", data: groups }))
      .catch(err => {
        if (controller.signal.aborted) return
        setReuse({ status: "error", message: err instanceof Error ? err.message : "Lookup failed" })
      })
    return () => controller.abort()
  }, [login, counted])

  function copy(text: string) {
    navigator.clipboard.writeText(text)
    toast({ title: "Copied" })
  }

  function downloadCsv() {
    const csv = overviewCsv(
      counted.status === "ready" ? counted.data : null,
      linked.status === "ready" ? linked.data : null,
      reuse.status === "ready" ? reuse.data : null,
    )
    const blob = new Blob([csv], { type: "text/csv" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `overview-${Date.now()}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const data = counted.status === "ready" ? counted.data : null
  const atLeast = data?.capped ? "at least " : ""

  return (
    <Dialog open={login !== null} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-auto">
        <DialogHeader>
          <div className="flex items-start justify-between gap-3 pr-6">
            <DialogTitle className="font-mono text-base break-all">{login}</DialogTitle>
            <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={downloadCsv} disabled={counted.status !== "ready" && linked.status !== "ready"}>
              <Download className="mr-1.5 h-3.5 w-3.5" />Export CSV
            </Button>
          </div>
          <DialogDescription>Everything the table holds and links to this login. The imported-window filter does not apply here.</DialogDescription>
        </DialogHeader>

        {/* ── Counted from the table ── */}
        <div className="flex flex-col gap-5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b pb-1">Counted from the table (all time)</h2>

          {counted.status === "loading" && <Loading what="Counting…" />}
          {counted.status === "error" && <p className="py-2 text-sm text-destructive">{counted.message}</p>}

          {data && (
            <>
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
            </>
          )}

          {/* ── Inferred ── */}
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b pb-1 mt-2">Inferred, check the evidence</h2>

          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h3 className="text-sm font-semibold">Linked identities</h3>
              <div className="w-64">
                <SegmentedToggle label="Kind of login to find" value={want} options={WANT_OPTIONS} onChange={setWant} />
              </div>
            </div>
            {linked.status === "loading" && <Loading what="Looking for linked logins… this can take several seconds." />}
            {linked.status === "error" && <p className="py-2 text-sm text-destructive">{linked.message}</p>}
            {linked.status === "ready" && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  {linked.data.too_common && <Badge variant="outline" className="text-[10px]">too common to attribute</Badge>}
                  {linked.data.anchored && <Badge variant="outline" className="text-[10px]">anchored to a site</Badge>}
                  {linked.data.errors.length > 0 && <Badge variant="outline" className="text-[10px] text-amber-500 border-amber-500/40">did not finish: {linked.data.errors.join("; ")}</Badge>}
                </div>
                {linked.data.candidates.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No linked login found. Heuristics, not proof.</p>
                ) : (
                  <div className="border rounded-lg">
                    {linked.data.candidates.map((c, i) => (
                      <div key={`${i}-${c.login}`} className="flex items-start gap-3 px-3 py-2 border-t first:border-t-0">
                        <Badge variant="outline" className={`text-[10px] shrink-0 mt-0.5 ${CONFIDENCE_CLASS[c.confidence]}`}>{c.confidence}</Badge>
                        <div className="flex-1 min-w-0">
                          <div className="font-mono text-xs break-all">{c.login}</div>
                          <div className="text-[11px] text-muted-foreground mt-0.5">{c.evidence}</div>
                        </div>
                        <Button size="sm" variant="ghost" className="h-6 text-[11px] shrink-0" title="Open the overview of this login" onClick={() => onOpenLogin(c.login)}>
                          <Layers className="mr-1 h-3 w-3" />Open
                        </Button>
                        <Button size="icon" variant="ghost" className="h-5 w-5 shrink-0" title="Copy login" onClick={() => copy(c.login)}>
                          <Copy className="h-3 w-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                {linked.data.candidates_total > linked.data.candidates.length && (
                  <p className="text-[10px] text-muted-foreground">Showing the {linked.data.candidates.length} strongest of {linked.data.candidates_total} candidates</p>
                )}
              </div>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">Password reuse</h3>
            {reuse.status === "loading" && <Loading what="Checking who else uses its passwords…" />}
            {reuse.status === "error" && <p className="py-2 text-sm text-destructive">{reuse.message}</p>}
            {reuse.status === "ready" && reuse.data.length === 0 && (
              <p className="text-sm text-muted-foreground">No password of {REUSE_LIMITS.minPasswordLength} characters or more to check.</p>
            )}
            {reuse.status === "ready" && reuse.data.map(g => (
              <div key={g.password} className="border rounded-lg">
                <div className="px-3 py-1.5 bg-muted/30 text-[11px] border-b">
                  Logins that also use <span className="font-mono">{g.password}</span>
                </div>
                {g.tooMany ? (
                  <p className="px-3 py-2 text-[11px] text-muted-foreground">Shared by more than {REUSE_LIMITS.sharersShown} logins: too many to be evidence that they are one account.</p>
                ) : g.sharers.length === 0 ? (
                  <p className="px-3 py-2 text-[11px] text-muted-foreground">No other login uses it.</p>
                ) : (
                  g.sharers.map(s => (
                    <div key={s.login} className="flex items-center gap-3 px-3 py-1.5 border-t first:border-t-0 text-xs">
                      <span className="font-mono flex-1 min-w-0 break-all">{s.login}</span>
                      <span className="text-muted-foreground shrink-0">{s.loginType || "—"} · {s.sites} site{s.sites === 1 ? "" : "s"}</span>
                      <Button size="sm" variant="ghost" className="h-6 text-[11px] shrink-0" title="Open the overview of this login" onClick={() => onOpenLogin(s.login)}>
                        <Layers className="mr-1 h-3 w-3" />Open
                      </Button>
                    </div>
                  ))
                )}
              </div>
            ))}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
