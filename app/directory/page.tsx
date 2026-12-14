"use client"
export const dynamic = "force-dynamic"

import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { AlertTriangle, Library } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useToast } from "@/hooks/use-toast"
import { useAuth } from "@/hooks/useAuth"
import { CategoryRail } from "@/components/category-rail"
import { DirectoryRemoveDialog } from "@/components/directory-remove-dialog"
import { DirectorySelectionBar, type FilterTagInfo } from "@/components/directory-selection-bar"
import { DirectoryToolbar } from "@/components/directory-toolbar"
import { ListFooterLine } from "@/components/list-footer-line"
import { DIRECTORY_GRID, SiteDirectoryRow } from "@/components/site-directory-row"
import { IDLE_UI, SiteDirectoryDetail, type RowUi } from "@/components/site-directory-detail"
import { SortHeader } from "@/components/site-sort-header"
import { Skeleton } from "@/components/ui/skeleton"
import { ToastAction } from "@/components/ui/toast"
import { LOAD_AHEAD_PX, listFooter, scrollParentOf, shouldAutoLoad } from "@/lib/credential-pages"
import { nextSiteSort, type SiteSort, type SiteSortKey } from "@/lib/site-counts-input"
import {
  directoryParams, needsBreakdown, needsPaths, statusLine, type DirectoryListing, type DirectorySite, type DirectoryStatus,
} from "@/lib/site-directory-input"
import { createSiteMarksStore } from "@/lib/site-marks-client"
import { MARK_FILTER_LABELS, type MarkFilter, type SiteMark, type SiteMarkPatch } from "@/lib/site-marks-input"
import {
  categoryFilterLabel, categoryLabel, emptyCategoryCounts, type CategoryCounts, type CategoryFilter, type RowsCounts, type RowsFilter, type SiteCategory,
} from "@/lib/site-categories-input"
import type { TagPickMode } from "@/components/tag-menu"
import { tagFilterLabel, tagLabel, type SiteTag, type TagCounts, type TagFilterItem, type TagGroupCounts } from "@/lib/site-tags-input"

const SESSION_EXPIRED = "Your session has expired. Sign in again, then reload."
const ZERO_CHIPS: Record<MarkFilter, number> = { all: 0, done: 0, skip: 0, todo: 0, none: 0 }
const ZERO_ROWS: RowsCounts = { with: 0, none: 0, all: 0 }
/**
 * The app's own bar (65 px) stays at the top of every page: what sticks to the top of this page sticks just under it. The bar above the list is 56 px, so the
 * column headings stick under that.
 */
/** How long the message after a move stays, with Undo on it: long enough to read it and reach for the button. */
const UNDO_SECONDS = 10
const APP_BAR = "top-[65px]"
const UNDER_LIST_BAR = "top-[121px]"

type Answer<T> = T & { success?: boolean; error?: string }

/** A JSON answer of a session route. An expired session is redirected to the sign-in page, which is not JSON. */
async function getJson<T>(url: string, init?: RequestInit): Promise<Answer<T>> {
  const res = await fetch(url, init)
  if (res.redirected || res.status === 401) throw new Error(SESSION_EXPIRED)
  return await res.json()
}

const sendJson = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
})

const marksOf = (sites: DirectorySite[]): Record<string, SiteMark> =>
  Object.fromEntries(sites.filter(s => s.mark !== null).map(s => [s.host, s.mark as SiteMark]))

const sitesWord = (n: number) => `${n.toLocaleString()} site${n === 1 ? "" : "s"}`

/**
 * Back to the top of the list when it is replaced (a sort, a search, a chip, a reload). In this layout the whole document scrolls, so the list's own box is
 * not what scrolls; a box that does scroll, or an ancestor that does, is honoured too. Without it a list replaced while the person is far down keeps the
 * old scroll position, the end of the new first page is then in range of the observer, and every page is fetched again.
 */
function scrollListToTop(box: HTMLElement | null) {
  const scroller = box && box.scrollHeight > box.clientHeight + 1 ? box : box ? scrollParentOf(box) : null
  if (scroller) scroller.scrollTo({ top: 0 })
  else window.scrollTo({ top: 0 })
}

// ── One row ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────

interface DirectoryRowItemProps {
  site: DirectorySite
  mark: SiteMark | null
  selected: boolean
  ui: RowUi
  onSelect: (host: string, range: boolean) => void
  onMarkChange: (host: string, patch: SiteMarkPatch) => Promise<boolean> | void
  onCategoryChange: (host: string, category: SiteCategory | null) => void
  onTagsChange: (host: string, add: SiteTag[], remove: SiteTag[]) => void
  onRemove: (host: string) => void
  onOpen: (host: string) => void
  onBreakdown: (host: string) => void
  onPaths: (host: string) => void
  onRecount: (host: string) => void
}

/** Memoised: the list is endless and can hold thousands of rows, and a poll of the status, a click on another row or a page appended must not render them all. */
const DirectoryRowItem = memo(function DirectoryRowItem({
  site, mark, selected, ui, onSelect, onMarkChange, onCategoryChange, onTagsChange, onRemove, onOpen, onBreakdown, onPaths, onRecount,
}: DirectoryRowItemProps) {
  const detail = useMemo(() => (
    <SiteDirectoryDetail
      site={site}
      mark={mark}
      ui={ui}
      onMarkChange={patch => onMarkChange(site.host, patch)}
      onTagsChange={(add, remove) => onTagsChange(site.host, add, remove)}
      onBreakdown={() => onBreakdown(site.host)}
      onPaths={() => onPaths(site.host)}
      onRecount={() => onRecount(site.host)}
      onRemove={() => onRemove(site.host)}
    />
  ), [site, mark, ui, onMarkChange, onTagsChange, onBreakdown, onPaths, onRecount, onRemove])
  return (
    <SiteDirectoryRow
      site={site}
      mark={mark}
      selected={selected}
      onSelect={onSelect}
      onMarkChange={onMarkChange}
      onCategoryChange={onCategoryChange}
      onRemove={onRemove}
      onOpen={onOpen}
      detail={detail}
    />
  )
})

// ── Main page ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** What a removal is waiting for the person's yes on: these sites, or every site the list holds. */
interface PendingRemove {
  hosts: string[]
  matching: boolean
}

export default function SiteDirectoryPage() {
  useAuth(true)
  const { toast } = useToast()

  const [rows, setRows] = useState<DirectorySite[]>([])
  const [nextOffset, setNextOffset] = useState<number | null>(null)
  const [total, setTotal] = useState<number | null>(null)
  const [chips, setChips] = useState<Record<MarkFilter, number> | null>(null)
  const [categoryChips, setCategoryChips] = useState<CategoryCounts | null>(null)
  const [rowsChips, setRowsChips] = useState<RowsCounts | null>(null)
  const [tagChips, setTagChips] = useState<TagCounts | null>(null)
  const [tagGroupChips, setTagGroupChips] = useState<TagGroupCounts | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [moreError, setMoreError] = useState<string | null>(null)
  // The way the list is looked at. A change of any of them replaces the list and goes back to the top.
  const [sort, setSort] = useState<SiteSort | null>(null)
  const [markFilter, setMarkFilter] = useState<MarkFilter>("all")
  // A site counted at none has nothing in it, so the list starts with the sites that have rows; "No rows" and "All" are one click away.
  const [rowsFilter, setRowsFilter] = useState<RowsFilter>("with")
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all")
  const [tagFilter, setTagFilter] = useState<TagFilterItem[]>([])
  const [search, setSearch] = useState("")
  const [applied, setApplied] = useState("")
  const [status, setStatus] = useState<DirectoryStatus | null>(null)
  const [loadedRefreshedAt, setLoadedRefreshedAt] = useState<string | null>(null)
  const [uiByHost, setUiByHost] = useState<Record<string, RowUi>>({})
  // The selection: the sites ticked, or every site the list holds (decided on the server, which is asked about the list and not about a list of hosts).
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [allMatching, setAllMatching] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [pendingRemove, setPendingRemove] = useState<PendingRemove | null>(null)
  const [removing, setRemoving] = useState(false)

  const searchRef = useRef(0) // which list is on screen: an answer for another one is dropped
  const loadAbortRef = useRef<AbortController | null>(null)
  const moreAbortRef = useRef<AbortController | null>(null)
  const moreInFlightRef = useRef(false)
  const shownQueryRef = useRef("") // the query string of the list on screen, without an offset: the next page continues THIS list
  const rowsRef = useRef<DirectorySite[]>([])
  const uiRef = useRef<Record<string, RowUi>>({})
  const lastTickedRef = useRef<number | null>(null) // the row last ticked, for a Shift-click range
  const listBoxRef = useRef<HTMLDivElement | null>(null)
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  // The marks come with the list (a join on the server); the store orders the saves of a change and puts a failed one back.
  const marksStore = useMemo(
    () => createSiteMarksStore({
      fetch: (input, init) => fetch(input, init),
      onSaveFailed: message => toast({ title: "The mark was not saved", description: message, variant: "destructive" }),
    }),
    [toast],
  )
  const marksSnap = useSyncExternalStore(marksStore.subscribe, marksStore.getSnapshot, marksStore.getSnapshot)

  useEffect(() => { rowsRef.current = rows }, [rows])
  useEffect(() => {
    const id = setTimeout(() => setApplied(search.trim()), 300)
    return () => clearTimeout(id)
  }, [search])

  /** The list as the server is told about it when a whole list is the target (move all, remove all). */
  const listQuery = useMemo(
    () => ({ q: applied, rows: rowsFilter, mark: markFilter, category: categoryFilter, tags: tagFilter }),
    [applied, rowsFilter, markFilter, categoryFilter, tagFilter],
  )

  const clearSelection = useCallback(() => {
    setSelected(new Set())
    setAllMatching(false)
    lastTickedRef.current = null
  }, [])

  const load = useCallback(async () => {
    const id = ++searchRef.current
    loadAbortRef.current?.abort()
    moreAbortRef.current?.abort()
    moreInFlightRef.current = false
    const controller = new AbortController()
    loadAbortRef.current = controller
    setLoading(true)
    setLoadingMore(false)
    setMoreError(null)
    setLoadError(null)
    clearSelection()
    const base = directoryParams({ sort, q: applied, mark: markFilter, rows: rowsFilter, category: categoryFilter, tags: tagFilter })
    shownQueryRef.current = base.toString()
    try {
      const json = await getJson<Partial<DirectoryListing>>(`/api/lookup/directory?${base.toString()}`, { signal: controller.signal })
      if (id !== searchRef.current) return
      if (!json.success || !json.sites) throw new Error(json.error || "The directory could not be loaded")
      setRows(json.sites)
      setNextOffset(json.next_offset ?? null)
      setTotal(json.total ?? null)
      setChips(json.marks ?? null)
      setCategoryChips(json.categories ?? null)
      setRowsChips(json.rows_counts ?? null)
      setTagChips(json.tag_counts ?? null)
      setTagGroupChips(json.tag_group_counts ?? null)
      setLoadedRefreshedAt(json.refreshed_at ?? null)
      marksStore.adopt(marksOf(json.sites), true)
      scrollListToTop(listBoxRef.current)
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return
      if (id !== searchRef.current) return
      setLoadError(err instanceof Error ? err.message : "The directory could not be loaded")
    } finally {
      if (id === searchRef.current) setLoading(false)
    }
  }, [sort, applied, markFilter, rowsFilter, categoryFilter, tagFilter, marksStore, clearSelection])
  useEffect(() => { void load() }, [load])

  const loadMore = useCallback(async () => {
    if (nextOffset === null || loading || moreInFlightRef.current) return
    moreInFlightRef.current = true
    const id = searchRef.current
    const controller = new AbortController()
    moreAbortRef.current = controller
    setLoadingMore(true)
    setMoreError(null)
    try {
      const ps = new URLSearchParams(shownQueryRef.current)
      ps.set('offset', String(nextOffset))
      const json = await getJson<Partial<DirectoryListing>>(`/api/lookup/directory?${ps.toString()}`, { signal: controller.signal })
      if (id !== searchRef.current) return
      if (!json.success || !json.sites) throw new Error(json.error || "The next sites could not be loaded.")
      // a site added between two pages can shift the offset: one that is already shown is not shown twice
      setRows(prev => {
        const seen = new Set(prev.map(s => s.host))
        return [...prev, ...json.sites!.filter(s => !seen.has(s.host))]
      })
      setNextOffset(json.next_offset ?? null)
      marksStore.adopt(marksOf(json.sites))
    } catch (err) {
      if (id !== searchRef.current) return
      setMoreError(err instanceof DOMException && err.name === "AbortError" ? 'Stopped.' : err instanceof Error ? err.message : "The next sites could not be loaded.")
    } finally {
      moreInFlightRef.current = false
      if (id === searchRef.current) setLoadingMore(false)
    }
  }, [nextOffset, loading, marksStore])

  // The end of the rows and what scrolls them: when the end comes within LOAD_AHEAD_PX of the bottom of the scroller, the next page is fetched. The observer
  // is made again after every page (and every list), so that a page that does not fill the screen is followed by the next at once.
  const loadMoreRef = useRef(loadMore)
  useEffect(() => { loadMoreRef.current = loadMore }, [loadMore])
  const listState = { rows: rows.length, hasMore: nextOffset !== null, loading, loadingMore, error: moreError !== null }
  const autoLoad = shouldAutoLoad(listState)
  const footerKind = listFooter(listState)
  useEffect(() => {
    const target = sentinelRef.current
    if (!autoLoad || !target || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      entries => { if (entries.some(e => e.isIntersecting)) void loadMoreRef.current() },
      { root: scrollParentOf(target), rootMargin: `0px 0px ${LOAD_AHEAD_PX}px 0px` },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [autoLoad, rows.length])

  // What the line above the list says: asked for every 30 s while the tab is visible. New numbers never move under the cursor: a finished refresh offers a
  // reload.
  useEffect(() => {
    let cancelled = false
    const poll = async () => {
      if (document.visibilityState === "hidden") return
      try {
        const json = await getJson<Partial<DirectoryStatus>>("/api/lookup/directory/status")
        if (!cancelled && json.success) setStatus(json as DirectoryStatus)
      } catch {
        // the line keeps its last words
      }
    }
    void poll()
    const id = setInterval(poll, 30_000)
    const onVisible = () => { if (document.visibilityState === "visible") void poll() }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      cancelled = true
      clearInterval(id)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [])
  const reloadNeeded = status !== null && status.state === "current" && status.refreshed_at !== loadedRefreshedAt

  // ── Edits that change a row on screen and nothing else ──
  const refreshChips = useCallback(async () => {
    try {
      const json = await getJson<Partial<DirectoryListing>>(`/api/lookup/directory?${directoryParams({ sort, q: applied, mark: markFilter, rows: rowsFilter, category: categoryFilter, tags: tagFilter, limit: 1 }).toString()}`)
      if (json.success) {
        setChips(json.marks ?? null)
        setCategoryChips(json.categories ?? null)
        setRowsChips(json.rows_counts ?? null)
        setTagChips(json.tag_counts ?? null)
        setTagGroupChips(json.tag_group_counts ?? null)
        setTotal(json.total ?? null)
      }
    } catch {
      // the chips keep their numbers until the next load
    }
  }, [sort, applied, markFilter, rowsFilter, categoryFilter, tagFilter])
  const refreshChipsRef = useRef(refreshChips)
  useEffect(() => { refreshChipsRef.current = refreshChips }, [refreshChips])

  const patchUi = useCallback((host: string, patch: Partial<RowUi>) => {
    uiRef.current = { ...uiRef.current, [host]: { ...(uiRef.current[host] ?? IDLE_UI), ...patch } }
    setUiByHost(uiRef.current)
  }, [])
  const replaceSite = useCallback((site: DirectorySite) => {
    setRows(prev => prev.map(s => (s.host === site.host ? site : s)))
  }, [])

  const onMarkChange = useCallback((host: string, patch: SiteMarkPatch) =>
    marksStore.change(host, patch).then(saved => {
      void refreshChipsRef.current()
      return saved
    }), [marksStore])

  // Puts sites back in the categories they were in (what Undo does after a move of sites that were named): the sites are grouped by their old category, one
  // request for each.
  const undoMoves = useCallback(async (before: Array<[string, SiteCategory | null]>) => {
    const groups = new Map<SiteCategory | null, string[]>()
    for (const [host, category] of before) groups.set(category, [...(groups.get(category) ?? []), host])
    try {
      for (const [category, hosts] of groups) {
        const json = await getJson<unknown>("/api/lookup/categories", sendJson("POST", { category, hosts }))
        if (!json.success) throw new Error(json.error || "The move was not undone")
      }
      const back = new Map(before)
      setRows(prev => prev.map(s => (back.has(s.host) ? { ...s, category: back.get(s.host) ?? null } : s)))
      void refreshChipsRef.current()
      toast({ title: "Undone", description: `${sitesWord(before.length)} back in ${before.length === 1 ? "its" : "their"} old ${before.length === 1 ? "category" : "categories"}.` })
    } catch (err) {
      toast({ title: "The move was not undone", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" })
    }
  }, [toast])
  const undoAction = useCallback((before: Array<[string, SiteCategory | null]>) => (
    <ToastAction altText="Undo the move" onClick={() => void undoMoves(before)}>Undo</ToastAction>
  ), [undoMoves])

  // A category changes the row on screen and the chips, and nothing else: the row stays where it is until the list is next loaded. A failed save puts the
  // old category back. The message after it offers Undo.
  const onCategoryChange = useCallback(async (host: string, category: SiteCategory | null) => {
    const before = rowsRef.current.find(s => s.host === host)?.category ?? null
    if (before === category) return
    const show = (value: SiteCategory | null) => setRows(prev => prev.map(s => (s.host === host ? { ...s, category: value } : s)))
    show(category)
    try {
      const json = await getJson<unknown>("/api/lookup/categories", sendJson("PUT", { host, category }))
      if (!json.success) throw new Error(json.error || "The category was not saved")
      toast({
        title: category === null ? "Category taken off" : "Moved",
        description: category === null ? `${host} is not sorted yet.` : `${host} is in “${categoryLabel(category)}”.`,
        action: undoAction([[host, before]]),
        duration: UNDO_SECONDS * 1000,
      })
      void refreshChipsRef.current()
    } catch (err) {
      show(before)
      toast({ title: "The category was not saved", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" })
    }
  }, [toast, undoAction])

  // Tags of one site: the row shows the change at once, takes the answer's tags when it comes, and puts the old ones back with a message if the save fails.
  const onTagsChange = useCallback(async (host: string, add: SiteTag[], remove: SiteTag[]) => {
    const before = rowsRef.current.find(s => s.host === host)?.tags ?? []
    const show = (tags: SiteTag[]) => setRows(prev => prev.map(s => (s.host === host ? { ...s, tags } : s)))
    show([...before.filter(t => !remove.includes(t)), ...add.filter(t => !before.includes(t))])
    try {
      const json = await getJson<{ tags?: SiteTag[] }>("/api/lookup/tags", sendJson("PUT", { host, add, remove }))
      if (!json.success || !json.tags) throw new Error(json.error || "The tags were not saved")
      show(json.tags)
      void refreshChipsRef.current()
    } catch (err) {
      show(before)
      toast({ title: "The tags were not saved", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" })
    }
  }, [toast])

  // ── The selection ──
  const allLoadedSelected = rows.length > 0 && rows.every(s => selected.has(s.host))
  const selectionCount = allMatching ? (total ?? 0) : selected.size

  const onSelect = useCallback((host: string, range: boolean) => {
    setAllMatching(false)
    const index = rowsRef.current.findIndex(s => s.host === host)
    setSelected(prev => {
      const next = new Set(prev)
      const turnOn = !prev.has(host)
      const last = lastTickedRef.current
      if (range && last !== null && index >= 0) {
        for (let i = Math.min(last, index); i <= Math.max(last, index); i++) {
          const h = rowsRef.current[i]?.host
          if (h === undefined) continue
          if (turnOn) next.add(h)
          else next.delete(h)
        }
      } else if (turnOn) {
        next.add(host)
      } else {
        next.delete(host)
      }
      return next
    })
    lastTickedRef.current = index >= 0 ? index : null
  }, [])

  // Esc clears the selection, unless a menu or a dialog has it (they close on Esc themselves) or the person is typing.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || pendingRemove !== null || (selected.size === 0 && !allMatching)) return
      const target = event.target as HTMLElement | null
      const typing = target !== null && (target.tagName === "TEXTAREA" || (target.tagName === "INPUT" && (target as HTMLInputElement).type !== "checkbox"))
      if (typing || document.querySelector("[data-radix-popper-content-wrapper]")) return
      clearSelection()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [selected, allMatching, pendingRemove, clearSelection])

  const toggleAllLoaded = () => {
    setAllMatching(false)
    lastTickedRef.current = null
    setSelected(allLoadedSelected ? new Set() : new Set(rows.map(s => s.host)))
  }

  // Moves the selection to a category. The server is told how many sites the person was shown when it is the whole list, and changes nothing if the list is
  // not that number any more.
  const moveSelection = useCallback(async (category: SiteCategory | null) => {
    if (selectionCount === 0 || bulkBusy) return
    setBulkBusy(true)
    const hosts = Array.from(selected)
    // what each site was in, for Undo (not known when the whole list is the target: the server moves it)
    const before = hosts.map((host): [string, SiteCategory | null] => [host, rowsRef.current.find(s => s.host === host)?.category ?? null])
    try {
      const body = allMatching ? { category, query: listQuery, expect: total } : { category, hosts }
      const json = await getJson<{ changed?: number }>("/api/lookup/categories", sendJson("POST", body))
      if (!json.success) throw new Error(json.error || "The sites were not moved")
      const changed = json.changed ?? 0
      toast({
        title: category === null ? "Category taken off" : "Sites moved",
        description: category === null ? `${sitesWord(changed)} not sorted yet.` : `${sitesWord(changed)} moved to “${categoryLabel(category)}”.`,
        ...(allMatching ? {} : { action: undoAction(before), duration: UNDO_SECONDS * 1000 }),
      })
      if (allMatching) {
        await load()
      } else {
        const moved = new Set(hosts)
        setRows(prev => prev.map(s => (moved.has(s.host) ? { ...s, category } : s)))
        clearSelection()
        void refreshChipsRef.current()
      }
    } catch (err) {
      toast({ title: "The sites were not moved", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" })
    } finally {
      setBulkBusy(false)
    }
  }, [selectionCount, bulkBusy, selected, allMatching, listQuery, total, load, clearSelection, toast, undoAction])

  // Puts a tag on the selection, or takes it off. Like a move, the server is told how many sites the person was shown when it is the whole list.
  const tagSelection = useCallback(async (tag: SiteTag, mode: TagPickMode) => {
    if (selectionCount === 0 || bulkBusy) return
    setBulkBusy(true)
    const hosts = Array.from(selected)
    const change = mode === "add" ? { add: [tag] } : { remove: [tag] }
    try {
      const body = allMatching ? { ...change, query: listQuery, expect: total } : { ...change, hosts }
      const json = await getJson<{ changed?: number }>("/api/lookup/tags", sendJson("POST", body))
      if (!json.success) throw new Error(json.error || "The tags were not changed")
      toast({
        title: mode === "add" ? "Tag added" : "Tag taken off",
        description: mode === "add" ? `“${tagLabel(tag)}” is on ${sitesWord(json.changed ?? 0)} now.` : `“${tagLabel(tag)}” is off ${sitesWord(json.changed ?? 0)} now.`,
      })
      if (allMatching) {
        await load()
      } else {
        const changed = new Set(hosts)
        setRows(prev => prev.map(s => (changed.has(s.host)
          ? { ...s, tags: mode === "add" ? (s.tags.includes(tag) ? s.tags : [...s.tags, tag]) : s.tags.filter(t => t !== tag) }
          : s)))
        clearSelection()
        void refreshChipsRef.current()
      }
    } catch (err) {
      toast({ title: "The tags were not changed", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" })
    } finally {
      setBulkBusy(false)
    }
  }, [selectionCount, bulkBusy, selected, allMatching, listQuery, total, load, clearSelection, toast])

  // Removing always asks first: the dialog names the site, or the number of sites.
  const requestRemove = useCallback((host: string) => setPendingRemove({ hosts: [host], matching: false }), [])
  const requestRemoveSelection = () => setPendingRemove({ hosts: Array.from(selected), matching: allMatching })

  const confirmRemove = useCallback(async () => {
    const pending = pendingRemove
    if (!pending || removing) return
    setRemoving(true)
    try {
      const body = pending.matching ? { query: listQuery, expect: total } : { hosts: pending.hosts }
      const json = await getJson<{ removed?: number }>("/api/lookup/directory", sendJson("DELETE", body))
      if (!json.success) throw new Error(json.error || "The sites were not removed")
      const removed = json.removed ?? 0
      toast({ title: removed === 1 ? "Site removed" : "Sites removed", description: `${sitesWord(removed)} taken out of the directory.` })
      setPendingRemove(null)
      if (pending.matching) {
        await load()
      } else {
        const gone = new Set(pending.hosts)
        const goneLoaded = rowsRef.current.filter(s => gone.has(s.host)).length
        setRows(prev => prev.filter(s => !gone.has(s.host)))
        // the next page starts where the rows that are gone used to be
        setNextOffset(offset => (offset === null ? null : Math.max(0, offset - goneLoaded)))
        setTotal(t => (t === null ? t : Math.max(0, t - removed)))
        setSelected(prev => {
          const next = new Set(prev)
          gone.forEach(host => next.delete(host))
          return next
        })
        void refreshChipsRef.current()
      }
    } catch (err) {
      setPendingRemove(null)
      toast({ title: "The sites were not removed", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" })
    } finally {
      setRemoving(false)
    }
  }, [pendingRemove, removing, listQuery, total, load, toast])

  const startBreakdown = useCallback(async (host: string) => {
    if (uiRef.current[host]?.breakdown === "working") return
    patchUi(host, { breakdown: "working", error: null })
    try {
      const json = await getJson<{ site?: DirectorySite }>("/api/lookup/directory/breakdown", sendJson("POST", { host }))
      if (!json.success || !json.site) throw new Error(json.error || "The split could not be worked out")
      replaceSite(json.site)
      patchUi(host, { breakdown: "idle", error: null })
    } catch (err) {
      patchUi(host, { breakdown: "failed", error: err instanceof Error ? err.message : "The split could not be worked out" })
    }
  }, [patchUi, replaceSite])

  // The paths with the most rows of a site: read when its row is opened (and by Refresh), one read at a time per site.
  const startPaths = useCallback(async (host: string) => {
    if (uiRef.current[host]?.paths === "working") return
    patchUi(host, { paths: "working", pathsError: null })
    try {
      const json = await getJson<{ site?: DirectorySite }>("/api/lookup/directory/paths", sendJson("POST", { host }))
      if (!json.success || !json.site) throw new Error(json.error || "The paths could not be read")
      replaceSite(json.site)
      patchUi(host, { paths: "idle", pathsError: null })
    } catch (err) {
      patchUi(host, { paths: "failed", pathsError: err instanceof Error ? err.message : "The paths could not be read" })
    }
  }, [patchUi, replaceSite])

  // Opening a row works out what it has none of yet (the split, the paths): the click is the demand.
  const onOpen = useCallback((host: string) => {
    const site = rowsRef.current.find(s => s.host === host)
    if (!site) return
    if (needsBreakdown(site)) void startBreakdown(host)
    if (needsPaths(site)) void startPaths(host)
  }, [startBreakdown, startPaths])

  const recount = useCallback(async (host: string) => {
    patchUi(host, { recounting: true })
    try {
      const counted = await getJson<unknown>("/api/lookup/counts", sendJson("POST", { domains: [host] }))
      if (!counted.success) throw new Error(counted.error || "Counting failed")
      const one = await getJson<Partial<DirectoryListing>>(`/api/lookup/directory?${directoryParams({ sort: null, q: "", mark: "all", host }).toString()}`)
      const site = one.sites?.[0]
      if (site) replaceSite(site)
      if (site?.breakdown) await startBreakdown(host)
      if (site?.paths) await startPaths(host)
    } catch (err) {
      toast({ title: "The recount failed", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" })
    } finally {
      patchUi(host, { recounting: false })
    }
  }, [patchUi, replaceSite, startBreakdown, startPaths, toast])

  const onSort = (key: SiteSortKey) => setSort(current => nextSiteSort(current, key))
  const filtered = applied !== "" || markFilter !== "all" || categoryFilter !== "all" || tagFilter.length > 0
  const clearFilters = () => {
    setSearch("")
    setApplied("")
    setMarkFilter("all")
    setCategoryFilter("all")
    setTagFilter([])
  }
  // What the list is narrowed by, named in the bar above it; each comes off with a click.
  const categoryTag = categoryFilterLabel(categoryFilter)
  const filterTags: FilterTagInfo[] = [
    ...(categoryTag !== null ? [{ label: categoryTag, onRemove: () => setCategoryFilter("all") }] : []),
    ...tagFilter.map(item => ({ label: tagFilterLabel(item), onRemove: () => setTagFilter(prev => prev.filter(t => t !== item)) })),
    ...(markFilter !== "all" ? [{ label: `Mark: ${MARK_FILTER_LABELS[markFilter]}`, onRemove: () => setMarkFilter("all") }] : []),
    ...(applied !== "" ? [{ label: `“${applied}”`, onRemove: () => { setSearch(""); setApplied("") } }] : []),
  ]
  const categoryCounts = categoryChips ?? emptyCategoryCounts()
  const countsReady = categoryChips !== null && rowsChips !== null && chips !== null && tagChips !== null && tagGroupChips !== null
  const pendingCount = pendingRemove === null ? 0 : pendingRemove.matching ? (total ?? 0) : pendingRemove.hosts.length

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b px-6 py-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold">
            <Library className="h-5 w-5 text-primary" />
            Site Directory
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Every site you have counted, sorted into categories.</p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground" role="status" aria-live="polite">
          {status && <span>{statusLine(status)}</span>}
          {reloadNeeded && (
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => void load()}>Reload the list</Button>
          )}
        </div>
      </div>

      <DirectoryToolbar
        search={search}
        onSearch={setSearch}
        rows={rowsFilter}
        rowsCounts={rowsChips ?? ZERO_ROWS}
        onRows={setRowsFilter}
        mark={markFilter}
        markCounts={chips ?? ZERO_CHIPS}
        onMark={setMarkFilter}
        tags={tagFilter}
        tagCounts={tagChips}
        tagGroupCounts={tagGroupChips}
        onTags={setTagFilter}
        sort={sort}
        onSort={setSort}
        disabled={!countsReady}
      />

      <div className="flex flex-1 items-start">
        <aside className={`sticky ${APP_BAR} max-h-[calc(100vh-65px)] w-60 shrink-0 self-start overflow-y-auto border-r p-3`}>
          <CategoryRail category={categoryFilter} counts={categoryCounts} disabled={categoryChips === null} onChange={setCategoryFilter} />
        </aside>

        <div ref={listBoxRef} className="min-w-0 flex-1 px-4 pb-8">
          <DirectorySelectionBar
            count={selectionCount}
            matching={allMatching}
            total={total}
            loaded={rows.length}
            canSelectAllMatching={allLoadedSelected && !allMatching && total !== null && total > rows.length}
            busy={bulkBusy}
            tags={filterTags}
            onClearTags={clearFilters}
            onSelectAllMatching={() => setAllMatching(true)}
            onClear={clearSelection}
            onMove={category => void moveSelection(category)}
            onTag={(tag, mode) => void tagSelection(tag, mode)}
            onRemove={requestRemoveSelection}
          />

          {loadError && (
            <div className="mb-3 mt-3 flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2" role="alert">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <p className="flex-1 text-xs text-amber-700 dark:text-amber-400">{loadError}</p>
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => void load()}>Retry</Button>
            </div>
          )}

          {loading && rows.length === 0 && !loadError && (
            <div role="status" aria-busy="true">
              <span className="sr-only">Loading the directory…</span>
              {Array.from({ length: 9 }, (_, i) => (
                <div key={i} aria-hidden className={`${DIRECTORY_GRID} border-b px-3 py-3.5`}>
                  <Skeleton className="h-4 w-4" />
                  <Skeleton className="h-4" style={{ width: `${40 + ((i * 37) % 45)}%` }} />
                  <Skeleton className="h-7 w-40" />
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="ml-auto h-4 w-16" />
                  <span />
                  <span />
                </div>
              ))}
            </div>
          )}

          {!loading && !loadError && rows.length === 0 && (
            <div className="py-24 text-center text-sm text-muted-foreground">
              <p>{filtered || rowsFilter !== "all" ? "No sites match." : "No sites yet. Count a list on Site Counts and every site lands here."}</p>
              {(filtered || rowsFilter !== "with") && (
                <Button size="sm" variant="outline" className="mt-3" onClick={() => { clearFilters(); setRowsFilter("with") }}>Clear filters</Button>
              )}
            </div>
          )}

          {rows.length > 0 && (
            <>
              <div className={`${DIRECTORY_GRID} sticky ${UNDER_LIST_BAR} z-10 border-b bg-background px-3 py-2 text-[11px] uppercase tracking-wider text-muted-foreground`}>
                <input
                  type="checkbox"
                  checked={allLoadedSelected}
                  ref={el => { if (el) el.indeterminate = selected.size > 0 && !allLoadedSelected }}
                  onChange={toggleAllLoaded}
                  aria-label={allLoadedSelected ? "Clear the selection" : `Select the ${sitesWord(rows.length)} loaded`}
                  className="h-4 w-4 cursor-pointer accent-[hsl(var(--primary))]"
                />
                <span>Site</span>
                <span>Category</span>
                <SortHeader label="Mark" sortKey="mark" sort={sort} onSort={onSort} className="justify-self-start text-left" />
                <SortHeader label="Rows" sortKey="count" sort={sort} onSort={onSort} className="justify-self-end text-right" />
                <span />
                <span />
              </div>

              <div>
                {rows.map(site => (
                  <DirectoryRowItem
                    key={site.host}
                    site={site}
                    mark={marksSnap.marks[site.host] ?? null}
                    selected={allMatching || selected.has(site.host)}
                    ui={uiByHost[site.host] ?? IDLE_UI}
                    onSelect={onSelect}
                    onMarkChange={onMarkChange}
                    onCategoryChange={onCategoryChange}
                    onTagsChange={onTagsChange}
                    onRemove={requestRemove}
                    onOpen={onOpen}
                    onBreakdown={startBreakdown}
                    onPaths={startPaths}
                    onRecount={recount}
                  />
                ))}
              </div>

              <div ref={sentinelRef} aria-hidden="true" className="h-px" />
              <ListFooterLine
                kind={footerKind}
                rows={rows.length}
                error={moreError}
                onLoadMore={loadMore}
                onStop={() => moreAbortRef.current?.abort()}
                noun="sites"
                endLabel="end of the directory"
                slowHint=""
              />
            </>
          )}
        </div>
      </div>

      <DirectoryRemoveDialog
        open={pendingRemove !== null}
        host={pendingRemove !== null && !pendingRemove.matching && pendingRemove.hosts.length === 1 ? pendingRemove.hosts[0] : null}
        count={pendingCount}
        busy={removing}
        onConfirm={() => void confirmRemove()}
        onCancel={() => setPendingRemove(null)}
      />
    </div>
  )
}
