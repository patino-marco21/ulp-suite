"use client"

import { useRef, useState } from "react"
import { AlertTriangle, Download, Loader2, RotateCw, Search, Square, Upload, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/hooks/use-toast"
import { localToUtcIso } from "@/lib/imported-window"
import { ImportedWindowFilter, EMPTY_IMPORTED_WINDOW, type ImportedWindowValue } from "@/components/imported-window-filter"
import { SegmentedToggle } from "@/components/segmented-toggle"
import { LinkedLoginBlock } from "@/components/linked-login-results"
import { LinkedPasswordResults, type PasswordViewState, type SummaryState } from "@/components/linked-password-results"
import { LinkedOverviewCard } from "@/components/linked-overview-card"
import {
  LINKED_MAX_FILE_BYTES, LINKED_MAX_PER_LIST, LINKED_MAX_SKIPPED_SHOWN, LINKED_REQUEST_SIZE, PASSWORD_DEFAULT_LIMIT, PASSWORD_MAX_LIMIT,
  accountPasswordFor, buildAssociateBody, buildPasswordBody, cleanSite, clampLimit, confidenceCounts, describeKinds, findLinkedTarget, keepAnswered,
  kindCounts, linkedCsv, parseInputList, remainingEntries, splitChunks,
  type AssociateResultJson, type ConfidenceFilter, type CountedPasswordSummaryJson, type InputMode, type LinkedRow, type LoginEntry,
  type PasswordRowJson, type PasswordType, type WantChoice,
} from "@/lib/linked-input"

const JSON_HEADERS = { "Content-Type": "application/json" }

const WANT_OPTIONS = [
  { value: "auto", label: "Auto" },
  { value: "email", label: "E-mail" },
  { value: "username", label: "Username" },
  { value: "phone", label: "Phone" },
] as const satisfies ReadonlyArray<{ value: WantChoice; label: string }>

const TYPE_OPTIONS = [
  { value: "email", label: "E-mail" },
  { value: "username", label: "Username" },
  { value: "phone", label: "Phone" },
  { value: "any", label: "Any" },
] as const satisfies ReadonlyArray<{ value: PasswordType; label: string }>

const CHIPS: ReadonlyArray<{ key: ConfidenceFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "high", label: "High" },
  { key: "medium", label: "Medium" },
  { key: "low", label: "Low" },
]

/** One box for logins and passwords: what is pasted is recognized, a chip says what it was read as, and each login opens into its overview. */
export function LinkedPanel() {
  const { toast } = useToast()

  const [rawInput, setRawInput] = useState("")
  const [inputMode, setInputMode] = useState<InputMode>("auto")
  const [fileName, setFileName] = useState<string | null>(null)
  const [want, setWant] = useState<WantChoice>("auto")
  const [siteInput, setSiteInput] = useState("")
  const [accountPassword, setAccountPassword] = useState("")
  const [pwType, setPwType] = useState<PasswordType>("email")
  const [limitInput, setLimitInput] = useState(String(PASSWORD_DEFAULT_LIMIT))
  const [importedWindow, setImportedWindow] = useState<ImportedWindowValue>(EMPTY_IMPORTED_WINDOW)
  // login runs
  const [running, setRunning] = useState(false)
  const [stopped, setStopped] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [rows, setRows] = useState<LinkedRow[]>([])
  // A way of looking at the answers: running again resets it, narrowing does not call the server.
  const [filter, setFilter] = useState<ConfidenceFilter>("all")
  // a password run
  const [pwLoading, setPwLoading] = useState(false)
  const [pwView, setPwView] = useState<PasswordViewState | null>(null)
  const [pwSummary, setPwSummary] = useState<SummaryState>({ status: "idle" })
  // the overview card
  const [overviewLogin, setOverviewLogin] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  const isPassword = inputMode === "password"
  const parsed = parseInputList(rawInput)
  const entries = parsed.entries
  const kinds = kindCounts(entries)
  const password = rawInput.replace(/[\r\n]+$/, "")
  const passwordOneLine = !/[\r\n]/.test(password)
  const overLimit = entries.length > LINKED_MAX_PER_LIST
  const site = cleanSite(siteInput)
  const siteValue = site.ok ? site.site : ""
  const importedAfterIso = localToUtcIso(importedWindow.after)
  const importedBeforeIso = localToUtcIso(importedWindow.before)
  const counts = confidenceCounts(rows)
  const rest = remainingEntries(entries, rows)
  const canRunLogins = !isPassword && entries.length > 0 && !overLimit && site.ok && !running
  const canRunRest = !isPassword && !running && rows.length > 0 && rest.length > 0 && !overLimit && site.ok
  const canRunPassword = isPassword && password !== "" && passwordOneLine && site.ok && !pwLoading

  const modeOptions = [
    { value: "auto", label: describeKinds(kinds) || "Logins (recognized)" },
    { value: "password", label: "Password" },
  ] as const satisfies ReadonlyArray<{ value: InputMode; label: string }>

  async function readFile(file: File) {
    if (running) return
    if (!file.name.toLowerCase().endsWith(".txt")) {
      toast({ title: "Only a .txt file", description: "Paste the logins or choose a plain .txt list.", variant: "destructive" })
      return
    }
    if (file.size > LINKED_MAX_FILE_BYTES) {
      toast({ title: "That file is too big for a list of logins", description: `Up to ${LINKED_MAX_FILE_BYTES / 1024 / 1024} MB.`, variant: "destructive" })
      return
    }
    setRawInput(await file.text())
    setFileName(file.name)
    setRows([])
  }

  /** Sends `list` in requests of ten, keeping `kept` (the answers of an earlier part of the same run) in front. */
  async function runEntries(list: LoginEntry[], kept: LinkedRow[]) {
    const controller = new AbortController()
    abortRef.current = controller
    setRunning(true)
    setStopped(false)
    setRows(kept)
    setFilter("all")
    setProgress({ done: 0, total: list.length })
    const options = {
      want,
      site: siteValue,
      password: accountPasswordFor(entries, accountPassword),
      after: importedAfterIso,
      before: importedBeforeIso,
    }
    try {
      let done = 0
      for (const chunk of splitChunks(list, LINKED_REQUEST_SIZE)) {
        let batch: LinkedRow[]
        try {
          const res = await fetch("/api/lookup/associate", {
            method: "POST",
            headers: JSON_HEADERS,
            body: JSON.stringify(buildAssociateBody(chunk, options)),
            signal: controller.signal,
          })
          const json = await res.json()
          if (!res.ok || !json.success) throw new Error(json.error || `Lookup failed (${res.status})`)
          batch = (json.results as AssociateResultJson[]).map(result => ({ login: result.login, result }))
        } catch (err) {
          if (controller.signal.aborted) break
          const message = err instanceof Error ? err.message : "Lookup failed"
          batch = chunk.map(entry => ({ login: entry.login, failed: message }))
        }
        done += chunk.length
        setRows(prev => [...prev, ...batch])
        setProgress({ done, total: list.length })
      }
    } finally {
      setStopped(controller.signal.aborted)
      setRunning(false)
      abortRef.current = null
    }
  }

  async function runPassword() {
    if (!canRunPassword || !site.ok) return
    setPwLoading(true)
    setPwView(null)
    setPwSummary({ status: "loading" })
    const domain = site.site
    // The counted summary runs beside the lookup, so the quick one is not held up by the slow one.
    void (async () => {
      try {
        const res = await fetch("/api/lookup/counted", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ password }) })
        const json = await res.json()
        if (!res.ok || !json.success) throw new Error(res.status === 408 ? "Too common to count in time." : json.error || `Counting failed (${res.status})`)
        setPwSummary({ status: "ready", data: json as CountedPasswordSummaryJson })
      } catch (err) {
        setPwSummary({ status: "error", message: err instanceof Error ? err.message : "Counting failed" })
      }
    })()
    try {
      const res = await fetch("/api/lookup/password", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify(buildPasswordBody({
          password,
          type: pwType,
          limit: clampLimit(limitInput),
          domain,
          after: importedAfterIso,
          before: importedBeforeIso,
        })),
      })
      const json = await res.json()
      if (res.status === 408) {
        setPwView({ kind: "timeout" })
        return
      }
      if (!res.ok || !json.success) throw new Error(json.error || `Lookup failed (${res.status})`)
      setPwView({ kind: "rows", rows: json.results as PasswordRowJson[], hasMore: Boolean(json.has_more), partial: Boolean(json.partial) })
    } catch (err) {
      toast({ title: "Lookup failed", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" })
    } finally {
      setPwLoading(false)
    }
  }

  /** "Find linked" on a password row: the login goes into the box, looked up for the other kind of login. Nothing runs until the button is pressed. */
  function findLinked(row: PasswordRowJson) {
    const target = findLinkedTarget(row)
    setInputMode("auto")
    setRawInput(target.login)
    setWant(target.want)
    setSiteInput(target.site)
    setFileName(null)
    setRows([])
  }

  function copy(text: string, label: string) {
    navigator.clipboard.writeText(text)
    toast({ title: `${label} copied` })
  }

  function downloadCsv() {
    const blob = new Blob([linkedCsv(rows, filter)], { type: "text/csv" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `linked-logins-${Date.now()}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex flex-1 overflow-hidden">
      {/* ── Left panel: input ── */}
      <div className="w-80 shrink-0 border-r flex flex-col p-4 gap-3 overflow-auto">
        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Read the box as</label>
          <SegmentedToggle label="How the box is read" value={inputMode} options={modeOptions} onChange={setInputMode} disabled={running || pwLoading} />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {isPassword ? "A password (one line)" : `E-mails, usernames or phones (one per line, max ${LINKED_MAX_PER_LIST})`}
          </label>
          <Textarea
            value={rawInput}
            onChange={e => { setRawInput(e.target.value); setFileName(null) }}
            placeholder={isPassword ? "the password, as typed" : "alice_w\nbob.example@mail.test\n+1 (555) 010-0100\n..."}
            className="resize-none font-mono text-xs min-h-[160px]"
            spellCheck={false}
            disabled={running}
          />
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[10px] ${overLimit ? "text-destructive font-medium" : "text-muted-foreground"}`}>
              {isPassword
                ? (passwordOneLine ? "" : "A password is one line.")
                : `${entries.length} / ${LINKED_MAX_PER_LIST}${overLimit ? " — too many" : ""}${parsed.skipped > 0 ? ` · ${parsed.skipped} skipped (too long or odd characters)` : ""}`}
            </span>
            {rawInput && !running && (
              <button
                type="button"
                onClick={() => { setRawInput(""); setFileName(null); setRows([]); setPwView(null); setPwSummary({ status: "idle" }) }}
                className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-0.5"
              >
                <X className="h-2.5 w-2.5" />Clear
              </button>
            )}
          </div>
          {!isPassword && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept=".txt,text/plain"
                className="hidden"
                onChange={e => {
                  const file = e.target.files?.[0]
                  if (file) void readFile(file)
                  e.target.value = ""
                }}
              />
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={running}>
                <Upload className="mr-1.5 h-3.5 w-3.5" />
                {fileName ? fileName : "Upload a .txt list"}
              </Button>
            </>
          )}
        </div>

        {!isPassword && parsed.skippedSites.length > 0 && (
          <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-[11px]">
            <div className="font-medium">Not a login, skipped ({parsed.skippedSites.length})</div>
            <div className="font-mono text-muted-foreground break-all">
              {parsed.skippedSites.slice(0, LINKED_MAX_SKIPPED_SHOWN).join(", ")}{parsed.skippedSites.length > LINKED_MAX_SKIPPED_SHOWN ? ", …" : ""}
            </div>
          </div>
        )}

        {!isPassword && (
          <div className="space-y-1">
            <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Look for the linked</label>
            <SegmentedToggle label="Kind of login to find" value={want} options={WANT_OPTIONS} onChange={setWant} disabled={running} />
            {want === "auto" && <p className="text-[10px] text-muted-foreground">An e-mail looks for its username, anything else for an e-mail address.</p>}
          </div>
        )}

        {isPassword && (
          <>
            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Kind of login</label>
              <SegmentedToggle label="Kind of login that uses it" value={pwType} options={TYPE_OPTIONS} onChange={setPwType} disabled={pwLoading} />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Logins to show (1 to {PASSWORD_MAX_LIMIT})</label>
              <Input type="number" min={1} max={PASSWORD_MAX_LIMIT} value={limitInput} onChange={e => setLimitInput(e.target.value)} className="text-xs" />
            </div>
          </>
        )}

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {isPassword ? "Only on this site (optional)" : "Site the logins are known from (optional)"}
          </label>
          <Input
            value={siteInput}
            onChange={e => setSiteInput(e.target.value)}
            placeholder="example.com"
            className="font-mono text-xs"
            spellCheck={false}
            disabled={running}
          />
          {!site.ok && <p className="text-[10px] text-destructive">That is not a site name. Use a host such as example.com.</p>}
        </div>

        {!isPassword && entries.length === 1 && (
          <div className="space-y-1">
            <label className="text-[10px] uppercase tracking-wider text-muted-foreground">A password the account is known to use (optional)</label>
            <Input
              value={accountPassword}
              onChange={e => setAccountPassword(e.target.value)}
              className="font-mono text-xs"
              spellCheck={false}
              autoComplete="off"
              disabled={running}
            />
            <p className="text-[10px] text-muted-foreground">Sent in the request body only. Never logged.</p>
          </div>
        )}

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Only imported in a window (optional)</label>
          <div><ImportedWindowFilter value={importedWindow} onChange={setImportedWindow} /></div>
          <p className="text-[10px] text-muted-foreground">Applies to the lookups. The overview counts all time.</p>
        </div>

        {overLimit && (
          <div className="flex items-start gap-2 rounded-md bg-destructive/10 border border-destructive/20 p-2">
            <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0 mt-0.5" />
            <p className="text-[11px] text-destructive">Remove {entries.length - LINKED_MAX_PER_LIST} login{entries.length - LINKED_MAX_PER_LIST === 1 ? "" : "s"} to continue.</p>
          </div>
        )}

        {isPassword ? (
          <Button className="w-full" onClick={runPassword} disabled={!canRunPassword}>
            {pwLoading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Looking up…</> : <><Search className="mr-2 h-4 w-4" />Find logins</>}
          </Button>
        ) : running ? (
          <Button variant="outline" className="w-full" onClick={() => abortRef.current?.abort()}>
            <Square className="mr-2 h-4 w-4" />Stop
          </Button>
        ) : (
          <div className="flex flex-col gap-2">
            <Button className="w-full" onClick={() => runEntries(entries, [])} disabled={!canRunLogins}>
              <Search className="mr-2 h-4 w-4" />Find linked logins{entries.length > 0 ? ` for ${entries.length}` : ""}
            </Button>
            {canRunRest && (
              <Button variant="outline" className="w-full" onClick={() => runEntries(rest, keepAnswered(rows))}>
                <RotateCw className="mr-2 h-4 w-4" />Run the rest ({rest.length})
              </Button>
            )}
          </div>
        )}
      </div>

      {/* ── Right panel: results ── */}
      <div className="flex-1 overflow-auto p-4">
        {isPassword ? (
          <>
            {!pwView && !pwLoading && (
              <div className="flex h-full items-center justify-center text-muted-foreground text-sm">Enter a password on the left and press Find logins</div>
            )}
            {pwLoading && !pwView && (
              <div className="flex h-full items-center justify-center gap-2 text-muted-foreground text-sm">
                <Loader2 className="h-5 w-5 animate-spin" />Looking for the logins that use it…
              </div>
            )}
            {pwView && <LinkedPasswordResults view={pwView} summary={pwSummary} onOverview={setOverviewLogin} onFindLinked={findLinked} />}
          </>
        ) : (
          <>
            {rows.length === 0 && !running && (
              <div className="flex h-full items-center justify-center text-muted-foreground text-sm">Paste logins on the left and press Find linked logins</div>
            )}
            {(rows.length > 0 || running) && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="secondary">{running ? `Checked ${progress.done} of ${progress.total}` : `${rows.length} checked`}</Badge>
                    {running && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                    {stopped && <Badge variant="outline">Stopped after {progress.done} of {progress.total}</Badge>}
                    {CHIPS.map(chip => (
                      <button
                        key={chip.key}
                        type="button"
                        onClick={() => setFilter(chip.key)}
                        aria-pressed={filter === chip.key}
                        className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${
                          filter === chip.key ? "bg-primary/10 border-primary/40 font-medium" : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {chip.label} {counts[chip.key]}
                      </button>
                    ))}
                  </div>
                  {rows.length > 0 && (
                    <Button size="sm" variant="outline" onClick={downloadCsv}>
                      <Download className="mr-1.5 h-3.5 w-3.5" />Export CSV
                    </Button>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  {rows.map((row, i) => (
                    <LinkedLoginBlock key={`${i}-${row.login}`} row={row} filter={filter} onCopy={copy} onOverview={setOverviewLogin} />
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <LinkedOverviewCard login={overviewLogin} onClose={() => setOverviewLogin(null)} onOpenLogin={setOverviewLogin} />
    </div>
  )
}
