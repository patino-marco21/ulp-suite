"use client"

import { useCallback, useRef, useState } from "react"
import { IDLE_UI, type RowUi } from "@/components/site-directory-detail"
import type { SiteCategory } from "@/lib/site-categories-input"
import { directoryParams, type DirectoryListing, type DirectorySite } from "@/lib/site-directory-input"

/**
 * What the Site Counts page adds to an opened row: the site's category, the paths with the most rows and the split of its logins by type, the same as the
 * Site Directory's opened row (design: docs/superpowers/specs/2026-12-06-site-counts-paths-and-split-design.md). Counting a site puts it in the directory, and the
 * directory keeps its paths and its split, so opening a row first reads what is kept (a read of SQLite) and works out only what is missing: the click is the
 * demand, and a site read once is read for both pages.
 */

/** Where the kept record of a site is: being read, read, failed to read, or not in the directory (removed from it after the count). */
export type StoredState = "loading" | "ready" | "failed" | "missing"

export interface SiteExtras {
  siteOf: (host: string) => DirectorySite | null
  uiOf: (host: string) => RowUi
  storedOf: (host: string) => StoredState
  /** Called when a row is opened: reads the kept record, then works out the paths and the split the record has none of. */
  open: (host: string) => void
  readPaths: (host: string) => void
  readSplit: (host: string) => void
  setCategory: (host: string, category: SiteCategory | null) => void
}

const SESSION_EXPIRED = "Your session has expired. Sign in again, then count again."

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

/**
 * What a kept record has none of and is not being worked out already. It goes by the record itself, not by its count: the count of a site counted over an
 * imported window is not stored, and a site the row shows rows for is one that has some.
 */
export function partsToRead(site: Pick<DirectorySite, "paths" | "breakdown">, ui: Pick<RowUi, "paths" | "breakdown">): { paths: boolean; split: boolean } {
  return { paths: site.paths === null && ui.paths !== "working", split: site.breakdown === null && ui.breakdown !== "working" }
}

const message = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback)

/** `onError` is told when a category was not saved (the page shows it as a toast); the reads show their own failure in the row. */
export function useSiteExtras(onError: (title: string, description: string) => void): SiteExtras {
  const [sites, setSites] = useState<Record<string, DirectorySite>>({})
  const [uis, setUis] = useState<Record<string, RowUi>>({})
  const [stored, setStored] = useState<Record<string, StoredState>>({})
  // The latest of each, for the handlers: two reads finishing together must not each start from an old copy.
  const sitesRef = useRef(sites)
  const uisRef = useRef(uis)
  const storedRef = useRef(stored)

  const putSite = useCallback((site: DirectorySite) => {
    sitesRef.current = { ...sitesRef.current, [site.host]: site }
    setSites(sitesRef.current)
  }, [])
  const patchUi = useCallback((host: string, patch: Partial<RowUi>) => {
    uisRef.current = { ...uisRef.current, [host]: { ...(uisRef.current[host] ?? IDLE_UI), ...patch } }
    setUis(uisRef.current)
  }, [])
  const putStored = useCallback((host: string, state: StoredState) => {
    storedRef.current = { ...storedRef.current, [host]: state }
    setStored(storedRef.current)
  }, [])

  const readSplit = useCallback(async (host: string) => {
    if (uisRef.current[host]?.breakdown === "working") return
    patchUi(host, { breakdown: "working", error: null })
    try {
      const json = await getJson<{ site?: DirectorySite }>("/api/lookup/directory/breakdown", sendJson("POST", { host }))
      if (!json.success || !json.site) throw new Error(json.error || "The split could not be worked out")
      putSite(json.site)
      patchUi(host, { breakdown: "idle", error: null })
    } catch (err) {
      patchUi(host, { breakdown: "failed", error: message(err, "The split could not be worked out") })
    }
  }, [patchUi, putSite])

  const readPaths = useCallback(async (host: string) => {
    if (uisRef.current[host]?.paths === "working") return
    patchUi(host, { paths: "working", pathsError: null })
    try {
      const json = await getJson<{ site?: DirectorySite }>("/api/lookup/directory/paths", sendJson("POST", { host }))
      if (!json.success || !json.site) throw new Error(json.error || "The paths could not be read")
      putSite(json.site)
      patchUi(host, { paths: "idle", pathsError: null })
    } catch (err) {
      patchUi(host, { paths: "failed", pathsError: message(err, "The paths could not be read") })
    }
  }, [patchUi, putSite])

  // What the kept record has none of is worked out; a read that failed is tried again on the next opening, the same as in the directory.
  const fillIn = useCallback((site: DirectorySite) => {
    const todo = partsToRead(site, uisRef.current[site.host] ?? IDLE_UI)
    if (todo.paths) void readPaths(site.host)
    if (todo.split) void readSplit(site.host)
  }, [readPaths, readSplit])

  const open = useCallback(async (host: string) => {
    const known = sitesRef.current[host]
    if (known) {
      fillIn(known)
      return
    }
    if (storedRef.current[host] === "loading") return
    putStored(host, "loading")
    try {
      const json = await getJson<Partial<DirectoryListing>>(`/api/lookup/directory?${directoryParams({ sort: null, q: "", mark: "all", host }).toString()}`)
      if (!json.success) throw new Error(json.error || "The site could not be read")
      const site = json.sites?.[0]
      if (!site) {
        putStored(host, "missing")
        return
      }
      putSite(site)
      putStored(host, "ready")
      fillIn(site)
    } catch {
      putStored(host, "failed")
    }
  }, [fillIn, putSite, putStored])

  const setCategory = useCallback(async (host: string, category: SiteCategory | null) => {
    const before = sitesRef.current[host]
    if (!before || before.category === category) return
    putSite({ ...before, category })
    try {
      const json = await getJson<unknown>("/api/lookup/categories", sendJson("PUT", { host, category }))
      if (!json.success) throw new Error(json.error || "The category was not saved")
    } catch (err) {
      putSite({ ...(sitesRef.current[host] ?? before), category: before.category })
      onError("The category was not saved", message(err, "Unknown error"))
    }
  }, [onError, putSite])

  return {
    siteOf: host => sites[host] ?? null,
    uiOf: host => uis[host] ?? IDLE_UI,
    storedOf: host => stored[host] ?? (sites[host] ? "ready" : "loading"),
    open: host => { void open(host) },
    readPaths: host => { void readPaths(host) },
    readSplit: host => { void readSplit(host) },
    setCategory: (host, category) => { void setCategory(host, category) },
  }
}
