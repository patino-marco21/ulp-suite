"use client"

import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent } from "react"
import { ArrowLeft, ChevronRight, Copy, Download, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { CappedNote, LinkedTab, PasswordsTab, SitesTab } from "@/components/linked-overview-panels"
import { useAddedSites, useSiteMarks, type Load } from "@/components/linked-overview-hooks"
import { KindPill, Loading } from "@/components/linked-ui"
import { useToast } from "@/hooks/use-toast"
import {
  buildAssociateBody, classifyLogin,
  type AssociateResultJson, type CountedLoginJson, type PasswordRowJson, type WantChoice,
} from "@/lib/linked-input"
import { REUSE_LIMITS, overviewCsv, overviewTiles, reusablePasswords, summarizeReuse, type OverviewTile, type ReuseGroup } from "@/lib/linked-reuse"

const JSON_HEADERS = { "Content-Type": "application/json" }

/** What the run that opened the overview asked for. It applies to the first login only: a login opened from inside the overview is looked up with the defaults. */
export interface OverviewLookup {
  want: WantChoice
  /** Already cleaned (cleanSite); '' for none. */
  site: string
  password: string
  after: string | null
  before: string | null
}

interface LinkedOverviewProps {
  /** The login to show first. A different login is a different overview: give the component a `key`. */
  login: string
  lookup?: OverviewLookup
  /** Inside a dialog the title and description are the dialog's own, so the screen reader finds them. */
  inDialog?: boolean
  /**
   * Set when the overview was opened from a list of results: Back on the first login returns there (the results are kept as they were), and the trail starts
   * at `exitLabel`.
   */
  onExit?: () => void
  exitLabel?: string
}

type Tab = "linked" | "sites" | "passwords"
const TABS: ReadonlyArray<Tab> = ["linked", "sites", "passwords"]

/**
 * One of the three answers above the sections, and the tab that opens it. A solid border is a count, a dashed one a guess. The number comes first, with what it
 * counts and one plain line, so the page can be read before anything is opened.
 */
function Tile({ id, panelId, selected, guess, question, tile, load, waiting, onSelect }: {
  id: string
  panelId: string
  selected: boolean
  guess?: boolean
  question: string
  tile: OverviewTile | null
  load: Load<unknown>["status"]
  /** What to say under the number while the line is not there yet. */
  waiting?: string
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="tab"
      id={id}
      aria-selected={selected}
      aria-controls={panelId}
      onClick={onSelect}
      className={`min-w-0 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${guess ? "border-dashed" : ""} ${selected ? "border-primary/60 bg-primary/5 ring-1 ring-primary/30" : "hover:bg-muted/40"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs text-muted-foreground">
        <span>{question}</span>
        {guess && <span className="italic" title="A guess from shared passwords: each linked login says why it was suggested">a guess</span>}
      </div>
      {load === "loading" && <div className="mt-1.5 flex items-center gap-1.5 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Checking…</div>}
      {load === "error" && <div className="mt-1.5 text-sm text-destructive">Could not load</div>}
      {load === "ready" && tile && (
        <>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-2xl font-semibold tabular-nums leading-none">{tile.value}</span>
            <span className="text-sm text-muted-foreground">{tile.unit}</span>
          </div>
          <div className="mt-1 text-xs text-muted-foreground">{tile.note ?? waiting ?? " "}</div>
        </>
      )}
    </button>
  )
}

interface Crumb {
  label: string
  mono: boolean
  /** Where pressing it goes back to. */
  go: () => void
}

/** The path taken: the logins opened, then the views of stored data on top of the last one. Every crumb but the last goes back to it. */
function Breadcrumb({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav aria-label="Where you are" className="flex min-w-0 flex-1 items-center gap-1 text-xs text-muted-foreground">
      {crumbs.map((c, i) => (
        <Fragment key={i}>
          {i > 0 && <ChevronRight className="h-3 w-3 shrink-0" aria-hidden />}
          {i === crumbs.length - 1
            ? <span aria-current="page" className={`min-w-0 max-w-[16rem] truncate font-medium text-foreground ${c.mono ? "font-mono" : ""}`} title={c.label}>{c.label}</span>
            : <button type="button" onClick={c.go} title={c.label} className={`min-w-0 max-w-[12rem] truncate rounded hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${c.mono ? "font-mono" : ""}`}>{c.label}</button>}
        </Fragment>
      ))}
    </nav>
  )
}

/**
 * Everything the table holds and links to one login, answer first: three tiles (the linked logins, the sites, the passwords) that are also the tabs, so one thing
 * is on screen at a time. The linked logins are a guess and say so; the sites and passwords are counted. Every part is its own request, so the quick counts
 * appear first and a slow association never holds the rest. Opening a login named inside (a linked login, a sharer of a password) keeps a trail, so Back and the
 * breadcrumb return to where it came from.
 */
export function LinkedOverview({ login, lookup, inDialog = false, onExit, exitLabel = "Results" }: LinkedOverviewProps) {
  const { toast } = useToast()
  const uid = useId()
  // `site` of a step: undefined follows the options of the run that opened the overview, '' means no site, a name links the login by that site.
  const [trail, setTrail] = useState<Array<{ login: string; want: WantChoice; site?: string }>>([{ login, want: lookup?.want ?? "auto" }])
  const [counted, setCounted] = useState<Load<CountedLoginJson>>({ status: "loading" })
  const [linked, setLinked] = useState<Load<AssociateResultJson>>({ status: "loading" })
  const [reuse, setReuse] = useState<Load<ReuseGroup[]>>({ status: "loading" })
  // The tab pressed; until one is, the page opens on the linked logins, or on the sites when none were found.
  const [picked, setPicked] = useState<Tab | null>(null)
  // The site open under its row in the Sites tab. A site pressed anywhere else on the screen of this login opens it there.
  const [openSite, setOpenSite] = useState<string | null>(null)
  // What was already asked for, so Back to a login shows it at once instead of searching again.
  const cache = useRef(new Map<string, unknown>())
  const scrollRef = useRef<HTMLDivElement>(null)

  const current = trail[trail.length - 1]
  const atFirst = trail.length === 1
  const opts = atFirst ? lookup : undefined
  const effectiveSite = current.site !== undefined ? current.site : (opts?.site ?? "")
  const { added, total: addedTotal } = useAddedSites(linked, counted)

  // The counted group.
  useEffect(() => {
    const key = `counted|${current.login}`
    const hit = cache.current.get(key) as CountedLoginJson | undefined
    if (hit) {
      setCounted({ status: "ready", data: hit })
      return
    }
    const controller = new AbortController()
    setCounted({ status: "loading" })
    fetch("/api/lookup/counted", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ login: current.login }), signal: controller.signal })
      .then(async res => {
        const json = await res.json()
        if (!res.ok || !json.success) throw new Error(res.status === 408 ? "This login is too common to count in time." : json.error || `Counting failed (${res.status})`)
        cache.current.set(key, json)
        setCounted({ status: "ready", data: json as CountedLoginJson })
      })
      .catch(err => {
        if (controller.signal.aborted) return
        setCounted({ status: "error", message: err instanceof Error ? err.message : "Counting failed" })
      })
    return () => controller.abort()
  }, [current.login])

  // Linked identities: the association of this login, for the kind of login asked for.
  useEffect(() => {
    const key = `linked|${JSON.stringify([current.login, current.want, effectiveSite, opts?.password ?? "", opts?.after ?? null, opts?.before ?? null])}`
    const hit = cache.current.get(key) as AssociateResultJson | undefined
    if (hit) {
      setLinked({ status: "ready", data: hit })
      return
    }
    const controller = new AbortController()
    setLinked({ status: "loading" })
    const body = buildAssociateBody([{ login: current.login, kind: classifyLogin(current.login) }], {
      want: current.want,
      site: effectiveSite,
      password: opts?.password ?? "",
      after: opts?.after ?? null,
      before: opts?.before ?? null,
      variants: true, // one login: the extra second or two is not felt, and a list does not ask for it
    })
    fetch("/api/lookup/associate", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body), signal: controller.signal })
      .then(async res => {
        const json = await res.json()
        if (!res.ok || !json.success) throw new Error(json.error || `Lookup failed (${res.status})`)
        const result = (json.results as AssociateResultJson[])[0]
        cache.current.set(key, result)
        setLinked({ status: "ready", data: result })
      })
      .catch(err => {
        if (controller.signal.aborted) return
        setLinked({ status: "error", message: err instanceof Error ? err.message : "Lookup failed" })
      })
    return () => controller.abort()
  }, [current.login, current.want, effectiveSite, opts])

  // Password reuse: the other logins that share the passwords this login uses. It waits for the counted group, which says which passwords those are.
  useEffect(() => {
    if (counted.status === "error") {
      setReuse({ status: "error", message: "The passwords could not be counted, so reuse was not checked." })
      return
    }
    if (counted.status !== "ready") {
      setReuse({ status: "loading" })
      return
    }
    const passwords = reusablePasswords(counted.data.password_list, opts?.password ?? "")
    if (passwords.length === 0) {
      setReuse({ status: "ready", data: [] })
      return
    }
    const key = `reuse|${JSON.stringify([current.login, passwords])}`
    const hit = cache.current.get(key) as ReuseGroup[] | undefined
    if (hit) {
      setReuse({ status: "ready", data: hit })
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
      return summarizeReuse(current.login, password, json.results as PasswordRowJson[], Boolean(json.has_more), Boolean(json.partial))
    }))
      .then(groups => {
        cache.current.set(key, groups)
        setReuse({ status: "ready", data: groups })
      })
      .catch(err => {
        if (controller.signal.aborted) return
        setReuse({ status: "error", message: err instanceof Error ? err.message : "Lookup failed" })
      })
    return () => controller.abort()
  }, [current.login, counted, opts])

  function copy(text: string) {
    navigator.clipboard.writeText(text)
    toast({ title: "Copied" })
  }

  /** Another login: its own screen, with Back to this one. */
  function open(next: string) {
    setPicked(null)
    setOpenSite(null)
    setTrail(t => [...t, { login: next, want: "auto" }])
  }

  /** A site of this login pressed anywhere on its screen: the Sites tab, with that site open. */
  function goSite(site: string) {
    setPicked("sites")
    setOpenSite(site)
  }

  function setWant(next: WantChoice) {
    setTrail(t => t.map((step, i) => (i === t.length - 1 ? { ...step, want: next } : step)))
  }

  /** Link the login by the password it has on one site (the way to a high link); '' drops the site again. The answer is on the linked logins. */
  function narrowTo(site: string) {
    setPicked("linked")
    setTrail(t => t.map((step, i) => (i === t.length - 1 ? { ...step, site } : step)))
  }

  function select(next: Tab) {
    setPicked(next)
    scrollRef.current?.scrollTo({ top: 0 })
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
  const tiles = overviewTiles(data, linked.status === "ready" ? linked.data : null, reuse.status === "ready" ? reuse.data : null, addedTotal)
  const marks = useSiteMarks(Array.from(new Set([...(data?.top_sites.map(s => s.domain) ?? []), ...(data?.password_list.flatMap(p => p.domains) ?? []), ...Object.values(added).flat()].filter(Boolean))))
  const windowSet = Boolean(opts && (opts.after || opts.before))
  const noneLinked = linked.status === "ready" && linked.data.candidates.length === 0 && data !== null && data.rows > 0
  const tab: Tab = picked ?? (noneLinked ? "sites" : "linked")
  const canBack = !atFirst || Boolean(onExit)
  const backTo = !atFirst ? trail[trail.length - 2].login : exitLabel
  function back() {
    if (!atFirst) {
      setPicked(null)
      setOpenSite(null)
      setTrail(t => t.slice(0, -1))
    } else onExit?.()
  }
  // The path: where the list was, then every login opened from it. Every crumb but the last goes back to it.
  const crumbs: Crumb[] = [
    ...(onExit ? [{ label: exitLabel, mono: false, go: onExit }] : []),
    ...trail.map((step, i) => ({
      label: step.login,
      mono: true,
      go: () => {
        if (i === trail.length - 1) return
        setPicked(null)
        setOpenSite(null)
        setTrail(t => t.slice(0, i + 1))
      },
    })),
  ]
  const Title = inDialog ? DialogTitle : "h2"
  const Description = inDialog ? DialogDescription : "p"
  const tabId = (t: Tab) => `${uid}-tab-${t}`
  const panelId = `${uid}-panel`

  /** Left and right move between the tiles, as in any tab list. */
  function onTabsKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return
    e.preventDefault()
    const next = TABS[(TABS.indexOf(tab) + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]
    select(next)
    document.getElementById(tabId(next))?.focus()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* ── Header: stays in view while the panel scrolls ── */}
      <div className={`flex flex-col gap-3 border-b px-6 pb-4 ${inDialog ? "pt-6 pr-12" : "pt-4"}`}>
        {canBack && (
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="outline" className="h-7 shrink-0 text-xs" title={`Back to ${backTo}`} onClick={back}>
              <ArrowLeft className="mr-1 h-3.5 w-3.5" />Back
            </Button>
            <Breadcrumb crumbs={crumbs} />
          </div>
        )}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <KindPill login={current.login} />
              <Title className="break-all font-mono text-lg font-semibold leading-snug">{current.login}</Title>
              <Button type="button" size="icon" variant="ghost" className="h-7 w-7 shrink-0" title="Copy login" onClick={() => copy(current.login)}>
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
            <Description className="mt-1 text-xs text-muted-foreground">
              {windowSet
                ? "Counts cover all time. The imported window applies to the linked logins only."
                : "Pick a tile. Everything you press opens right where it is; only another login opens its own screen."}
            </Description>
          </div>
          <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={downloadCsv} disabled={counted.status !== "ready" && linked.status !== "ready"}>
            <Download className="mr-1.5 h-3.5 w-3.5" />Export CSV
          </Button>
        </div>
        <div role="tablist" aria-label="What the table holds and links to this login" onKeyDown={onTabsKey} className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-2">
          <Tile id={tabId("linked")} panelId={panelId} selected={tab === "linked"} guess question="Same person?" tile={tiles.linked} load={linked.status} onSelect={() => select("linked")} />
          <Tile id={tabId("sites")} panelId={panelId} selected={tab === "sites"} question="Where it appears" tile={tiles.sites} load={counted.status} onSelect={() => select("sites")} />
          <Tile
            id={tabId("passwords")}
            panelId={panelId}
            selected={tab === "passwords"}
            question="Passwords it uses"
            tile={tiles.passwords}
            load={counted.status}
            waiting={reuse.status === "loading" ? "Checking who else uses them…" : reuse.status === "error" ? "Reuse was not checked" : undefined}
            onSelect={() => select("passwords")}
          />
        </div>
      </div>

      <div ref={scrollRef} role="tabpanel" id={panelId} aria-labelledby={tabId(tab)} className="min-h-0 flex-1 overflow-auto px-6 py-5">
        <div className="flex flex-col gap-4">
          {tab !== "linked" && counted.status === "loading" && <Loading what="Counting…" />}
          {tab !== "linked" && counted.status === "error" && <p className="py-2 text-sm text-destructive">{counted.message}</p>}
          {tab !== "linked" && data?.capped && <CappedNote />}
          {tab === "linked" && (
            <LinkedTab
              linked={linked}
              want={current.want}
              onWant={setWant}
              site={effectiveSite}
              onDropSite={() => narrowTo("")}
              added={added}
              marks={marks}
              onOpen={open}
              onCopy={copy}
            />
          )}
          {tab === "sites" && data && (
            <SitesTab
              data={data}
              login={current.login}
              site={effectiveSite}
              marks={marks}
              candidates={linked.status === "ready" ? linked.data.candidates : []}
              openSite={openSite}
              onOpenSite={setOpenSite}
              onNarrow={narrowTo}
              onOpenLogin={open}
              onCopy={copy}
            />
          )}
          {tab === "passwords" && data && (
            <PasswordsTab
              data={data}
              login={current.login}
              reuse={reuse}
              linked={linked}
              marks={marks}
              onSite={goSite}
              onOpen={open}
              onCopy={copy}
            />
          )}
        </div>
      </div>
    </div>
  )
}
