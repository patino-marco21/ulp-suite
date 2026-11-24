"use client"

import { useRef, useState } from "react"
import { AlertTriangle, Download, Loader2, Search, Square, Upload, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/hooks/use-toast"
import { localToUtcIso } from "@/lib/imported-window"
import { ImportedWindowFilter, EMPTY_IMPORTED_WINDOW, type ImportedWindowValue } from "@/components/imported-window-filter"
import { SegmentedToggle } from "@/components/segmented-toggle"
import { LinkedLoginBlock } from "@/components/linked-login-results"
import {
  LINKED_MAX_FILE_BYTES, LINKED_MAX_PER_LIST, LINKED_REQUEST_SIZE, PASSWORD_MAX_LENGTH,
  accountPasswordFor, buildAssociateBody, cleanSite, confidenceCounts, linkedCsv, parseLoginList, splitChunks,
  type AssociateResultJson, type ConfidenceFilter, type FindLinkedTarget, type LinkedRow, type WantedLogin,
} from "@/lib/linked-input"

const WANT_OPTIONS = [
  { value: "email", label: "E-mail" },
  { value: "username", label: "Username" },
  { value: "phone", label: "Phone" },
] as const satisfies ReadonlyArray<{ value: WantedLogin; label: string }>

const CHIPS: ReadonlyArray<{ key: ConfidenceFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "high", label: "High" },
  { key: "medium", label: "Medium" },
  { key: "low", label: "Low" },
]

interface LinkedLoginPanelProps {
  /** A login to start from (the "Find linked" button of a password row). Nothing runs until the person presses the button. */
  initial?: FindLinkedTarget
}

export function LinkedLoginPanel({ initial }: LinkedLoginPanelProps) {
  const { toast } = useToast()

  const [rawInput, setRawInput] = useState(initial?.login ?? "")
  const [fileName, setFileName] = useState<string | null>(null)
  const [want, setWant] = useState<WantedLogin>(initial?.want ?? "email")
  const [siteInput, setSiteInput] = useState(initial?.site ?? "")
  const [password, setPassword] = useState("")
  const [importedWindow, setImportedWindow] = useState<ImportedWindowValue>(EMPTY_IMPORTED_WINDOW)
  const [running, setRunning] = useState(false)
  const [stopped, setStopped] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [rows, setRows] = useState<LinkedRow[]>([])
  // A way of looking at the answers: running again resets it, narrowing does not call the server.
  const [filter, setFilter] = useState<ConfidenceFilter>("all")
  const fileRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  const { logins, skipped } = parseLoginList(rawInput)
  const overLimit = logins.length > LINKED_MAX_PER_LIST
  const site = cleanSite(siteInput)
  const siteValue = site.ok ? site.site : ""
  const importedAfterIso = localToUtcIso(importedWindow.after)
  const importedBeforeIso = localToUtcIso(importedWindow.before)
  const counts = confidenceCounts(rows)
  const canRun = logins.length > 0 && !overLimit && site.ok && !running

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

  async function runLookup() {
    if (!canRun) return
    const controller = new AbortController()
    abortRef.current = controller
    setRunning(true)
    setStopped(false)
    setRows([])
    setFilter("all")
    setProgress({ done: 0, total: logins.length })
    const options = {
      want,
      site: siteValue,
      password: accountPasswordFor(logins, password),
      after: importedAfterIso,
      before: importedBeforeIso,
    }
    try {
      let done = 0
      for (const chunk of splitChunks(logins, LINKED_REQUEST_SIZE)) {
        let batch: LinkedRow[]
        try {
          const res = await fetch("/api/lookup/associate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(buildAssociateBody(chunk, options)),
            signal: controller.signal,
          })
          const json = await res.json()
          if (!res.ok || !json.success) throw new Error(json.error || `Lookup failed (${res.status})`)
          batch = (json.results as AssociateResultJson[]).map(result => ({ login: result.login, result }))
        } catch (err) {
          if (controller.signal.aborted) break
          const message = err instanceof Error ? err.message : "Lookup failed"
          batch = chunk.map(login => ({ login, failed: message }))
        }
        done += chunk.length
        setRows(prev => [...prev, ...batch])
        setProgress({ done, total: logins.length })
      }
    } finally {
      setStopped(controller.signal.aborted)
      setRunning(false)
      abortRef.current = null
    }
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
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Look for the linked</label>
          <SegmentedToggle label="Kind of login to find" value={want} options={WANT_OPTIONS} onChange={setWant} disabled={running} />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Logins (one per line, max {LINKED_MAX_PER_LIST})
          </label>
          <Textarea
            value={rawInput}
            onChange={e => { setRawInput(e.target.value); setFileName(null) }}
            placeholder={"alice_w\nbob.example@mail.test\n+15550100\n..."}
            className="resize-none font-mono text-xs min-h-[180px]"
            spellCheck={false}
            disabled={running}
          />
          <div className="flex items-center justify-between">
            <span className={`text-[10px] ${overLimit ? "text-destructive font-medium" : "text-muted-foreground"}`}>
              {logins.length} / {LINKED_MAX_PER_LIST} logins{overLimit && " — too many"}
              {skipped > 0 && ` · ${skipped} skipped (too long or odd characters)`}
            </span>
            {rawInput && !running && (
              <button
                type="button"
                onClick={() => { setRawInput(""); setFileName(null); setRows([]) }}
                className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-0.5"
              >
                <X className="h-2.5 w-2.5" />Clear
              </button>
            )}
          </div>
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
        </div>

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Site the logins are known from (optional)</label>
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

        {logins.length === 1 && (
          <div className="space-y-1">
            <label className="text-[10px] uppercase tracking-wider text-muted-foreground">A password the account is known to use (optional)</label>
            <Input
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              maxLength={PASSWORD_MAX_LENGTH}
              className="font-mono text-xs"
              disabled={running}
            />
            <p className="text-[10px] text-muted-foreground">Sent in the request body only. Never logged, never shown again.</p>
          </div>
        )}

        <div className="space-y-1">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground">Only imported in a window (optional)</label>
          <div><ImportedWindowFilter value={importedWindow} onChange={setImportedWindow} /></div>
        </div>

        {overLimit && (
          <div className="flex items-start gap-2 rounded-md bg-destructive/10 border border-destructive/20 p-2">
            <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0 mt-0.5" />
            <p className="text-[11px] text-destructive">Remove {logins.length - LINKED_MAX_PER_LIST} login{logins.length - LINKED_MAX_PER_LIST === 1 ? "" : "s"} to continue.</p>
          </div>
        )}

        {running ? (
          <Button variant="outline" className="w-full" onClick={() => abortRef.current?.abort()}>
            <Square className="mr-2 h-4 w-4" />Stop
          </Button>
        ) : (
          <Button className="w-full" onClick={runLookup} disabled={!canRun}>
            <Search className="mr-2 h-4 w-4" />Find linked logins{logins.length > 0 ? ` for ${logins.length}` : ""}
          </Button>
        )}
      </div>

      {/* ── Right panel: results ── */}
      <div className="flex-1 overflow-auto p-4">
        {rows.length === 0 && !running && (
          <div className="flex h-full items-center justify-center text-muted-foreground text-sm">
            Paste logins on the left and press Find linked logins
          </div>
        )}

        {(rows.length > 0 || running) && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="secondary">
                  {running ? `Checked ${progress.done} of ${progress.total}` : `${rows.length} checked`}
                </Badge>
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
                <LinkedLoginBlock key={`${i}-${row.login}`} row={row} filter={filter} onCopy={copy} />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
