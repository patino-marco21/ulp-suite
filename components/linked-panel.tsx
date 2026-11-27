"use client"

import { useMemo, useRef, useState, type KeyboardEvent } from "react"
import { AlertTriangle, ChevronDown, ChevronRight, Download, Loader2, RotateCw, Search, Square, Upload, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/hooks/use-toast"
import { localToUtcIso } from "@/lib/imported-window"
import { ImportedWindowFilter, EMPTY_IMPORTED_WINDOW, type ImportedWindowValue } from "@/components/imported-window-filter"
import { SegmentedToggle } from "@/components/segmented-toggle"
import { LinkedLoginBlock } from "@/components/linked-login-results"
import { LinkedPasswordResults, type PasswordViewState, type SummaryState } from "@/components/linked-password-results"
import { LinkedOverview, type OverviewLookup } from "@/components/linked-overview"
import { LinkedGuide } from "@/components/linked-guide"
import { HowSure } from "@/components/linked-confidence"
import {
  LINKED_MAX_FILE_BYTES, LINKED_MIN_EVIDENCE_PASSWORD, LINKED_MAX_PER_LIST, LINKED_MAX_SKIPPED_SHOWN, LINKED_REQUEST_SIZE, PASSWORD_DEFAULT_LIMIT, PASSWORD_MAX_LIMIT,
  accountPasswordFor, buildAssociateBody, buildPasswordBody, cleanSite, clampLimit, confidenceCounts, describeKinds, findLinkedTarget,
  keepAnswered, kindCounts, linkedCsv, loginKey, parseInputList, passwordCounts, remainingEntries, rowMatches, splitChunks, summarizeRun,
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
  { value: "any", label: "Any" },
  { value: "email", label: "E-mail" },
  { value: "username", label: "Username" },
  { value: "phone", label: "Phone" },
] as const satisfies ReadonlyArray<{ value: PasswordType; label: string }>

const MODE_OPTIONS = [
  { value: "auto", label: "Logins" },
  { value: "password", label: "A password" },
] as const satisfies ReadonlyArray<{ value: InputMode; label: string }>

const CHIP_DOT: Record<Exclude<ConfidenceFilter, "all">, string> = { high: "bg-green-500", medium: "bg-amber-500", low: "bg-muted-foreground/60" }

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
  const [pwType, setPwType] = useState<PasswordType>("any")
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
  // The overview of a login opened from a list or from a password's logins: it is the screen of the page, with Back to the results, which stay as they were.
  const [opened, setOpened] = useState<{ id: number; login: string; lookup?: OverviewLookup } | null>(null)
  const openedId = useRef(0)
  const resultsRef = useRef<HTMLDivElement>(null)
  const resultsScroll = useRef(0)
  // one login looked up on its own: its overview is shown in the page, with the options of that lookup
  const [single, setSingle] = useState<{ id: number; login: string; lookup: OverviewLookup } | null>(null)
  const singleId = useRef(0)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  const isPassword = inputMode === "password"
  const parsed = useMemo(() => parseInputList(rawInput), [rawInput])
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

  const kindChips = describeKinds(kinds).split(" · ").filter(Boolean)
  const pwCounts = passwordCounts(entries)
  // The Options field is for one login that was not written with its own password.
  const askAccountPassword = !isPassword && entries.length === 1 && !entries[0].password
  const visibleRows = rows.filter(row => rowMatches(row, filter))
  const summary = summarizeRun(rows)
  const windowSet = Boolean(importedWindow.after || importedWindow.before)
  // What the closed Options section holds, so a setting that is on is never out of sight.
  const siteOption = siteValue ? `site ${siteValue}` : ""
  const windowOption = windowSet ? "import window" : ""
  const activeOptions = (isPassword
    ? [pwType !== "any" ? `${pwType} logins` : "", clampLimit(limitInput) !== PASSWORD_DEFAULT_LIMIT ? `show ${clampLimit(limitInput)}` : "", siteOption, windowOption]
    : [want !== "auto" ? `look for ${want}` : "", siteOption, askAccountPassword && accountPassword ? "password given" : "", windowOption]
  ).filter(Boolean)
  // A site that is not a site must be seen: it is what keeps the button off.
  const optionsShown = optionsOpen || !site.ok

  /** A single-login overview or a password summary answers the input that was there when it ran: any edit, upload or mode switch must drop it, so a stale answer is never left on screen. */
  function clearStaleViews() {
    setOpened(null)
    setSingle(null)
    setPwView(null)
    setPwSummary({ status: "idle" })
  }

  function switchMode(mode: InputMode) {
    setInputMode(mode)
    clearStaleViews()
  }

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
    clearStaleViews()
  }

  /** Sends `list` in requests of ten, keeping `kept` (the answers of an earlier part of the same run) in front. */
  async function runEntries(list: LoginEntry[], kept: LinkedRow[]) {
    const controller = new AbortController()
    abortRef.current = controller
    setRunning(true)
    setStopped(false)
    clearStaleViews()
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
          const sentPassword = new Set(chunk.filter(entry => entry.password).map(entry => loginKey(entry.login)))
          batch = (json.results as AssociateResultJson[]).map(result => ({ login: result.login, result, withPassword: sentPassword.has(loginKey(result.login)) }))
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

  /** A top site of a password's summary was pressed: the same password, looked up on that site only. */
  async function narrowPassword(domain: string) {
    setSiteInput(domain)
    await runPassword(domain)
  }

  async function runPassword(narrowTo?: string) {
    if (!(narrowTo !== undefined ? isPassword && password !== "" && passwordOneLine && !pwLoading : canRunPassword) || !site.ok) return
    setPwLoading(true)
    setOpened(null)
    setPwView(null)
    setPwSummary({ status: "loading" })
    const domain = narrowTo ?? site.site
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

  /** One login on its own: no list to run, its overview is shown in the page. */
  function startSingle(entry: LoginEntry, lookup: OverviewLookup) {
    singleId.current += 1
    setOpened(null)
    setRows([])
    setStopped(false)
    setPwView(null)
    setPwSummary({ status: "idle" })
    setSingle({ id: singleId.current, login: entry.login, lookup })
  }

  /** The Look up button: one login opens its overview in the page, a list is checked one by one. */
  function startLookup() {
    if (entries.length === 1) {
      startSingle(entries[0], { want, site: siteValue, password: entries[0].password || accountPasswordFor(entries, accountPassword), after: importedAfterIso, before: importedBeforeIso })
    } else {
      void runEntries(entries, [])
    }
  }

  /** A login of the results, as the screen of the page: the results are kept (and where they were scrolled to) for Back. */
  function openLogin(login: string, lookup?: OverviewLookup) {
    resultsScroll.current = resultsRef.current?.scrollTop ?? 0
    openedId.current += 1
    setOpened({ id: openedId.current, login, lookup })
  }

  function closeOpened() {
    setOpened(null)
    // The results were only hidden, so they are where they were once they show again.
    requestAnimationFrame(() => { if (resultsRef.current) resultsRef.current.scrollTop = resultsScroll.current })
  }

  /** A login of a password's results: an e-mail looks for its username, any other login for an e-mail, pinned to its only site (the same as "Find linked" was). */
  function openRow(row: PasswordRowJson) {
    const target = findLinkedTarget(row)
    openLogin(target.login, { want: target.want, site: target.site, password: "", after: importedAfterIso, before: importedBeforeIso })
  }

  /** Ctrl+Enter looks up; in Password mode Enter does, since a password is one line. */
  function onBoxKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || e.shiftKey) return
    if (isPassword) {
      e.preventDefault()
      if (canRunPassword) void runPassword()
    } else if (e.ctrlKey || e.metaKey) {
      e.preventDefault()
      if (canRunLogins) startLookup()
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
    <div className="flex flex-1 flex-col overflow-auto md:flex-row md:overflow-hidden">
      {/* ── Left panel: input ── */}
      <div className="flex w-full shrink-0 flex-col gap-3 border-b p-4 md:w-80 md:overflow-auto md:border-b-0 md:border-r">
        <SegmentedToggle label="What the box holds" value={inputMode} options={MODE_OPTIONS} onChange={switchMode} disabled={running || pwLoading} />

        <div className="flex flex-col gap-1.5">
          <label htmlFor="linked-box" className="text-xs font-medium">
            {isPassword ? "The password, as typed" : `E-mails, usernames or phones, one per line (up to ${LINKED_MAX_PER_LIST})`}
          </label>
          {!isPassword && (
            <p className="text-xs text-muted-foreground">
              Write <span className="font-mono">login:password</span> to match on the password too: the e-mail that uses the same one is the strongest link.
            </p>
          )}
          <Textarea
            id="linked-box"
            value={rawInput}
            onChange={e => { setRawInput(e.target.value); setFileName(null); clearStaleViews() }}
            onKeyDown={onBoxKey}
            placeholder={isPassword ? "the password, exactly as it is" : "alice_w:her-password\nbob.example@mail.test\n+1 (555) 010-0100\n..."}
            className="resize-none font-mono text-xs min-h-[160px]"
            spellCheck={false}
            disabled={running}
          />
          <div className="flex min-h-5 items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1">
              {isPassword ? (
                !passwordOneLine && <span className="text-xs text-destructive">A password is one line.</span>
              ) : (
                <>
                  {kindChips.length > 0 && <span className="text-xs text-muted-foreground">Recognized</span>}
                  {kindChips.map(chip => <Badge key={chip} variant="secondary" className="text-xs font-normal">{chip}</Badge>)}
                  {pwCounts.given > 0 && <Badge variant="secondary" className="text-xs font-normal">{pwCounts.given} with a password</Badge>}
                  {pwCounts.tooShort > 0 && (
                    <span className="text-xs text-amber-500">
                      {pwCounts.tooShort} password{pwCounts.tooShort === 1 ? " is" : "s are"} under {LINKED_MIN_EVIDENCE_PASSWORD} characters: sent, but not evidence
                    </span>
                  )}
                  {overLimit && <span className="text-xs font-medium text-destructive">{entries.length} is too many</span>}
                  {parsed.skipped > 0 && <span className="text-xs text-muted-foreground">{parsed.skipped} skipped (too long or odd characters)</span>}
                </>
              )}
            </div>
            {rawInput && !running && (
              <button
                type="button"
                onClick={() => { setRawInput(""); setFileName(null); setRows([]); setAccountPassword(""); clearStaleViews() }}
                className="shrink-0 text-xs text-muted-foreground hover:text-foreground flex items-center gap-0.5"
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
              <Button type="button" variant="ghost" size="sm" className="h-7 justify-start px-2 text-xs text-muted-foreground" onClick={() => fileRef.current?.click()} disabled={running}>
                <Upload className="mr-1.5 h-3.5 w-3.5" />
                {fileName ? fileName : "or load a .txt list"}
              </Button>
            </>
          )}
        </div>

        {!isPassword && parsed.skippedSites.length > 0 && (
          <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs">
            <div className="font-medium">Not a login, skipped ({parsed.skippedSites.length})</div>
            <div className="font-mono text-muted-foreground break-all">
              {parsed.skippedSites.slice(0, LINKED_MAX_SKIPPED_SHOWN).join(", ")}{parsed.skippedSites.length > LINKED_MAX_SKIPPED_SHOWN ? ", …" : ""}
            </div>
          </div>
        )}

        {overLimit && (
          <div className="flex items-start gap-2 rounded-md bg-destructive/10 border border-destructive/20 p-2">
            <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0 mt-0.5" />
            <p className="text-xs text-destructive">Remove {entries.length - LINKED_MAX_PER_LIST} login{entries.length - LINKED_MAX_PER_LIST === 1 ? "" : "s"} to continue.</p>
          </div>
        )}

        {isPassword ? (
          <div className="flex flex-col gap-1.5">
            <Button className="w-full" onClick={() => void runPassword()} disabled={!canRunPassword}>
              {pwLoading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Looking up…</> : <><Search className="mr-2 h-4 w-4" />Find logins</>}
            </Button>
            <p className="text-center text-xs text-muted-foreground">or press Enter in the box</p>
          </div>
        ) : running ? (
          <Button variant="outline" className="w-full" onClick={() => abortRef.current?.abort()}>
            <Square className="mr-2 h-4 w-4" />Stop
          </Button>
        ) : (
          <div className="flex flex-col gap-1.5">
            <Button className="w-full" onClick={startLookup} disabled={!canRunLogins}>
              <Search className="mr-2 h-4 w-4" />
              {entries.length === 0 ? "Look up" : entries.length === 1 ? "Look up this login" : `Look up ${entries.length} logins`}
            </Button>
            {canRunRest && (
              <Button variant="outline" className="w-full" onClick={() => runEntries(rest, keepAnswered(rows))}>
                <RotateCw className="mr-2 h-4 w-4" />Run the rest ({rest.length})
              </Button>
            )}
            <p className="text-center text-xs text-muted-foreground">or press Ctrl+Enter in the box</p>
          </div>
        )}

        {/* ── Options: everything that has a default, out of the way, with what is set shown on the line ── */}
        <div className="rounded-md border">
          <button
            type="button"
            onClick={() => setOptionsOpen(o => !o)}
            aria-expanded={optionsShown}
            className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-xs font-medium"
          >
            {optionsShown ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
            Options
            <span className="min-w-0 flex-1 truncate text-right text-xs font-normal text-muted-foreground">
              {activeOptions.length > 0 ? activeOptions.join(" · ") : "none set"}
            </span>
          </button>
          {optionsShown && (
            <div className="flex flex-col gap-3 border-t p-3">
              {!isPassword && (
                <div className="space-y-1">
                  <label className="text-xs font-medium">What to look for</label>
                  <SegmentedToggle label="Kind of login to find" value={want} options={WANT_OPTIONS} onChange={setWant} disabled={running} />
                  {want === "auto" && <p className="text-xs text-muted-foreground">Auto: an e-mail looks for its username, anything else for an e-mail address.</p>}
                </div>
              )}

              {isPassword && (
                <>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">Show logins of this kind</label>
                    <SegmentedToggle label="Kind of login that uses it" value={pwType} options={TYPE_OPTIONS} onChange={setPwType} disabled={pwLoading} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">How many logins to show (1 to {PASSWORD_MAX_LIMIT})</label>
                    <Input type="number" min={1} max={PASSWORD_MAX_LIMIT} value={limitInput} onChange={e => setLimitInput(e.target.value)} className="text-xs" />
                  </div>
                </>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium">{isPassword ? "Only on this site" : "A site the login is known from"}</label>
                <Input
                  value={siteInput}
                  onChange={e => setSiteInput(e.target.value)}
                  placeholder="example.com"
                  className="font-mono text-xs"
                  spellCheck={false}
                  disabled={running}
                />
                {!site.ok
                  ? <p className="text-xs text-destructive">That is not a site name. Use a host such as example.com.</p>
                  : <p className="text-xs text-muted-foreground">{isPassword ? "Optional. Keeps a very common password from timing out." : "Optional. Narrows the search to what the login did on that site."}</p>}
              </div>

              {askAccountPassword && (
                <div className="space-y-1">
                  <label className="text-xs font-medium">A password the account uses</label>
                  <Input
                    value={accountPassword}
                    onChange={e => setAccountPassword(e.target.value)}
                    className="font-mono text-xs"
                    spellCheck={false}
                    autoComplete="off"
                    disabled={running}
                  />
                  <p className="text-xs text-muted-foreground">Optional. Gives the search a strong start. Sent in the request body only, never logged.</p>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium">Only rows imported in a window</label>
                <div><ImportedWindowFilter value={importedWindow} onChange={setImportedWindow} /></div>
                <p className="text-xs text-muted-foreground">Optional. Applies to the search for linked logins. The counts in an overview always cover all time.</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Right panel: results, or the overview of one login in their place ── */}
      <div className="flex min-h-[50vh] min-w-0 flex-1 flex-col md:min-h-0 md:overflow-hidden">
        {(opened ?? (!isPassword ? single : null)) && (() => {
          const shown = opened ?? single!
          return (
            <LinkedOverview
              key={shown.id}
              login={shown.login}
              lookup={shown.lookup}
              onExit={opened ? closeOpened : undefined}
              exitLabel={isPassword ? "Logins of the password" : `The ${rows.length} results`}
            />
          )
        })()}
        {/* The results stay in the page while an overview is open, so Back finds them as they were. */}
        {isPassword ? (
          <div ref={resultsRef} className={`flex-1 overflow-auto p-4 ${opened ? "hidden" : ""}`}>
            {!pwView && !pwLoading && <LinkedGuide mode="password" />}
            {pwLoading && !pwView && (
              <div className="flex h-full items-center justify-center gap-2 text-muted-foreground text-sm">
                <Loader2 className="h-5 w-5 animate-spin" />Looking for the logins that use it…
              </div>
            )}
            {pwView && <LinkedPasswordResults view={pwView} summary={pwSummary} onOverview={openRow} onNarrowSite={site => void narrowPassword(site)} onCopy={text => copy(text, "Password")} />}
          </div>
        ) : !single && (
          <div ref={resultsRef} className={`flex-1 overflow-auto p-4 ${opened ? "hidden" : ""}`}>
            {rows.length === 0 && !running && <LinkedGuide mode="logins" />}
            {(rows.length > 0 || running) && (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {running
                        ? <><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />Checking {progress.done} of {progress.total}</>
                        : `${rows.length} checked`}
                      {stopped && <Badge variant="outline" className="font-normal">Stopped after {progress.done} of {progress.total}</Badge>}
                    </div>
                    {rows.length > 0 && (
                      <p className="text-sm text-muted-foreground">
                        {summary.withLinks} with linked logins · {summary.none} none found{summary.failed > 0 ? ` · ${summary.failed} failed` : ""}
                      </p>
                    )}
                  </div>
                  {rows.length > 0 && (
                    <Button size="sm" variant="outline" onClick={downloadCsv}>
                      <Download className="mr-1.5 h-3.5 w-3.5" />Export CSV
                    </Button>
                  )}
                </div>
                {running && <Progress value={progress.total > 0 ? (progress.done / progress.total) * 100 : 0} className="h-1.5" />}
                {counts.all > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Show linked logins of one level">
                      <span className="mr-1 text-xs text-muted-foreground">Show</span>
                      {CHIPS.map(chip => (
                        <button
                          key={chip.key}
                          type="button"
                          onClick={() => setFilter(chip.key)}
                          aria-pressed={filter === chip.key}
                          title={chip.key === "all" ? "Every linked login found" : `Only the ones at ${chip.key} confidence`}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            filter === chip.key ? "border-primary/50 bg-primary/10 font-medium" : "text-muted-foreground hover:bg-muted/40 hover:text-foreground"
                          }`}
                        >
                          {chip.key !== "all" && <span aria-hidden className={`h-2 w-2 rounded-full ${CHIP_DOT[chip.key]}`} />}
                          {chip.label} <span className="tabular-nums">{counts[chip.key]}</span>
                        </button>
                      ))}
                    </div>
                    <HowSure />
                  </div>
                )}
                {filter !== "all" && visibleRows.length < rows.length && (
                  <p className="text-xs text-muted-foreground">
                    {rows.length - visibleRows.length} login{rows.length - visibleRows.length === 1 ? "" : "s"} hidden: none of their linked logins is at {filter} confidence.{" "}
                    <button type="button" className="underline underline-offset-2 hover:text-foreground" onClick={() => setFilter("all")}>Show all</button>
                  </p>
                )}
                <div className="flex flex-col gap-2">
                  {visibleRows.map(row => (
                    <LinkedLoginBlock key={`${rows.indexOf(row)}-${row.login}`} row={row} filter={filter} onCopy={copy} onOverview={login => openLogin(login)} />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
