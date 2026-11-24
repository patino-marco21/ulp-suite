"use client"

import { useState } from "react"
import { AlertTriangle, Eye, EyeOff, Link2, Loader2, Search } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import { localToUtcIso } from "@/lib/imported-window"
import { ImportedWindowFilter, EMPTY_IMPORTED_WINDOW, type ImportedWindowValue } from "@/components/imported-window-filter"
import { SegmentedToggle } from "@/components/segmented-toggle"
import {
  PASSWORD_DEFAULT_LIMIT, PASSWORD_MAX_LENGTH, PASSWORD_MAX_LIMIT, buildPasswordBody, cleanSite, clampLimit, findLinkedTarget,
  type FindLinkedTarget, type PasswordRowJson, type PasswordType,
} from "@/lib/linked-input"

const TYPE_OPTIONS = [
  { value: "email", label: "E-mail" },
  { value: "username", label: "Username" },
  { value: "phone", label: "Phone" },
  { value: "any", label: "Any" },
] as const satisfies ReadonlyArray<{ value: PasswordType; label: string }>

type PasswordResult =
  | { kind: "rows"; rows: PasswordRowJson[]; hasMore: boolean; partial: boolean }
  | { kind: "timeout" }

interface LinkedPasswordPanelProps {
  /** "Find linked" on a row: the page switches to login mode with this login filled in. */
  onFindLinked: (target: FindLinkedTarget) => void
}

export function LinkedPasswordPanel({ onFindLinked }: LinkedPasswordPanelProps) {
  const { toast } = useToast()

  const [password, setPassword] = useState("")
  const [reveal, setReveal] = useState(false)
  const [type, setType] = useState<PasswordType>("email")
  const [domainInput, setDomainInput] = useState("")
  const [limitInput, setLimitInput] = useState(String(PASSWORD_DEFAULT_LIMIT))
  const [importedWindow, setImportedWindow] = useState<ImportedWindowValue>(EMPTY_IMPORTED_WINDOW)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<PasswordResult | null>(null)

  const domain = cleanSite(domainInput)
  const canRun = password !== "" && domain.ok && !loading

  async function runLookup() {
    if (!canRun || !domain.ok) return
    setLoading(true)
    setResult(null)
    try {
      const res = await fetch("/api/lookup/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPasswordBody({
          password,
          type,
          limit: clampLimit(limitInput),
          domain: domain.site,
          after: localToUtcIso(importedWindow.after),
          before: localToUtcIso(importedWindow.before),
        })),
      })
      const json = await res.json()
      if (res.status === 408) {
        setResult({ kind: "timeout" })
        return
      }
      if (!res.ok || !json.success) throw new Error(json.error || `Lookup failed (${res.status})`)
      setResult({ kind: "rows", rows: json.results as PasswordRowJson[], hasMore: Boolean(json.has_more), partial: Boolean(json.partial) })
    } catch (err) {
      toast({ title: "Lookup failed", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-1 overflow-hidden">
      {/* ── Left panel: input ── */}
      <div className="w-80 shrink-0 border-r flex flex-col p-4 gap-3 overflow-auto">
        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Password (exact, case-sensitive)</label>
          <div className="flex items-center gap-1">
            <Input
              type={reveal ? "text" : "password"}
              autoComplete="new-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              maxLength={PASSWORD_MAX_LENGTH}
              className="font-mono text-xs"
              spellCheck={false}
              onKeyDown={e => { if (e.key === "Enter") void runLookup() }}
            />
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" title={reveal ? "Hide" : "Show"} onClick={() => setReveal(r => !r)}>
              {reveal ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </div>
          <p className="text-[10px] text-muted-foreground">Sent in the request body only. Never logged, never put in the address, never shown again.</p>
        </div>

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Kind of login</label>
          <SegmentedToggle label="Kind of login" value={type} options={TYPE_OPTIONS} onChange={setType} disabled={loading} />
        </div>

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Only on this site (optional)</label>
          <Input value={domainInput} onChange={e => setDomainInput(e.target.value)} placeholder="example.com" className="font-mono text-xs" spellCheck={false} />
          {!domain.ok && <p className="text-[10px] text-destructive">That is not a site name. Use a host such as example.com.</p>}
        </div>

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Logins to show (1 to {PASSWORD_MAX_LIMIT})</label>
          <Input type="number" min={1} max={PASSWORD_MAX_LIMIT} value={limitInput} onChange={e => setLimitInput(e.target.value)} className="text-xs" />
        </div>

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Only imported in a window (optional)</label>
          <div><ImportedWindowFilter value={importedWindow} onChange={setImportedWindow} /></div>
        </div>

        <Button className="w-full" onClick={runLookup} disabled={!canRun}>
          {loading
            ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Looking up…</>
            : <><Search className="mr-2 h-4 w-4" />Find logins</>}
        </Button>
      </div>

      {/* ── Right panel: results ── */}
      <div className="flex-1 overflow-auto p-4">
        {!result && !loading && (
          <div className="flex h-full items-center justify-center text-muted-foreground text-sm">
            Enter a password on the left and press Find logins
          </div>
        )}
        {loading && (
          <div className="flex h-full items-center justify-center gap-2 text-muted-foreground text-sm">
            <Loader2 className="h-5 w-5 animate-spin" />Looking for the logins that use it…
          </div>
        )}

        {result?.kind === "timeout" && (
          <div className="flex items-start gap-2 rounded-md bg-amber-500/10 border border-amber-500/30 p-3">
            <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
            <p className="text-sm">This password is too common to scan in time. Narrow it with a site and try again.</p>
          </div>
        )}

        {result?.kind === "rows" && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="secondary">{result.rows.length} login{result.rows.length === 1 ? "" : "s"}</Badge>
              {result.hasMore && <Badge variant="outline">more exist than the limit shows</Badge>}
            </div>
            {result.partial && (
              <div className="flex items-start gap-2 rounded-md bg-amber-500/10 border border-amber-500/30 p-3">
                <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                <p className="text-sm">
                  The scan stopped at 100,000 matching rows, so this is the start of a longer list. Narrow it with a site to see the rest.
                </p>
              </div>
            )}
            {result.rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">No login uses this password.</p>
            ) : (
              <div className="border rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40">
                    <tr className="text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-1.5 font-medium">Login</th>
                      <th className="px-3 py-1.5 font-medium">Type</th>
                      <th className="px-3 py-1.5 font-medium text-right">Sites</th>
                      <th className="px-3 py-1.5 font-medium">Seen on</th>
                      <th className="px-3 py-1.5 font-medium text-right">Rows</th>
                      <th className="px-3 py-1.5 w-28" />
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((row, i) => (
                      <tr key={`${i}-${row.login}`} className="border-t hover:bg-muted/20">
                        <td className="px-3 py-1.5 font-mono max-w-[220px] truncate" title={row.login}>{row.login}</td>
                        <td className="px-3 py-1.5 text-muted-foreground">{row.login_type || "—"}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{row.sites}</td>
                        <td className="px-3 py-1.5 font-mono max-w-[240px] truncate text-muted-foreground" title={row.domains.join(", ")}>{row.domains.join(", ")}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{row.rows}</td>
                        <td className="px-3 py-1.5">
                          <Button size="sm" variant="ghost" className="h-6 text-[11px]" onClick={() => onFindLinked(findLinkedTarget(row))}>
                            <Link2 className="mr-1 h-3 w-3" />Find linked
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
