"use client"

import { useState, type ReactNode } from "react"
import { AlertTriangle, ChevronDown, ChevronUp } from "lucide-react"
import { Quiet, Section } from "@/components/site-detail-parts"
import { SiteLink } from "@/components/site-link"
import { MARK_CELL, MarkNoteAction, STATUS_STYLE, SiteMarkCell, SiteNoteLine, type MarkSaver } from "@/components/site-mark-cell"
import { formatRelativeTimeInline } from "@/lib/format-relative-time"
import type { SiteCount } from "@/lib/site-counts-input"
import { isMarkableHost, type SiteMark, type SiteMarkPatch } from "@/lib/site-marks-input"

export interface CountRow {
  site: string
  result: SiteCount
  /** The pasted lines this row stands for, when it stands for more than one (`mergeSiteRows`): the row is then named by the host. */
  lines?: string[]
}

export const fmt = (n: number | null) => (n === null ? "—" : n.toLocaleString())

/**
 * The columns after the site name. The mark cell is on screen at every width. The breakdown columns need a wide window (xl); below it the same numbers are
 * in the row's detail. The headers of the number columns and of the mark column are sort buttons, and their widths leave room for the arrow in front of
 * the label. `split` is the Site Directory's column for the bar of a stored split of logins by type.
 */
export const COLS = {
  mark: MARK_CELL,
  rows: "w-20 text-right shrink-0",
  host: "hidden xl:block w-24 text-right shrink-0",
  subs: "hidden xl:block w-28 text-right shrink-0",
  distinct: "hidden xl:block w-24 text-right shrink-0",
  split: "hidden xl:flex w-28 items-center shrink-0",
  chevron: "w-3.5 shrink-0",
}

/**
 * What a page adds to a row: it opens the row (even one the counts would not open), shows `cell` in the row at wide widths when it has one, is told when the
 * row is opened, and fills three places of the opened detail: `meta` at the right end of the line of numbers, `beside` next to the subdomains, `body` under
 * both. The Site Counts page passes `meta`, `beside`, `body` and `onOpen` for a site with rows (its category, its paths, its split); it has no `cell`, so the
 * columns of its header still line up.
 */
export interface SiteRowDetail {
  body: ReactNode
  /** At the right end of the line of numbers: the site's category. */
  meta?: ReactNode
  /** In the second column, next to the subdomains: the paths with the most rows. */
  beside?: ReactNode
  cell?: ReactNode
  /** The site's category, under its name (a pill that is also its menu). */
  category?: ReactNode
  onOpen?: () => void
}

interface SiteRowBodyProps {
  result: SiteCount
  mark: SiteMark | null
  /** The pasted lines the site stands for; listed when there is more than one. */
  lines?: string[]
  /** What the page adds under the subdomains and the pasted lines. */
  extra?: ReactNode
  /** At the right end of the line of numbers. */
  meta?: ReactNode
  /** Next to the subdomains, in the second column. */
  beside?: ReactNode
  /** Saves a change of the site's mark: the note of the opened row can then be added or edited from here. */
  onMarkChange?: MarkSaver
}

/**
 * What an opened row shows, top to bottom: the whole note (the row shows two lines of it), the line of numbers (with `meta` at its right end), the
 * subdomains with the most rows and `beside` side by side, the pasted lines of a site that stands for several, and `extra` across the width.
 */
export function SiteRowBody({ result, mark, lines, extra, meta, beside, onMarkChange }: SiteRowBodyProps) {
  const markable = onMarkChange !== undefined && isMarkableHost(result.host)
  const subdomains = result.top_subdomains
  return (
    <>
      {mark?.note && (
        <div>
          <div className="mb-1.5 flex min-h-6 items-center justify-between gap-2">
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Note</p>
            {markable && <MarkNoteAction host={result.host} mark={mark} onChange={onMarkChange} />}
          </div>
          <p className="whitespace-pre-wrap break-words text-xs">{mark.note}</p>
          {mark.updated_by && mark.updated_at && (
            <p className="mt-1 text-[10px] text-muted-foreground">{mark.updated_by}, {formatRelativeTimeInline(mark.updated_at)}</p>
          )}
        </div>
      )}
      {!mark?.note && markable && (
        <div className="-ml-2"><MarkNoteAction host={result.host} mark={mark} onChange={onMarkChange} /></div>
      )}
      {(result.count !== null || meta) && (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          {result.count !== null && (
            <p className="text-xs text-muted-foreground">
              <span className="tabular-nums">{fmt(result.host_count)}</span> on the site itself
              {result.subdomain_count === null
                ? " · subdomains not counted"
                : <>{" · "}<span className="tabular-nums">{fmt(result.subdomain_count)}</span> on {fmt(result.subdomains)} subdomain{result.subdomains === 1 ? "" : "s"}</>}
            </p>
          )}
          {meta}
        </div>
      )}
      {(subdomains.length > 0 || beside) && (
        <div className="grid gap-x-10 gap-y-5 lg:grid-cols-2">
          {(subdomains.length > 0 || result.count !== null) && (
            <Section
              title="Subdomains with the most rows"
              hint={result.subdomains !== null && result.subdomains > subdomains.length && subdomains.length > 0
                ? `${subdomains.length} of ${result.subdomains.toLocaleString()}` : undefined}
            >
              {subdomains.length > 0 ? (
                <ul className="divide-y divide-border/60">
                  {subdomains.map(s => (
                    <li key={s.domain} className="flex items-center justify-between gap-4 py-1">
                      <span className="flex min-w-0 items-center gap-1">
                        <span className="truncate font-mono text-xs" title={s.domain}>{s.domain}</span>
                        <SiteLink host={s.domain} />
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{s.count.toLocaleString()}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Quiet>{result.subdomain_count === null ? "Subdomains were not counted." : "No subdomains."}</Quiet>
              )}
            </Section>
          )}
          {beside}
        </div>
      )}
      {lines !== undefined && lines.length > 1 && (
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground mb-1.5">Pasted as ({lines.length.toLocaleString()} lines)</p>
          <ul className="max-h-48 overflow-auto text-xs font-mono">
            {lines.map(line => (
              <li key={line} className="flex items-center gap-1 py-0.5">
                <span className="truncate" title={line}>{line}</span>
                <SiteLink address={line} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {extra}
    </>
  )
}

interface SiteRowProps {
  row: CountRow
  /** The site's stored mark, null when it has none. */
  mark: SiteMark | null
  availability: "loading" | "ready" | "failed"
  onMarkChange: (host: string, patch: SiteMarkPatch) => Promise<boolean> | void
  detail?: SiteRowDetail
}

export function SiteRow({ row, mark, availability, onMarkChange, detail }: SiteRowProps) {
  const [open, setOpen] = useState(false)
  const { site, result, lines } = row
  const merged = lines !== undefined && lines.length > 1
  const expandable = detail !== undefined || (result.count ?? 0) > 0 || Boolean(mark?.note) || merged
  const muted = !result.error && result.count === 0
  const toggle = () => {
    if (!expandable) return
    if (!open) detail?.onOpen?.()
    setOpen(o => !o)
  }

  return (
    // The row is the group the mark's dashed pill shows on when hovered; relative + overflow-hidden clip the status edge to the rounded corners.
    <div className="group/row relative border rounded-lg overflow-hidden">
      {mark?.status && <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${STATUS_STYLE[mark.status].edge}`} />}
      {/* A div, not a button: the mark's own button sits inside this row, and a button in a button is not valid HTML. A click anywhere on the row opens its
          detail for the mouse; the chevron is the real button, for the keyboard and for assistive tools. */}
      <div
        onClick={toggle}
        className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${
          expandable ? "hover:bg-muted/40 cursor-pointer" : "cursor-default"
        }`}
      >
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1">
            <span className={`font-mono text-xs truncate ${muted ? "text-muted-foreground" : ""}`} title={site}>{site}</span>
            <SiteLink host={result.host} />
          </span>
          {merged ? (
            <span className="block text-[10px] text-muted-foreground truncate">{lines.length.toLocaleString()} pasted lines</span>
          ) : result.searched_as && (
            <span className="block text-[10px] text-muted-foreground truncate" title={`Counted as ${result.searched_as}`}>
              counted as {result.searched_as}
            </span>
          )}
          {detail?.category}
          <SiteNoteLine host={result.host} mark={mark} onChange={patch => onMarkChange(result.host, patch)} lines={2} />
          {result.error && (
            <span className="flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-3 w-3 shrink-0" />{result.error}
            </span>
          )}
        </span>
        {isMarkableHost(result.host) ? (
          <SiteMarkCell host={result.host} mark={mark} availability={availability} onChange={patch => onMarkChange(result.host, patch)} />
        ) : (
          <span className={COLS.mark} />
        )}
        <span className={`${COLS.rows} text-sm font-semibold tabular-nums ${muted ? "text-muted-foreground font-normal" : ""}`}>{fmt(result.count)}</span>
        <span className={`${COLS.host} text-xs tabular-nums text-muted-foreground`}>{fmt(result.host_count)}</span>
        <span className={`${COLS.subs} text-xs tabular-nums text-muted-foreground`}>{fmt(result.subdomain_count)}</span>
        <span className={`${COLS.distinct} text-xs tabular-nums text-muted-foreground`}>{fmt(result.subdomains)}</span>
        {detail?.cell !== undefined && <span className={COLS.split}>{detail.cell}</span>}
        <span className={COLS.chevron}>
          {expandable && (
            <button
              type="button"
              onClick={event => {
                event.stopPropagation()
                toggle()
              }}
              aria-expanded={open}
              aria-label={`${open ? "Hide" : "Show"} the details of ${site}`}
              className="flex rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {open ? <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />}
            </button>
          )}
        </span>
      </div>

      {open && expandable && (
        <div className="border-t bg-muted/20 px-4 py-2 space-y-2">
          <SiteRowBody result={result} mark={mark} lines={lines} extra={detail?.body} meta={detail?.meta} beside={detail?.beside} onMarkChange={patch => onMarkChange(result.host, patch)} />
        </div>
      )}
    </div>
  )
}
