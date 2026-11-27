"use client"

import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent } from "react"
import { ArrowLeft, ChevronRight, Copy, Download, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { CappedNote, LinkedTab, PasswordsTab, SitesTab } from "@/components/linked-overview-panels"
import { useAddedSites, useSiteMarks, type Load } from "@/components/linked-overview-hooks"
import { LinkedDetailView, type DetailContext } from "@/components/linked-detail"
import { KindPill, Loading } from "@/components/linked-ui"
import { useToast } from "@/hooks/use-toast"
import { detailCrumb, detailKey, detailTitle, type DetailStep } from "@/lib/linked-detail"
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
  /** A view to open on top of the overview (a site or a password was pressed on the page): Back returns to the overview. */
  initialDetail?: DetailStep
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
export function LinkedOverview({ login, lookup, inDialog = false, initialDetail }: LinkedOverviewProps) {
  const { toast } = useToast()
  const uid = useId()
  // `site` of a step: undefined follows the options of the run that opened the overview, '' means no site, a name links the login by that site.
  const [trail, setTrail] = useState<Array<{ login: string; want: WantChoice; site?: string }>>([{ login, want: lookup?.want ?? "auto" }])
  const [counted, setCounted] = useState<Load<CountedLoginJson>>({ status: "loading" })
  const [linked, setLinked] = useState<Load<AssociateResultJson>>({ status: "loading" })
  const [reuse, setReuse] = useState<Load<ReuseGroup[]>>({ status: "loading" })
  // The tab pressed; until one is, the page opens on the linked logins, or on the sites when none were found.
  const [picked, setPicked] = useState<Tab | null>(null)
  // Views opened on top of the overview by pressing a site, a password, a count or a row; the last one is shown, Back removes it.
  const [detail, setDetail] = useState<DetailStep[]>(initialDetail ? [initialDetail] : [])
  const scrollRef = useRef<HTMLDivElement>(null)

  const current = trail[trail.length - 1]
  const atFirst = trail.length === 1
  const opts = atFirst ? lookup : undefined
  const effectiveSite = current.site !== undefined ? current.site : (opts?.site ?? "")
  const { added, total: addedTotal } = useAddedSites(linked, counted)

  // The counted group.
  useEffect(() => {
    const controller = new AbortController()
    setCounted({ status: "loading" })
    fetch("/api/lookup/counted", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ login: current.login }), signal: controller.signal })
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
  }, [current.login])

  // Linked identities: the association of this login, for the kind of login asked for.
  useEffect(() => {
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
        setLinked({ status: "ready", data: (json.results as AssociateResultJson[])[0] })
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
      .then(groups => setReuse({ status: "ready", data: groups }))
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

  function open(next: string) {
    setDetail([])
    setPicked(null)
    setTrail(t => [...t, { login: next, want: "auto" }])
  }

  /** Show a view of stored data on top of what is shown. */
  function push(step: DetailStep) {
    setDetail(d => [...d, step])
  }

  function setWant(next: WantChoice) {
    setTrail(t => t.map((step, i) => (i === t.length - 1 ? { ...step, want: next } : step)))
  }

  /** Link the login by the password it has on one site (the way to a high link); '' drops the site again. The answer is on the linked logins. */
  function narrowTo(site: string) {
    setDetail([])
    setPicked("linked")
    setTrail(t => t.map((step, i) => (i === t.length - 1 ? { ...step, site } : step)))
  }

  function select(next: Tab) {
    setDetail([])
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
  const top = detail[detail.length - 1]
  const noneLinked = linked.status === "ready" && linked.data.candidates.length === 0 && data !== null && data.rows > 0
  const tab: Tab = picked ?? (noneLinked ? "sites" : "linked")
  const canBack = detail.length > 0 || !atFirst
  const backTo = detail.length > 1 ? detailTitle(detail[detail.length - 2]) : detail.length === 1 ? `the overview of ${current.login}` : !atFirst ? trail[trail.length - 2].login : ""
  function back() {
    if (detail.length > 0) setDetail(d => d.slice(0, -1))
    else {
      setPicked(null)
      setTrail(t => t.slice(0, -1))
    }
  }
  const crumbs: Crumb[] = [
    ...trail.map((step, i) => ({
      label: step.login,
      mono: true,
      // The login the overview is on keeps its tab; an earlier login opens fresh.
      go: () => {
        setDetail([])
        if (i < trail.length - 1) {
          setPicked(null)
          setTrail(t => t.slice(0, i + 1))
        }
      },
    })),
    ...detail.map((step, i) => ({ label: detailCrumb(step), mono: false, go: () => setDetail(d => d.slice(0, i + 1)) })),
  ]
  const ctx: DetailContext = {
    onStep: push,
    onOpenLogin: open,
    // Linking by a site is for the login the overview is about, not for a linked login whose rows are being looked at.
    onNarrow: top && top.login === current.login ? narrowTo : undefined,
    onCopy: copy,
    candidates: linked.status === "ready" ? linked.data.candidates : [],
  }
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
              {top
                ? "The stored rows and counts behind what you pressed."
                : windowSet
                  ? "Counts cover all time. The imported window applies to the linked logins only."
                  : "Press a tile below, then any site, password, login or number to see what is behind it."}
            </Description>
          </div>
          <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={downloadCsv} disabled={counted.status !== "ready" && linked.status !== "ready"}>
            <Download className="mr-1.5 h-3.5 w-3.5" />Export CSV
          </Button>
        </div>
        <div role="tablist" aria-label="What the table holds and links to this login" onKeyDown={onTabsKey} className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-2">
          <Tile id={tabId("linked")} panelId={panelId} selected={!top && tab === "linked"} guess question="Same person?" tile={tiles.linked} load={linked.status} onSelect={() => select("linked")} />
          <Tile id={tabId("sites")} panelId={panelId} selected={!top && tab === "sites"} question="Where it appears" tile={tiles.sites} load={counted.status} onSelect={() => select("sites")} />
          <Tile
            id={tabId("passwords")}
            panelId={panelId}
            selected={!top && tab === "passwords"}
            question="Passwords it uses"
            tile={tiles.passwords}
            load={counted.status}
            waiting={reuse.status === "loading" ? "Checking who else uses them…" : reuse.status === "error" ? "Reuse was not checked" : undefined}
            onSelect={() => select("passwords")}
          />
        </div>
      </div>

      <div ref={scrollRef} role="tabpanel" id={panelId} aria-labelledby={top ? undefined : tabId(tab)} className="min-h-0 flex-1 overflow-auto px-6 py-5">
        {top ? <LinkedDetailView key={detailKey(top)} step={top} ctx={ctx} /> : (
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
                onSite={(login, site) => push({ kind: "site", login, site })}
                onCopy={copy}
              />
            )}
            {tab === "sites" && data && (
              <SitesTab
                data={data}
                site={effectiveSite}
                marks={marks}
                onRows={() => push({ kind: "rows", login: current.login })}
                onSite={site => push({ kind: "site", login: current.login, site })}
                onNarrow={narrowTo}
              />
            )}
            {tab === "passwords" && data && (
              <PasswordsTab
                data={data}
                reuse={reuse}
                linked={linked}
                marks={marks}
                onPassword={password => push({ kind: "password", login: current.login, password })}
                onSite={site => push({ kind: "site", login: current.login, site })}
                onOpen={open}
                onCopy={copy}
              />
            )}
          </div>
        )}
      </div>
    </div>
  )
}
