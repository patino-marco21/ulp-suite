"use client"

import { useEffect, useMemo, useState } from "react"
import { Copy, Layers, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Stat } from "@/components/linked-stat"
import { ConfidenceBadge } from "@/components/linked-confidence"
import { rowButton, stop } from "@/components/linked-click"
import { Loading, TABLE } from "@/components/linked-ui"
import { useFetched } from "@/components/linked-fetched"
import { SiteLink } from "@/components/site-link"
import { formatMoment, rowsBody, rowsKey, sourceLabel, type LoginRowJson, type LoginRowsJson, type RowsQuery } from "@/lib/linked-detail"
import { formatDay, type CountedPasswordSummaryJson, type LinkedCandidate } from "@/lib/linked-input"

const JSON_HEADERS = { "Content-Type": "application/json" }

/** The stored rows of a login: the site, the password with its copy button, the page, when it was imported and from where. Nothing in it opens another screen. */
function RowsTable({ rows, login, onCopy, hideSite }: { rows: LoginRowJson[]; login: string; onCopy: (text: string) => void; hideSite: boolean }) {
  // The login is named above the table; the column is only there when a row stores it another way (another case, another form of a phone number).
  const showLogin = rows.some(r => r.login !== login)
  return (
    <div className={TABLE.wrap}>
      <table className={TABLE.table}>
        <thead className={TABLE.head}>
          <tr>
            {!hideSite && <th className={TABLE.th}>Site</th>}
            {showLogin && <th className={TABLE.th}>Login as stored</th>}
            <th className={TABLE.th}>Password</th>
            <th className={TABLE.th}>Page</th>
            <th className={TABLE.th}>Imported</th>
            <th className={TABLE.th}>From</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${i}-${r.domain}-${r.password}`} className={`${TABLE.row} align-top`}>
              {!hideSite && (
                <td className={`${TABLE.td} font-mono`}>
                  <span className="inline-flex items-center gap-1">{r.domain || "(no site)"}{r.domain && <SiteLink host={r.domain} />}</span>
                </td>
              )}
              {showLogin && <td className={`${TABLE.td} min-w-[160px] max-w-[240px] font-mono`}><span className="break-all">{r.login}</span> <span className="text-xs text-muted-foreground">{r.login_type}</span></td>}
              <td className={`${TABLE.td} min-w-[170px]`}>
                {r.password === "" ? <span className="text-muted-foreground">—</span> : (
                  <span className="inline-flex items-center gap-1">
                    <span className="break-all font-mono">{r.password}</span>
                    <Button size="icon" variant="ghost" className="h-6 w-6 shrink-0" title="Copy password" onClick={() => onCopy(r.password)}><Copy className="h-3.5 w-3.5" /></Button>
                  </span>
                )}
              </td>
              <td className={`${TABLE.td} max-w-[200px] font-mono text-muted-foreground`}>
                {r.url ? (
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="truncate" title={r.url}>{r.url}</span>
                    <SiteLink address={r.url} />
                  </span>
                ) : "—"}
              </td>
              <td className={`${TABLE.td} whitespace-nowrap text-muted-foreground`}>{formatMoment(r.imported_at)}</td>
              <td className={`${TABLE.td} max-w-[140px] truncate text-muted-foreground`} title={sourceLabel(r)}>{sourceLabel(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** The rows of a query, loaded and shown, with what to do when the table has none, too many or too slow. */
export function RowsPanel({ query, onCopy, hideSite = false, empty }: { query: RowsQuery; onCopy: (text: string) => void; hideSite?: boolean; empty: string }) {
  const load = useFetched<LoginRowsJson>("/api/lookup/rows", rowsBody(query), rowsKey(query), "This login is too common to read its rows in time. Narrow it with a site.")
  if (load.status === "loading") return <Loading what="Reading the stored rows…" />
  if (load.status === "error") return <p className="py-2 text-sm text-destructive">{load.message}</p>
  const { rows, partial, has_more } = load.data
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>
  return (
    <div className="flex flex-col gap-1.5">
      <RowsTable rows={rows} login={query.login} onCopy={onCopy} hideSite={hideSite} />
      <p className="text-xs text-muted-foreground">
        {has_more
          ? `Showing the newest ${rows.length}${partial ? " of the first 2,000 rows read; the login has more" : ""}. Narrow it with a site or a password to see the rest.`
          : `${rows.length} stored row${rows.length === 1 ? "" : "s"}, newest first.`}
      </p>
    </div>
  )
}

/** The rows of one login on one site, opened under the chip that was pressed, with a way to close them. */
export function PeekRows({ login, site, onCopy, onClose }: { login: string; site: string; onCopy: (text: string) => void; onClose: () => void }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3" onClick={stop}>
      <div className="flex items-center justify-between gap-2">
        <h4 className="min-w-0 text-sm font-medium">Rows of <span className="break-all font-mono">{login}</span> on <span className="break-all font-mono">{site}</span> <SiteLink host={site} /></h4>
        <Button type="button" size="icon" variant="ghost" className="h-6 w-6 shrink-0" title="Close" aria-label="Close these rows" onClick={onClose}><X className="h-3.5 w-3.5" /></Button>
      </div>
      <RowsPanel query={{ login, site }} onCopy={onCopy} hideSite empty="The table holds no row of this login on this site." />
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

/** What opens under a site of the login: what the table holds on the site, the login's rows there, and the linked logins that are on it too. */
export function SiteInline({ login, site, candidates, onOpenLogin, onCopy }: {
  login: string
  site: string
  candidates: LinkedCandidate[]
  onOpenLogin: (login: string) => void
  onCopy: (text: string) => void
}) {
  const counts = useFetched<{ results: Record<string, { found: boolean; count: number; host_count: number; subdomain_count: number | null }> }>(
    "/api/lookup/counts", { domains: [site] }, site, "This site is too broad to count in time.",
  )
  const stats = counts.status === "ready" ? Object.values(counts.data.results ?? {})[0] : undefined
  const linkedLogins = useMemo(() => candidates.filter(c => c.login !== login).slice(0, LINKED_ON_SITE_MAX), [candidates, login])
  const there = useCandidateRows(site, linkedLogins.map(c => c.login))
  const here = linkedLogins.filter(c => (there[c.login] ?? 0) > 0)
  const waiting = linkedLogins.some(c => !(c.login in there))

  return (
    <div className="flex flex-col gap-4" onClick={stop}>
      <section className="flex flex-col gap-2">
        <h4 className="text-sm font-semibold">What the table holds on this site</h4>
        {counts.status === "loading" && <Loading what="Counting the site…" />}
        {counts.status === "error" && <p className="text-xs text-amber-600 dark:text-amber-400">{counts.message}</p>}
        {stats && (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2">
            <Stat label="Rows on the site and its subdomains" value={stats.count.toLocaleString()} />
            <Stat label="On the host itself" value={stats.host_count.toLocaleString()} />
            <Stat label="On subdomains" value={stats.subdomain_count === null ? "—" : stats.subdomain_count.toLocaleString()} />
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h4 className="text-sm font-semibold">Rows of <span className="font-mono">{login}</span> on this site</h4>
        <RowsPanel query={{ login, site }} onCopy={onCopy} hideSite empty="The table holds no row of this login on this site." />
      </section>

      {(waiting || here.length > 0) && (
        <section className="flex flex-col gap-2">
          <h4 className="text-sm font-semibold">Linked logins that are on this site too</h4>
          {here.length === 0 && <Loading what="Checking the linked logins…" />}
          <div className="divide-y overflow-hidden rounded-lg border bg-background">
            {here.map(c => (
              <div key={c.login} {...rowButton(() => onOpenLogin(c.login), `Open the overview of ${c.login}`)} className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[13px] hover:bg-muted/30 focus-visible:bg-muted/30 focus-visible:outline-none">
                <ConfidenceBadge confidence={c.confidence} />
                <span className="min-w-[12rem] flex-1 break-all font-mono">{c.login}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{there[c.login]} row{there[c.login] === 1 ? "" : "s"} here</span>
                <Button size="sm" variant="ghost" className="h-7 shrink-0 text-xs" title="Open the overview of this login" onClick={e => { stop(e); onOpenLogin(c.login) }}>
                  <Layers className="mr-1 h-3.5 w-3.5" />Open
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

/** What opens under a password of the login: what the table holds on it, and where this login uses it. Who else uses it is the list under the password. */
export function PasswordInline({ login, password, onCopy }: { login: string; password: string; onCopy: (text: string) => void }) {
  const summary = useFetched<CountedPasswordSummaryJson>("/api/lookup/counted", { password }, password, "Too common to count in time.")
  const atLeast = summary.status === "ready" && summary.data.capped ? "at least " : ""
  return (
    <div className="flex flex-col gap-4" onClick={stop}>
      <section className="flex flex-col gap-2">
        <h4 className="text-sm font-semibold">What the table holds on this password (all time)</h4>
        {summary.status === "loading" && <Loading what="Counting…" />}
        {summary.status === "error" && <p className="text-xs text-amber-600 dark:text-amber-400">{summary.message}</p>}
        {summary.status === "ready" && (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2">
            <Stat label="Rows" value={`${atLeast}${summary.data.rows.toLocaleString()}`} />
            <Stat label="Logins" value={`${atLeast}${summary.data.logins.toLocaleString()}`} />
            <Stat label="Sites" value={`${atLeast}${summary.data.sites.toLocaleString()}`} />
            <Stat label="First imported" value={formatDay(summary.data.first_at)} />
            <Stat label="Last imported" value={formatDay(summary.data.last_at)} />
          </div>
        )}
      </section>
      <section className="flex flex-col gap-2">
        <h4 className="text-sm font-semibold">Where <span className="font-mono">{login}</span> uses it</h4>
        <RowsPanel query={{ login, password }} onCopy={onCopy} empty="The table holds no row of this login with this password." />
      </section>
    </div>
  )
}
