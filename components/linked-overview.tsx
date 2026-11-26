"use client"

import { useEffect, useRef, useState, type RefObject } from "react"
import { AlertTriangle, ArrowLeft, Copy, Download, Layers, Loader2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { SegmentedToggle } from "@/components/segmented-toggle"
import { Stat } from "@/components/linked-stat"
import { AliasLine, ConfidenceBadge, ConfidenceLegend, LookupNotes, OverlapLine } from "@/components/linked-confidence"
import { useAddedSites, useSiteMarks, type Load } from "@/components/linked-overview-hooks"
import { MarkIcon } from "@/components/site-mark-cell"
import { LinkedDetailView, type DetailContext } from "@/components/linked-detail"
import { SiteChip, rowButton, stop } from "@/components/linked-click"
import { SiteLink } from "@/components/site-link"
import { useToast } from "@/hooks/use-toast"
import { groupLogins } from "@/lib/identity-groups"
import { detailKey, detailTitle, type DetailStep } from "@/lib/linked-detail"
import {
  buildAssociateBody, classifyLogin, formatDay, loginKey, splitHints,
  type AssociateResultJson, type CountedLoginJson, type LinkedCandidate, type PasswordRowJson, type WantChoice,
} from "@/lib/linked-input"
import { REUSE_LIMITS, linkedLevelOf, overviewCsv, overviewHeadline, reusablePasswords, summarizeReuse, type ReuseGroup } from "@/lib/linked-reuse"
import { SITE_MARK_LABELS, markTitle, type SiteMark } from "@/lib/site-marks-input"

const JSON_HEADERS = { "Content-Type": "application/json" }

const WANT_OPTIONS = [
  { value: "auto", label: "Auto" },
  { value: "email", label: "E-mail" },
  { value: "username", label: "Username" },
  { value: "phone", label: "Phone" },
] as const satisfies ReadonlyArray<{ value: WantChoice; label: string }>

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

function Loading({ what }: { what: string }) {
  return <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{what}</div>
}

/** One of the three numbers above the sections. A solid border is a count, a dashed one a guess; pressing it scrolls to its section. */
function Headline({ label, inferred, load, text, onClick }: {
  label: string
  inferred?: boolean
  load: Load<unknown>["status"]
  text: string | null
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-w-0 rounded-md border px-3 py-2 text-left transition-colors hover:bg-muted/40 ${inferred ? "border-dashed" : ""}`}
    >
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
        {label}{inferred && <span className="normal-case tracking-normal"> · a guess</span>}
      </div>
      <div className="mt-0.5 text-sm font-medium">
        {load === "loading" && <span className="flex items-center gap-1.5 font-normal text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Checking…</span>}
        {load === "error" && <span className="font-normal text-destructive">Could not load</span>}
        {load === "ready" && text}
      </div>
    </button>
  )
}

/** The mark of a site (done, skip, to look at) as the Site Counts page keeps it; marks are changed there, not here. */
function MarkTag({ host, marks }: { host: string; marks: Record<string, SiteMark> }) {
  const mark = marks[host]
  if (!mark?.status) return <span className="text-muted-foreground/50">—</span>
  return (
    <span className="inline-flex items-center gap-1" title={markTitle(mark)}>
      <MarkIcon status={mark.status} className="h-3 w-3" />{SITE_MARK_LABELS[mark.status]}
    </span>
  )
}

const ADDED_SITES_SHOWN = 6

function CandidateRow({ c, added, marks, onOpen, onSite, onCopy }: {
  c: LinkedCandidate
  /** The sites this login has that the searched login does not, once they are known. */
  added?: string[]
  marks: Record<string, SiteMark>
  onOpen: (login: string) => void
  /** A site of this linked login was pressed: its rows there. */
  onSite: (login: string, site: string) => void
  onCopy: (text: string) => void
}) {
  return (
    <div {...rowButton(() => onOpen(c.login), `Open the overview of ${c.login}`)} className="flex cursor-pointer items-start gap-3 border-t px-3 py-2 first:border-t-0 hover:bg-muted/30">
      <ConfidenceBadge confidence={c.confidence} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="break-all font-mono text-xs">{c.login}</div>
        <OverlapLine overlap={c.overlap} reason={c.reason} />
        <div className="mt-0.5 text-[11px] text-muted-foreground">{c.evidence}</div>
        <AliasLine aliases={c.aliases} onOpen={onOpen} />
        {added && added.length > 0 && (
          <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
            <span className="text-muted-foreground">Also on {added.length} more site{added.length === 1 ? "" : "s"}:</span>
            {added.slice(0, ADDED_SITES_SHOWN).map(site => (
              <SiteChip key={site} site={site} mark={marks[site]} onOpen={s => onSite(c.login, s)} />
            ))}
            {added.length > ADDED_SITES_SHOWN && <span className="text-muted-foreground">+{added.length - ADDED_SITES_SHOWN} more</span>}
          </div>
        )}
      </div>
      <Button size="sm" variant="ghost" className="h-6 shrink-0 text-[11px]" title="Open the overview of this login" onClick={e => { stop(e); onOpen(c.login) }}>
        <Layers className="mr-1 h-3 w-3" />Open
      </Button>
      <Button size="icon" variant="ghost" className="h-5 w-5 shrink-0" title="Copy login" onClick={e => { stop(e); onCopy(c.login) }}>
        <Copy className="h-3 w-3" />
      </Button>
    </div>
  )
}

/**
 * Everything the table holds and links to one login, in two groups so that a guess never looks like a fact: what is counted from the table, and what is
 * inferred (with its evidence). A strip of three numbers sits above the sections so the answer can be read before scrolling. Every section is its own
 * request, so the quick counts appear first and a slow association never holds the rest. Opening a login named inside (a candidate, a sharer of a
 * password) keeps a trail, so Back returns to where it came from.
 */
export function LinkedOverview({ login, lookup, inDialog = false, initialDetail }: LinkedOverviewProps) {
  const { toast } = useToast()
  // `site` of a step: undefined follows the options of the run that opened the overview, '' means no site, a name links the login by that site.
  const [trail, setTrail] = useState<Array<{ login: string; want: WantChoice; site?: string }>>([{ login, want: lookup?.want ?? "auto" }])
  const [counted, setCounted] = useState<Load<CountedLoginJson>>({ status: "loading" })
  const [linked, setLinked] = useState<Load<AssociateResultJson>>({ status: "loading" })
  const [reuse, setReuse] = useState<Load<ReuseGroup[]>>({ status: "loading" })
  const [showWeak, setShowWeak] = useState(false)
  // Views opened on top of the overview by pressing a site, a password, a count or a row; the last one is shown, Back removes it.
  const [detail, setDetail] = useState<DetailStep[]>(initialDetail ? [initialDetail] : [])
  const countedRef = useRef<HTMLDivElement>(null)
  const sitesRef = useRef<HTMLElement>(null)
  const passwordsRef = useRef<HTMLElement>(null)
  const linkedRef = useRef<HTMLDivElement>(null)
  const reuseRef = useRef<HTMLDivElement>(null)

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
    setShowWeak(false)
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
    setTrail(t => [...t, { login: next, want: "auto" }])
  }

  /** Show a view of stored data on top of what is shown. */
  function push(step: DetailStep) {
    setDetail(d => [...d, step])
  }

  function setWant(next: WantChoice) {
    setTrail(t => t.map((step, i) => (i === t.length - 1 ? { ...step, want: next } : step)))
  }

  /** Link the login by the password it has on one site (the way to a high link); '' drops the site again. */
  function narrowTo(site: string) {
    setDetail([])
    setTrail(t => t.map((step, i) => (i === t.length - 1 ? { ...step, site } : step)))
  }

  function jump(ref: RefObject<HTMLElement | null>) {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "start" })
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
  const headline = overviewHeadline(data, linked.status === "ready" ? linked.data : null, reuse.status === "ready" ? reuse.data : null, addedTotal)
  const marks = useSiteMarks(Array.from(new Set([...(data?.top_sites.map(s => s.domain) ?? []), ...Object.values(added).flat()].filter(Boolean))))
  const windowSet = Boolean(opts && (opts.after || opts.before))
  const top = detail[detail.length - 1]
  const canBack = detail.length > 0 || !atFirst
  const backTo = detail.length > 1 ? detailTitle(detail[detail.length - 2]) : detail.length === 1 ? `the overview of ${current.login}` : !atFirst ? trail[trail.length - 2].login : ""
  function back() {
    if (detail.length > 0) setDetail(d => d.slice(0, -1))
    else setTrail(t => t.slice(0, -1))
  }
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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* ── Header: stays in view while the sections scroll ── */}
      <div className={`flex flex-col gap-3 border-b px-6 pb-3 ${inDialog ? "pt-6 pr-12" : "pt-4"}`}>
        {canBack && (
          <div>
            <Button type="button" size="sm" variant="ghost" className="-ml-2 h-7 max-w-full text-xs" onClick={back}>
              <ArrowLeft className="mr-1 h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Back to <span className={detail.length === 0 ? "font-mono" : ""}>{backTo}</span></span>
            </Button>
          </div>
        )}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Title className="break-all font-mono text-base font-semibold leading-snug">{current.login}</Title>
              <Button type="button" size="icon" variant="ghost" className="h-6 w-6 shrink-0" title="Copy login" onClick={() => copy(current.login)}>
                <Copy className="h-3 w-3" />
              </Button>
            </div>
            <Description className="mt-0.5 text-xs text-muted-foreground">
              {top
                ? `The stored data behind what you pressed: ${detailTitle(top)}`
                : windowSet
                  ? "Counts cover all time. The imported window applies to the linked logins only."
                  : "Everything the table holds and links to this login. Counts cover all time. Every site, password, count and row opens the data behind it."}
            </Description>
          </div>
          <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={downloadCsv} disabled={counted.status !== "ready" && linked.status !== "ready"}>
            <Download className="mr-1.5 h-3.5 w-3.5" />Export CSV
          </Button>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Headline label="In the table" load={counted.status} text={headline.exposure} onClick={() => jump(countedRef)} />
          <Headline label="Linked logins" inferred load={linked.status} text={headline.linked} onClick={() => jump(linkedRef)} />
          <Headline label="Password reuse" inferred load={reuse.status} text={headline.reuse} onClick={() => jump(reuseRef)} />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-6 py-5">
        {top ? <LinkedDetailView key={detailKey(top)} step={top} ctx={ctx} /> : (
        <div className="flex flex-col gap-5">
          {/* ── Counted from the table ── */}
          <div ref={countedRef} className="scroll-mt-2">
            <h2 className="border-b pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Counted from the table (all time)</h2>
            <p className="mt-1 text-[11px] text-muted-foreground">Exact numbers from the stored rows. No guessing.</p>
          </div>

          {counted.status === "loading" && <Loading what="Counting…" />}
          {counted.status === "error" && <p className="py-2 text-sm text-destructive">{counted.message}</p>}

          {data && (
            <>
              {data.capped && (
                <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                  <p className="text-sm">
                    Too common to attribute to one person: 500 or more site and password combinations. Every number below is a lower bound, at least that many.
                  </p>
                </div>
              )}

              <section ref={sitesRef} className="flex scroll-mt-2 flex-col gap-2">
                <h3 className="text-sm font-semibold">Where it appears</h3>
                <p className="text-[11px] text-muted-foreground">Press a site for its rows, its counts and its mark.</p>
                <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                  <Stat label="Rows" value={`${atLeast}${data.rows.toLocaleString()}`} title="Every stored row of this login, newest first" onClick={data.rows > 0 ? () => push({ kind: "rows", login: current.login }) : undefined} />
                  <Stat label="Sites" value={`${atLeast}${data.sites.toLocaleString()}`} title="Jump to the sites" onClick={data.sites > 0 ? () => jump(sitesRef) : undefined} />
                  <Stat label="Passwords" value={`${atLeast}${data.passwords.toLocaleString()}`} title="Jump to the passwords" onClick={data.passwords > 0 ? () => jump(passwordsRef) : undefined} />
                  <Stat label="First imported" value={formatDay(data.first_at)} title="The rows of this login, newest first" onClick={data.rows > 0 ? () => push({ kind: "rows", login: current.login }) : undefined} />
                  <Stat label="Last imported" value={formatDay(data.last_at)} title="The rows of this login, newest first" onClick={data.rows > 0 ? () => push({ kind: "rows", login: current.login }) : undefined} />
                </div>
                {data.rows === 0 ? (
                  <p className="text-sm text-muted-foreground">The table holds nothing for this login.</p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/40">
                        <tr className="text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                          <th className="px-3 py-1.5 font-medium">Site</th>
                          <th className="px-3 py-1.5 text-right font-medium">Rows</th>
                          <th className="px-3 py-1.5 font-medium">Seen as</th>
                          <th className="px-3 py-1.5 text-right font-medium">Passwords</th>
                          <th className="px-3 py-1.5 font-medium">Last imported</th>
                          <th className="px-3 py-1.5 font-medium">Mark</th>
                          <th className="w-28 px-3 py-1.5" />
                        </tr>
                      </thead>
                      <tbody>
                        {data.top_sites.map(s => (
                          <tr key={s.domain} {...(s.domain ? rowButton(() => push({ kind: "site", login: current.login, site: s.domain }), `Show the rows on ${s.domain}`) : {})} className={`border-t ${s.domain ? "cursor-pointer hover:bg-muted/30" : ""}`}>
                            <td className="px-3 py-1.5 font-mono"><span className="inline-flex items-center gap-1">{s.domain || "(no site)"}{s.domain && <SiteLink host={s.domain} />}</span></td>
                            <td className="px-3 py-1.5 text-right tabular-nums">{s.rows.toLocaleString()}</td>
                            <td className="px-3 py-1.5 text-muted-foreground">{s.login_types.join(", ") || "—"}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums">{s.passwords}</td>
                            <td className="px-3 py-1.5 text-muted-foreground">{formatDay(s.last_at)}</td>
                            <td className="px-3 py-1.5 text-muted-foreground"><MarkTag host={s.domain} marks={marks} /></td>
                            <td className="px-3 py-1.5 text-right">
                              {s.domain && (effectiveSite === s.domain
                                ? <span className="text-[10px] text-muted-foreground">linked by this</span>
                                : (
                                  <Button size="sm" variant="ghost" className="h-6 text-[11px]" title="Look for linked logins through the password this login has on this site: the sharpest way to a high link" onClick={e => { stop(e); narrowTo(s.domain) }}>
                                    Link by this site
                                  </Button>
                                ))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {data.sites > data.top_sites.length && (
                      <div className="border-t bg-muted/20 px-3 py-1.5 text-[10px] text-muted-foreground">Showing the {data.top_sites.length} sites with the most rows</div>
                    )}
                  </div>
                )}
              </section>

              {data.password_list.length > 0 && (
                <section ref={passwordsRef} className="flex scroll-mt-2 flex-col gap-2">
                  <h3 className="text-sm font-semibold">Passwords it uses</h3>
                  <p className="text-[11px] text-muted-foreground">Press a password for who else uses it and where.</p>
                  <div className="overflow-x-auto rounded-lg border">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/40">
                        <tr className="text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                          <th className="px-3 py-1.5 font-medium">Password</th>
                          <th className="px-3 py-1.5 text-right font-medium">Sites</th>
                          <th className="px-3 py-1.5 text-right font-medium">Rows</th>
                          <th className="px-3 py-1.5 font-medium">Seen on</th>
                          <th className="w-8 px-3 py-1.5" />
                        </tr>
                      </thead>
                      <tbody>
                        {data.password_list.map(p => (
                          <tr key={p.password} {...rowButton(() => push({ kind: "password", login: current.login, password: p.password }), "Show who else uses this password")} className="cursor-pointer border-t hover:bg-muted/30">
                            <td className="break-all px-3 py-1.5 font-mono">{p.password}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums">{p.sites}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums">{p.rows}</td>
                            <td className="px-3 py-1.5">
                              <div className="flex flex-wrap items-center gap-1">
                                {p.domains.map(d => <SiteChip key={d} site={d} mark={marks[d]} onOpen={site => push({ kind: "site", login: current.login, site })} />)}
                                {p.sites > p.domains.length && <span className="text-[10px] text-muted-foreground">+{p.sites - p.domains.length} more</span>}
                              </div>
                            </td>
                            <td className="px-3 py-1.5">
                              <Button size="icon" variant="ghost" className="h-5 w-5" title="Copy password" onClick={e => { stop(e); copy(p.password) }}>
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
          <div className="mt-2">
            <h2 className="border-b border-dashed pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Inferred, check the evidence</h2>
            <p className="mt-1 text-[11px] text-muted-foreground">Guesses from shared passwords and handles. Each says why it was suggested; none is proof.</p>
          </div>

          <section ref={linkedRef} className="flex scroll-mt-2 flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold">Linked identities</h3>
                {effectiveSite && (
                  <Badge variant="outline" className="gap-1 text-[10px] font-normal" title="The search starts from the password this login has on that site">
                    linked by the password on {effectiveSite}
                    <button type="button" aria-label="Drop the site" className="text-muted-foreground hover:text-foreground" onClick={() => narrowTo("")}>×</button>
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted-foreground">Look for</span>
                <div className="w-64">
                  <SegmentedToggle label="Kind of login to find" value={current.want} options={WANT_OPTIONS} onChange={setWant} />
                </div>
              </div>
            </div>
            {linked.status === "loading" && <Loading what="Looking for linked logins… this can take several seconds." />}
            {linked.status === "error" && <p className="py-2 text-sm text-destructive">{linked.message}</p>}
            {linked.status === "ready" && (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {linked.data.too_common && <Badge variant="outline" className="text-[10px]" title="So many sites and passwords that the matches cannot be tied to one person">too common to attribute</Badge>}
                  {linked.data.anchored && <Badge variant="outline" className="text-[10px]" title="Started from the site or password given, so the matches are tighter">narrowed by the site or password given</Badge>}
                  <LookupNotes heldLow={linked.data.held_low} commonPasswords={linked.data.common_passwords} rareHandle={linked.data.rare_handle} />
                  {linked.data.errors.length > 0 && <Badge variant="outline" className="border-amber-500/40 text-[10px] text-amber-500">did not finish: {linked.data.errors.join("; ")}</Badge>}
                </div>
                {linked.data.candidates.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No linked login found. Try another kind of login above, or a site the login is known from. Heuristics, not proof.</p>
                ) : (
                  <>
                    {(() => {
                      const hints = splitHints(linked.data.candidates)
                      const visible = hints.collapsed && !showWeak ? hints.strong : linked.data.candidates
                      return (
                        <>
                          {!hints.collapsed && hints.strong.length === 0 && (
                            <p className="text-[11px] text-muted-foreground">Only weak hints: nothing ties these to the login but a shared handle or a password many logins use.</p>
                          )}
                          <div className="rounded-lg border">
                            {visible.map((c, i) => (
                              <CandidateRow key={`${i}-${c.login}`} c={c} added={added[loginKey(c.login)]} marks={marks} onOpen={open} onSite={(login, site) => push({ kind: "site", login, site })} onCopy={copy} />
                            ))}
                          </div>
                          {hints.collapsed && (
                            <button type="button" className="self-start text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => setShowWeak(v => !v)}>
                              {showWeak ? "Hide the weaker hints" : `Show ${hints.weak.length} weaker hint${hints.weak.length === 1 ? "" : "s"}`}
                            </button>
                          )}
                        </>
                      )
                    })()}
                    {Object.values(added).some(list => list.length > 0) && (
                      <p className="text-[10px] text-muted-foreground">Added sites compare the top 20 sites of each login, so a login with more sites may be shown one it has.</p>
                    )}
                    <ConfidenceLegend />
                  </>
                )}
                {linked.data.candidates_total > linked.data.candidates.length && (
                  <p className="text-[10px] text-muted-foreground">Showing the {linked.data.candidates.length} strongest of {linked.data.candidates_total} candidates</p>
                )}
              </div>
            )}
          </section>

          <section ref={reuseRef} className="flex scroll-mt-2 flex-col gap-2">
            <h3 className="text-sm font-semibold">Password reuse</h3>
            <p className="text-[11px] text-muted-foreground">Other logins that use the same password. A password only a few logins share points to one person; a common one means nothing.</p>
            {reuse.status === "loading" && <Loading what="Checking who else uses its passwords…" />}
            {reuse.status === "error" && <p className="py-2 text-sm text-destructive">{reuse.message}</p>}
            {reuse.status === "ready" && reuse.data.length === 0 && (
              <p className="text-sm text-muted-foreground">No password of {REUSE_LIMITS.minPasswordLength} characters or more to check.</p>
            )}
            {reuse.status === "ready" && reuse.data.map(g => (
              <div key={g.password} className="rounded-lg border">
                <div className="border-b bg-muted/30 px-3 py-1.5 text-[11px]">
                  Logins that also use{" "}
                  <button type="button" className="font-mono underline-offset-2 hover:underline" title="Who uses this password, and where" onClick={() => push({ kind: "password", login: current.login, password: g.password })}>{g.password}</button>
                </div>
                {g.tooMany ? (
                  <p className="px-3 py-2 text-[11px] text-muted-foreground">Shared by more than {REUSE_LIMITS.sharersShown} logins: too many to be evidence that they are one account.</p>
                ) : g.sharers.length === 0 ? (
                  <p className="px-3 py-2 text-[11px] text-muted-foreground">No other login uses it.</p>
                ) : (
                  groupLogins(g.sharers).map(({ lead: s, others }) => (
                    <div key={s.login} {...rowButton(() => open(s.login), `Open the overview of ${s.login}`)} className="flex cursor-pointer items-center gap-3 border-t px-3 py-1.5 text-xs first:border-t-0 hover:bg-muted/30">
                      <div className="min-w-0 flex-1">
                        <span className="break-all font-mono">{s.login}</span>
                        <AliasLine aliases={others.map(o => o.login)} onOpen={open} />
                      </div>
                      {linked.status === "ready" && (() => {
                        const level = linkedLevelOf(linked.data.candidates, s.login)
                        return level ? <ConfidenceBadge confidence={level} /> : null
                      })()}
                      <span className="shrink-0 text-muted-foreground">{s.loginType || "—"} · {s.sites} site{s.sites === 1 ? "" : "s"}</span>
                      <Button size="sm" variant="ghost" className="h-6 shrink-0 text-[11px]" title="Open the overview of this login" onClick={e => { stop(e); open(s.login) }}>
                        <Layers className="mr-1 h-3 w-3" />Open
                      </Button>
                    </div>
                  ))
                )}
              </div>
            ))}
          </section>
        </div>
        )}
      </div>
    </div>
  )
}
