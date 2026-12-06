"use client"

import { Fragment, useEffect, useState } from "react"
import { AlertTriangle, ChevronDown, ChevronRight, Copy, Layers, Link2, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { SegmentedToggle } from "@/components/segmented-toggle"
import { Stat } from "@/components/linked-stat"
import { AliasLine, CONFIDENCE_GROUP, ConfidenceBadge, HowSure, LookupNotes } from "@/components/linked-confidence"
import { CandidateCard } from "@/components/linked-candidate"
import { SiteChip, rowButton, stop } from "@/components/linked-click"
import { Loading, SectionHead, TABLE } from "@/components/linked-ui"
import { PasswordInline, RowsPanel, SiteInline } from "@/components/linked-rows"
import { SiteLink } from "@/components/site-link"
import { MarkIcon } from "@/components/site-mark-cell"
import type { Load } from "@/components/linked-overview-hooks"
import { groupLogins } from "@/lib/identity-groups"
import { formatDay, loginKey, splitHints, type AssociateResultJson, type CountedLoginJson, type CountedPasswordJson, type LinkedCandidate, type WantChoice } from "@/lib/linked-input"
import { REUSE_LIMITS, linkedLevelOf, type ReuseGroup } from "@/lib/linked-reuse"
import { SITE_MARK_LABELS, markTitle, type SiteMark } from "@/lib/site-marks-input"

const WANT_OPTIONS = [
  { value: "auto", label: "Auto" },
  { value: "email", label: "E-mail" },
  { value: "username", label: "Username" },
  { value: "phone", label: "Phone" },
] as const satisfies ReadonlyArray<{ value: WantChoice; label: string }>

const LEVELS = ["high", "medium", "low"] as const

// ── Linked logins ───────────────────────────────────────────────────────────────────────────────────────────────

interface LinkedTabProps {
  linked: Load<AssociateResultJson>
  want: WantChoice
  onWant: (next: WantChoice) => void
  /** The site the search started from, '' for none. */
  site: string
  onDropSite: () => void
  added: Record<string, string[]>
  marks: Record<string, SiteMark>
  onOpen: (login: string) => void
  onCopy: (text: string) => void
}

/** The answer: the logins that look like the same person, in the groups of their level, each with its reason. */
export function LinkedTab({ linked, want, onWant, site, onDropSite, added, marks, onOpen, onCopy }: LinkedTabProps) {
  const [showWeak, setShowWeak] = useState(false)
  // A new answer starts with the weak hints folded again.
  useEffect(() => setShowWeak(false), [linked])
  const data = linked.status === "ready" ? linked.data : null
  const hints = data ? splitHints(data.candidates) : null
  const byLevel = (level: LinkedCandidate["confidence"]) => (data?.candidates ?? []).filter(c => c.confidence === level)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {site && (
            <Badge variant="outline" className="gap-1.5 text-xs font-normal" title="The search starts from the password this login has on that site">
              linked by the password on {site}
              <SiteLink host={site} />
              <button type="button" aria-label="Drop the site" className="rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" onClick={onDropSite}><X className="h-3 w-3" /></button>
            </Badge>
          )}
          {data && (
            <>
              {data.too_common && <Badge variant="outline" className="text-xs font-normal" title="So many sites and passwords that the matches cannot be tied to one person">too common to attribute</Badge>}
              {data.anchored && <Badge variant="outline" className="text-xs font-normal" title="Started from the site or password given, so the matches are tighter">narrowed by the site or password given</Badge>}
              <LookupNotes heldLow={data.held_low} commonPasswords={data.common_passwords} rareHandle={data.rare_handle} />
              {data.errors.length > 0 && <Badge variant="outline" className="border-amber-500/40 text-xs font-normal text-amber-600 dark:text-amber-400">did not finish: {data.errors.join("; ")}</Badge>}
            </>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground">Look for</span>
          <div className="w-60"><SegmentedToggle label="Kind of login to find" value={want} options={WANT_OPTIONS} onChange={onWant} /></div>
          <HowSure />
        </div>
      </div>

      {linked.status === "loading" && <Loading what="Looking for linked logins… this can take several seconds." />}
      {linked.status === "error" && <p className="py-2 text-sm text-destructive">{linked.message}</p>}

      {data && data.candidates.length === 0 && (
        <div className="rounded-lg border border-dashed px-4 py-6 text-center">
          <p className="text-sm font-medium">No linked login found</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">Try another kind of login above, or a site the login is known from (Sites tab, Link by this site). This is a search for likely matches, not proof that there are none.</p>
        </div>
      )}

      {data && hints && data.candidates.length > 0 && (
        <div className="flex flex-col gap-5">
          {LEVELS.map(level => {
            const list = byLevel(level)
            if (list.length === 0) return null
            const weak = level === "low"
            const folded = weak && hints.collapsed && !showWeak
            const title = weak && hints.strong.length === 0 ? "Only weak hints" : CONFIDENCE_GROUP[level].title
            return (
              <section key={level} className="flex flex-col gap-2">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <h4 className="text-sm font-semibold">{title}</h4>
                  <span className="text-xs tabular-nums text-muted-foreground">{list.length}</span>
                  <span className="text-xs text-muted-foreground">{CONFIDENCE_GROUP[level].gist}</span>
                </div>
                {folded ? (
                  <button type="button" className="self-start rounded-md border px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" onClick={() => setShowWeak(true)}>
                    Show the {list.length} weaker hint{list.length === 1 ? "" : "s"}
                  </button>
                ) : (
                  <div className="divide-y overflow-hidden rounded-lg border">
                    {list.map((c, i) => (
                      <CandidateCard key={`${i}-${c.login}`} c={c} added={added[loginKey(c.login)]} marks={marks} onOpen={onOpen} onCopy={onCopy} />
                    ))}
                  </div>
                )}
                {weak && hints.collapsed && showWeak && (
                  <button type="button" className="self-start text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => setShowWeak(false)}>Hide the weaker hints</button>
                )}
              </section>
            )
          })}
          {Object.values(added).some(list => list.length > 0) && (
            <p className="text-xs text-muted-foreground">Added sites compare the top 20 sites of each login, so a login with more sites may be shown one it has.</p>
          )}
          {data.candidates_total > data.candidates.length && (
            <p className="text-xs text-muted-foreground">Showing the {data.candidates.length} strongest of {data.candidates_total} candidates.</p>
          )}
        </div>
      )}
    </div>
  )
}

// ── Sites ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** The mark of a site (done, skip, to look at) as the Site Counts page keeps it; marks are changed there, not here. */
function MarkTag({ host, marks }: { host: string; marks: Record<string, SiteMark> }) {
  const mark = marks[host]
  if (!mark?.status) return <span className="text-muted-foreground/50">—</span>
  return (
    <span className="inline-flex items-center gap-1" title={markTitle(mark)}>
      <MarkIcon status={mark.status} className="h-3.5 w-3.5" />{SITE_MARK_LABELS[mark.status]}
    </span>
  )
}

interface SitesTabProps {
  data: CountedLoginJson
  login: string
  /** The site the linked-login search starts from, '' for none. */
  site: string
  marks: Record<string, SiteMark>
  /** The linked logins, so the site can say which of them are on it too. */
  candidates: LinkedCandidate[]
  /** The site whose details are open under its row. */
  openSite: string | null
  onOpenSite: (site: string | null) => void
  onNarrow: (site: string) => void
  onOpenLogin: (login: string) => void
  onCopy: (text: string) => void
}

/** Where the login is in the table: the rows, and a table of its sites where each site opens in place. */
export function SitesTab({ data, login, site, marks, candidates, openSite, onOpenSite, onNarrow, onOpenLogin, onCopy }: SitesTabProps) {
  const [showRows, setShowRows] = useState(false)
  const atLeast = data.capped ? "at least " : ""
  if (data.rows === 0) return <p className="text-sm text-muted-foreground">The table holds nothing for this login.</p>
  const toggleRows = () => setShowRows(v => !v)
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Rows" value={`${atLeast}${data.rows.toLocaleString()}`} title="Show or hide every stored row of this login, newest first" onClick={toggleRows} />
        <Stat label="First imported" value={formatDay(data.first_at)} title="Show or hide the rows of this login, newest first" onClick={toggleRows} />
        <Stat label="Last imported" value={formatDay(data.last_at)} title="Show or hide the rows of this login, newest first" onClick={toggleRows} />
      </div>
      {showRows && (
        <div className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-medium">Every stored row of <span className="font-mono">{login}</span></h4>
            <Button type="button" size="icon" variant="ghost" className="h-6 w-6" title="Close" aria-label="Close the rows" onClick={toggleRows}><X className="h-3.5 w-3.5" /></Button>
          </div>
          <RowsPanel query={{ login }} onCopy={onCopy} empty="The table holds no such row." />
        </div>
      )}
      <SectionHead
        title="Sites"
        hint="Counts cover all time. Press a site to open its rows, its counts and the linked logins on it, right here. Link by this site looks for logins that share the password this login has there: the sharpest way to a high link."
      />
      <div className={TABLE.wrap}>
        <table className={TABLE.table}>
          <thead className={TABLE.head}>
            <tr>
              <th className={TABLE.th}>Site</th>
              <th className={TABLE.thRight}>Rows</th>
              <th className={TABLE.th}>Last imported</th>
              <th className={TABLE.th}>Mark</th>
              <th className="w-36 px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {data.top_sites.map(s => {
              const open = s.domain !== "" && openSite === s.domain
              return (
                <Fragment key={s.domain}>
                  <tr {...(s.domain ? { ...rowButton(() => onOpenSite(open ? null : s.domain), `${open ? "Close" : "Open"} the rows on ${s.domain}`), "aria-expanded": open } : {})} className={s.domain ? TABLE.rowOpen : TABLE.row}>
                    <td className={TABLE.td}>
                      <span className="inline-flex items-center gap-1.5 font-mono font-medium">
                        {s.domain && (open ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />)}
                        {s.domain || "(no site)"}{s.domain && <SiteLink host={s.domain} />}
                      </span>
                      <div className="text-xs text-muted-foreground">
                        {s.passwords} password{s.passwords === 1 ? "" : "s"}{s.login_types.length > 0 ? `, seen as ${s.login_types.join(", ")}` : ""}
                      </div>
                    </td>
                    <td className={TABLE.tdRight}>{s.rows.toLocaleString()}</td>
                    <td className={`${TABLE.td} text-muted-foreground`}>{formatDay(s.last_at)}</td>
                    <td className={`${TABLE.td} text-muted-foreground`}><MarkTag host={s.domain} marks={marks} /></td>
                    <td className={`${TABLE.td} text-right`}>
                      {s.domain && (site === s.domain
                        ? <span className="text-xs text-muted-foreground">linked by this</span>
                        : (
                          <Button size="sm" variant="outline" className="h-7 text-xs" title="Look for linked logins through the password this login has on this site: the sharpest way to a high link" onClick={e => { stop(e); onNarrow(s.domain) }}>
                            <Link2 className="mr-1 h-3.5 w-3.5" />Link by this site
                          </Button>
                        ))}
                    </td>
                  </tr>
                  {open && (
                    <tr className="border-t bg-muted/20">
                      <td colSpan={5} className="px-4 py-3"><SiteInline login={login} site={s.domain} candidates={candidates} onOpenLogin={onOpenLogin} onCopy={onCopy} /></td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
        {data.sites > data.top_sites.length && (
          <div className="border-t bg-muted/20 px-3 py-2 text-xs text-muted-foreground">Showing the {data.top_sites.length} sites with the most rows, of {atLeast}{data.sites.toLocaleString()}.</div>
        )}
      </div>
    </div>
  )
}

// ── Passwords ───────────────────────────────────────────────────────────────────────────────────────────────────

interface PasswordsTabProps {
  data: CountedLoginJson
  login: string
  reuse: Load<ReuseGroup[]>
  /** The linked logins, so a login that shares a password carries its level. */
  linked: Load<AssociateResultJson>
  marks: Record<string, SiteMark>
  /** A site of the login was pressed: the Sites tab with that site open. */
  onSite: (site: string) => void
  onOpen: (login: string) => void
  onCopy: (text: string) => void
}

/** Who else uses one password of the login, from the reuse lookup; says why when it was not checked. */
function Sharers({ password, reuse, linked, onOpen }: { password: string; reuse: Load<ReuseGroup[]>; linked: Load<AssociateResultJson>; onOpen: (login: string) => void }) {
  if (reuse.status === "loading") return <Loading what="Checking who else uses it…" />
  if (reuse.status === "error") return <p className="text-xs text-destructive">{reuse.message}</p>
  const g = reuse.data.find(x => x.password === password)
  if (!g) return <p className="text-xs text-muted-foreground">Not checked for other logins: only the first {REUSE_LIMITS.maxPasswords} passwords of {REUSE_LIMITS.minPasswordLength} characters or more are.</p>
  if (g.tooMany) return <p className="text-xs text-muted-foreground">Shared by more than {REUSE_LIMITS.sharersShown} logins: too many to be evidence that they are one account.</p>
  if (g.sharers.length === 0) return <p className="text-xs text-muted-foreground">No other login uses it.</p>
  const groups = groupLogins(g.sharers)
  return (
    <div className="flex flex-col">
      <p className="mb-1 text-xs text-muted-foreground">Also used by {g.sharers.length} other login{g.sharers.length === 1 ? "" : "s"}. A password only a few logins share points to one person.</p>
      <div className="divide-y overflow-hidden rounded-md border bg-background">
        {groups.map(({ lead: s, others }) => {
          const level = linked.status === "ready" ? linkedLevelOf(linked.data.candidates, s.login) : null
          return (
            <div key={s.login} {...rowButton(() => onOpen(s.login), `Open the overview of ${s.login}`)} className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[13px] hover:bg-muted/30 focus-visible:bg-muted/30 focus-visible:outline-none">
              <div className="min-w-[14rem] flex-1">
                <span className="break-all font-mono">{s.login}</span>
                <AliasLine aliases={others.map(o => o.login)} onOpen={onOpen} />
              </div>
              {level && <ConfidenceBadge confidence={level} />}
              <span className="shrink-0 text-xs text-muted-foreground">{s.loginType || "—"} · {s.sites} site{s.sites === 1 ? "" : "s"}</span>
              <Button size="sm" variant="ghost" className="h-7 shrink-0 text-xs" title="Open the overview of this login" onClick={e => { stop(e); onOpen(s.login) }}>
                <Layers className="mr-1 h-3.5 w-3.5" />Open
              </Button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** The passwords of the login, one card each, with who else uses it right under it: the two used to be far apart. */
export function PasswordsTab({ data, login, reuse, linked, marks, onSite, onOpen, onCopy }: PasswordsTabProps) {
  const [openPassword, setOpenPassword] = useState<string | null>(null)
  // A password written after the login is checked even when the table holds none for it: it gets a card of its own.
  const known = new Set(data.password_list.map(p => p.password))
  const given: CountedPasswordJson[] = reuse.status === "ready"
    ? reuse.data.filter(g => !known.has(g.password)).map(g => ({ password: g.password, sites: 0, rows: 0, domains: [] }))
    : []
  const cards = [...given, ...data.password_list]
  if (cards.length === 0) return <p className="text-sm text-muted-foreground">The table holds no password for this login.</p>
  return (
    <div className="flex flex-col gap-4">
      <SectionHead title="Passwords it uses" hint="Who else uses each password is listed under it. Press a password for what the table holds on it and where this login uses it. A password only a few logins share points to one person; a common one means nothing." />
      {cards.map(p => {
        const open = openPassword === p.password
        return (
        <div key={p.password} className="overflow-hidden rounded-lg border">
          <div {...{ ...rowButton(() => setOpenPassword(open ? null : p.password), `${open ? "Close" : "Open"} what the table holds on this password`), "aria-expanded": open }} className="flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-muted/30 focus-visible:bg-muted/30 focus-visible:outline-none">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="break-all font-mono text-sm font-medium">{p.password}</span>
                <Button size="icon" variant="ghost" className="h-6 w-6 shrink-0" title="Copy password" onClick={e => { stop(e); onCopy(p.password) }}><Copy className="h-3.5 w-3.5" /></Button>
              </div>
              {p.sites > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-muted-foreground">{p.sites} site{p.sites === 1 ? "" : "s"}, {p.rows} row{p.rows === 1 ? "" : "s"}:</span>
                  {p.domains.map(d => <SiteChip key={d} site={d} mark={marks[d]} onOpen={onSite} />)}
                  {p.sites > p.domains.length && <span className="text-muted-foreground">+{p.sites - p.domains.length} more</span>}
                </div>
              ) : (
                <div className="text-xs text-muted-foreground">The password you wrote after the login: the table holds no row of this login with it.</div>
              )}
            </div>
            {open ? <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /> : <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
          </div>
          {open && <div className="border-t px-4 py-3"><PasswordInline login={login} password={p.password} onCopy={onCopy} /></div>}
          <div className="border-t bg-muted/20 px-4 py-2.5"><Sharers password={p.password} reuse={reuse} linked={linked} onOpen={onOpen} /></div>
        </div>
        )
      })}
    </div>
  )
}

/** The warning above counts that stopped at the cap. */
export function CappedNote() {
  return (
    <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
      <p className="text-sm">Too common to attribute to one person: 500 or more site and password combinations. Every number is a lower bound, at least that many.</p>
    </div>
  )
}
