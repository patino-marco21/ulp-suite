"use client"

import { useEffect, useMemo, useState } from "react"
import { AlertTriangle, Copy, Layers, Link2, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Stat } from "@/components/linked-stat"
import { ConfidenceBadge } from "@/components/linked-confidence"
import { SiteChip, rowButton, stop } from "@/components/linked-click"
import { SiteLink } from "@/components/site-link"
import { useSiteMarks, type Load } from "@/components/linked-overview-hooks"
import { MarkIcon } from "@/components/site-mark-cell"
import { detailBody, formatMoment, sourceLabel, type DetailStep, type LoginRowJson, type LoginRowsJson } from "@/lib/linked-detail"
import { formatDay, type CountedPasswordSummaryJson, type LinkedCandidate, type PasswordRowJson } from "@/lib/linked-input"
import { SITE_MARK_LABELS, markTitle } from "@/lib/site-marks-input"

const JSON_HEADERS = { "Content-Type": "application/json" }

/** What a view needs from the overview that shows it. */
export interface DetailContext {
  /** Show another view on top of this one (Back returns here). */
  onStep: (step: DetailStep) => void
  /** Open the overview of another login. */
  onOpenLogin: (login: string) => void
  /** Link the login by the password it has on this site (the overview's own login only). */
  onNarrow?: (site: string) => void
  onCopy: (text: string) => void
  /** The logins linked to the one being looked at, strongest first. */
  candidates: LinkedCandidate[]
}

function Loading({ what }: { what: string }) {
  return <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{what}</div>
}

/** POST a body and read the answer as one Load; a 408 says what it means. */
function useFetched<T>(url: string, body: unknown, key: string, timedOut: string): Load<T> {
  const [state, setState] = useState<Load<T>>({ status: "loading" })
  useEffect(() => {
    const controller = new AbortController()
    setState({ status: "loading" })
    fetch(url, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body), signal: controller.signal })
      .then(async res => {
        const json = await res.json()
        if (!res.ok || json.success === false) throw new Error(res.status === 408 ? timedOut : json.error || `Lookup failed (${res.status})`)
        setState({ status: "ready", data: json as T })
      })
      .catch(err => {
        if (controller.signal.aborted) return
        setState({ status: "error", message: err instanceof Error ? err.message : "Lookup failed" })
      })
    return () => controller.abort()
    // The key says when the body changes; the body is rebuilt on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, key])
  return state
}

const rowsKey = (step: DetailStep) => JSON.stringify(detailBody(step))

/** The stored rows of a login, with the site and the password of each pressable. */
function RowsTable({ rows, login, ctx, hideSite = false }: { rows: LoginRowJson[]; login: string; ctx: DetailContext; hideSite?: boolean }) {
  // The login is named above the table; the column is only there when a row stores it another way (another case, another form of a phone number).
  const showLogin = rows.some(r => r.login !== login)
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-xs">
        <thead className="bg-muted/40">
          <tr className="text-left text-[10px] uppercase tracking-wider text-muted-foreground">
            {!hideSite && <th className="px-3 py-1.5 font-medium">Site</th>}
            {showLogin && <th className="px-3 py-1.5 font-medium">Login as stored</th>}
            <th className="px-3 py-1.5 font-medium">Password</th>
            <th className="px-3 py-1.5 font-medium">Page</th>
            <th className="px-3 py-1.5 font-medium">Imported</th>
            <th className="px-3 py-1.5 font-medium">From</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${i}-${r.domain}-${r.password}`} className="border-t align-top">
              {!hideSite && (
                <td className="px-3 py-1.5"><SiteChip site={r.domain} onOpen={site => ctx.onStep({ kind: "site", login, site })} /></td>
              )}
              {showLogin && <td className="min-w-[160px] max-w-[240px] px-3 py-1.5 font-mono"><span className="break-all">{r.login}</span> <span className="text-[10px] text-muted-foreground">{r.login_type}</span></td>}
              <td className="min-w-[170px] px-3 py-1.5">
                {r.password === "" ? <span className="text-muted-foreground">—</span> : (
                  <span className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      className="break-all text-left font-mono underline-offset-2 hover:underline"
                      title="Who else uses this password"
                      onClick={() => ctx.onStep({ kind: "password", login, password: r.password })}
                    >
                      {r.password}
                    </button>
                    <Button size="icon" variant="ghost" className="h-5 w-5 shrink-0" title="Copy password" onClick={() => ctx.onCopy(r.password)}><Copy className="h-3 w-3" /></Button>
                  </span>
                )}
              </td>
              <td className="max-w-[200px] truncate px-3 py-1.5 font-mono text-muted-foreground" title={r.url}>{r.url || "—"}</td>
              <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">{formatMoment(r.imported_at)}</td>
              <td className="max-w-[140px] truncate px-3 py-1.5 text-muted-foreground" title={sourceLabel(r)}>{sourceLabel(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** The rows of a step, loaded and shown, with what to do when the table has none, too many or too slow. */
function RowsPanel({ step, ctx, hideSite = false, empty }: { step: DetailStep; ctx: DetailContext; hideSite?: boolean; empty: string }) {
  const load = useFetched<LoginRowsJson>("/api/lookup/rows", detailBody(step), rowsKey(step), "This login is too common to read its rows in time. Narrow it with a site.")
  if (load.status === "loading") return <Loading what="Reading the stored rows…" />
  if (load.status === "error") return <p className="py-2 text-sm text-destructive">{load.message}</p>
  const { rows, partial, has_more } = load.data
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>
  return (
    <div className="flex flex-col gap-1.5">
      <RowsTable rows={rows} login={step.login} ctx={ctx} hideSite={hideSite} />
      <p className="text-[10px] text-muted-foreground">
        {has_more
          ? `Showing the newest ${rows.length}${partial ? " of the first 2,000 rows read; the login has more" : ""}. Narrow it with a site or a password to see the rest.`
          : `${rows.length} stored row${rows.length === 1 ? "" : "s"}, newest first. Press a site or a password for what is behind it.`}
      </p>
    </div>
  )
}

/** The rows a linked login has on a site, one request each, for the few strongest candidates. */
function useCandidateRows(site: string, logins: string[]): Record<string, number | null> {
  const [counts, setCounts] = useState<Record<string, number | null>>({})
  const key = `${site}\n${logins.join("\n")}`
  useEffect(() => {
    setCounts({})
    const controller = new AbortController()
    for (const login of logins) {
      fetch("/api/lookup/rows", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ login, site, limit: 50 }), signal: controller.signal })
        .then(async res => {
          const json = await res.json()
          setCounts(prev => ({ ...prev, [login]: res.ok && json.success ? (json.rows as unknown[]).length : null }))
        })
        .catch(() => { if (!controller.signal.aborted) setCounts(prev => ({ ...prev, [login]: null })) })
    }
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return counts
}

const LINKED_ON_SITE_MAX = 6

/** One site as a login is on it: what the table holds on the site, its mark, the login's rows there, and the linked logins that are there too. */
function SiteView({ step, ctx }: { step: Extract<DetailStep, { kind: "site" }>; ctx: DetailContext }) {
  const marks = useSiteMarks([step.site])
  const mark = marks[step.site]
  const counts = useFetched<{ results: Record<string, { found: boolean; count: number; host_count: number; subdomain_count: number | null }> }>(
    "/api/lookup/counts", { domains: [step.site] }, step.site, "This site is too broad to count in time.",
  )
  const site = counts.status === "ready" ? Object.values(counts.data.results ?? {})[0] : undefined
  const linkedLogins = useMemo(() => ctx.candidates.filter(c => c.login !== step.login).slice(0, LINKED_ON_SITE_MAX), [ctx.candidates, step.login])
  const there = useCandidateRows(step.site, linkedLogins.map(c => c.login))
  const here = linkedLogins.filter(c => (there[c.login] ?? 0) > 0)
  const waiting = linkedLogins.some(c => !(c.login in there))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="break-all font-mono text-sm font-semibold">{step.site}</span>
        <SiteLink host={step.site} />
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" title={markTitle(mark ?? null)}>
          {mark?.status ? <><MarkIcon status={mark.status} className="h-3 w-3" />{SITE_MARK_LABELS[mark.status]}</> : "no mark"}
        </span>
        {ctx.onNarrow && (
          <Button size="sm" variant="outline" className="ml-auto h-7 text-xs" title="Look for linked logins through the password this login has on this site: the sharpest way to a high link" onClick={() => ctx.onNarrow?.(step.site)}>
            <Link2 className="mr-1 h-3 w-3" />Link by this site
          </Button>
        )}
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">What the table holds on this site</h3>
        {counts.status === "loading" && <Loading what="Counting the site…" />}
        {counts.status === "error" && <p className="text-xs text-amber-500">{counts.message}</p>}
        {site && (
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            <Stat label="Rows on the site and its subdomains" value={site.count.toLocaleString()} />
            <Stat label="On the host itself" value={site.host_count.toLocaleString()} />
            <Stat label="On subdomains" value={site.subdomain_count === null ? "—" : site.subdomain_count.toLocaleString()} />
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Rows of <span className="font-mono">{step.login}</span> on this site</h3>
        <RowsPanel step={{ kind: "rows", login: step.login, site: step.site }} ctx={ctx} hideSite empty="The table holds no row of this login on this site." />
      </section>

      {(waiting || here.length > 0) && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Linked logins that are on this site too</h3>
          {here.length === 0 && <Loading what="Checking the linked logins…" />}
          <div className="rounded-lg border">
            {here.map(c => (
              <div key={c.login} {...rowButton(() => ctx.onStep({ kind: "rows", login: c.login, site: step.site }), `Show the rows of ${c.login} on ${step.site}`)} className="flex cursor-pointer items-center gap-3 border-t px-3 py-1.5 text-xs first:border-t-0 hover:bg-muted/30">
                <ConfidenceBadge confidence={c.confidence} />
                <span className="min-w-0 flex-1 break-all font-mono">{c.login}</span>
                <span className="shrink-0 text-muted-foreground">{there[c.login]} row{there[c.login] === 1 ? "" : "s"} here</span>
                <Button size="sm" variant="ghost" className="h-6 shrink-0 text-[11px]" title="Open the overview of this login" onClick={e => { stop(e); ctx.onOpenLogin(c.login) }}>
                  <Layers className="mr-1 h-3 w-3" />Open
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

const PASSWORD_LOGINS_SHOWN = 50

/** One password of a login: where this login uses it, and every other login that does, with the sites of each. */
function PasswordView({ step, ctx }: { step: Extract<DetailStep, { kind: "password" }>; ctx: DetailContext }) {
  const summary = useFetched<CountedPasswordSummaryJson>("/api/lookup/counted", { password: step.password }, step.password, "Too common to count in time.")
  const sharers = useFetched<{ results: PasswordRowJson[]; has_more: boolean; partial: boolean }>(
    "/api/lookup/password", { password: step.password, type: "any", limit: PASSWORD_LOGINS_SHOWN }, step.password, "This password is too common to scan in time.",
  )
  const atLeast = summary.status === "ready" && summary.data.capped ? "at least " : ""
  const others = sharers.status === "ready" ? sharers.data.results.filter(r => r.login.toLowerCase() !== step.login.toLowerCase()) : []

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="break-all font-mono text-sm font-semibold">{step.password}</span>
        <Button type="button" size="icon" variant="ghost" className="h-6 w-6 shrink-0" title="Copy password" onClick={() => ctx.onCopy(step.password)}><Copy className="h-3 w-3" /></Button>
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Counted from the table (all time)</h3>
        {summary.status === "loading" && <Loading what="Counting…" />}
        {summary.status === "error" && <p className="text-xs text-amber-500">{summary.message}</p>}
        {summary.status === "ready" && (
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <Stat label="Rows" value={`${atLeast}${summary.data.rows.toLocaleString()}`} />
            <Stat label="Logins" value={`${atLeast}${summary.data.logins.toLocaleString()}`} />
            <Stat label="Sites" value={`${atLeast}${summary.data.sites.toLocaleString()}`} />
            <Stat label="First imported" value={formatDay(summary.data.first_at)} />
            <Stat label="Last imported" value={formatDay(summary.data.last_at)} />
          </div>
        )}
        {summary.status === "ready" && summary.data.top_sites.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            <span className="text-muted-foreground">Top sites:</span>
            {summary.data.top_sites.map(s => <SiteChip key={s.domain} site={s.domain} onOpen={site => ctx.onStep({ kind: "site", login: step.login, site })} />)}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Where <span className="font-mono">{step.login}</span> uses it</h3>
        <RowsPanel step={{ kind: "rows", login: step.login, password: step.password }} ctx={ctx} empty="The table holds no row of this login with this password." />
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Other logins that use it</h3>
        {sharers.status === "loading" && <Loading what="Looking for the logins that use it…" />}
        {sharers.status === "error" && <p className="text-sm text-destructive">{sharers.message}</p>}
        {sharers.status === "ready" && others.length === 0 && <p className="text-sm text-muted-foreground">No other login uses it.</p>}
        {sharers.status === "ready" && others.length > 0 && (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-xs">
              <thead className="bg-muted/40">
                <tr className="text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                  <th className="px-3 py-1.5 font-medium">Login</th>
                  <th className="px-3 py-1.5 font-medium">Type</th>
                  <th className="px-3 py-1.5 text-right font-medium">Rows</th>
                  <th className="px-3 py-1.5 font-medium">Sites</th>
                  <th className="w-20 px-3 py-1.5" />
                </tr>
              </thead>
              <tbody>
                {others.map((r, i) => (
                  <tr key={`${i}-${r.login}`} {...rowButton(() => ctx.onOpenLogin(r.login), `Open the overview of ${r.login}`)} className="cursor-pointer border-t align-top hover:bg-muted/30">
                    <td className="max-w-[220px] px-3 py-1.5 font-mono"><span className="break-all">{r.login}</span></td>
                    <td className="px-3 py-1.5 text-muted-foreground">{r.login_type || "—"}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{r.rows}</td>
                    <td className="px-3 py-1.5">
                      <div className="flex flex-wrap gap-1">
                        {r.domains.map(d => <SiteChip key={d} site={d} onOpen={site => ctx.onStep({ kind: "rows", login: r.login, site })} />)}
                        {r.sites > r.domains.length && <span className="text-[10px] text-muted-foreground">+{r.sites - r.domains.length} more</span>}
                      </div>
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Button size="sm" variant="ghost" className="h-6 text-[11px]" title="Open the overview of this login" onClick={e => { stop(e); ctx.onOpenLogin(r.login) }}><Layers className="mr-1 h-3 w-3" />Open</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {sharers.status === "ready" && (sharers.data.has_more || sharers.data.partial) && (
          <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-500" />
            {sharers.data.partial ? "The scan stopped at 100,000 rows, so this is the start of a longer list." : `Showing the first ${PASSWORD_LOGINS_SHOWN} logins; more use it.`} A password many logins share says nothing about who owns it.
          </p>
        )}
      </section>
    </div>
  )
}

/** The view a step opens. */
export function LinkedDetailView({ step, ctx }: { step: DetailStep; ctx: DetailContext }) {
  if (step.kind === "site") return <SiteView step={step} ctx={ctx} />
  if (step.kind === "password") return <PasswordView step={step} ctx={ctx} />
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">Everything the table stores for <span className="font-mono">{step.login}</span>{step.site ? <> on <span className="font-mono">{step.site}</span></> : ""}{step.password ? " with this password" : ""}, read from the rows themselves.</p>
      <RowsPanel step={step} ctx={ctx} hideSite={Boolean(step.site)} empty="The table holds no such row." />
    </div>
  )
}
