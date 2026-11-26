"use client"

import { useEffect, useMemo, useState } from "react"
import { loginKey, type AssociateResultJson, type CountedLoginJson } from "@/lib/linked-input"
import { addedSites } from "@/lib/linked-reuse"
import type { SiteMark } from "@/lib/site-marks-input"

export type Load<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T }

const JSON_HEADERS = { "Content-Type": "application/json" }

/** The linked logins whose sites are looked up: the medium and high ones, strongest first, at most this many (each is one counted request). */
export const ADDED_SITES_MAX_LOGINS = 5

/**
 * What the links add to what is known about the login: for each medium or high linked login, the sites it has that the login does not. The login's own
 * sites are the ones the association read plus the top sites of the counted group, so nothing is said until both are in. `total` is the number of
 * different added sites once every linked login has answered (null before that); a login whose count failed adds nothing and does not hold the rest up.
 */
export function useAddedSites(linked: Load<AssociateResultJson>, counted: Load<CountedLoginJson>): { added: Record<string, string[]>; total: number | null } {
  const [counts, setCounts] = useState<Record<string, CountedLoginJson | null>>({})
  const picks = useMemo(
    () => (linked.status === "ready" ? linked.data.candidates.filter(c => c.confidence !== "low").slice(0, ADDED_SITES_MAX_LOGINS).map(c => c.login) : []),
    [linked],
  )

  useEffect(() => {
    setCounts({})
    if (picks.length === 0) return
    const controller = new AbortController()
    for (const login of picks) {
      const key = loginKey(login)
      fetch("/api/lookup/counted", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ login }), signal: controller.signal })
        .then(async res => {
          const json = await res.json()
          setCounts(prev => ({ ...prev, [key]: res.ok && json.success ? (json as CountedLoginJson) : null }))
        })
        .catch(() => {
          if (!controller.signal.aborted) setCounts(prev => ({ ...prev, [key]: null }))
        })
    }
    return () => controller.abort()
  }, [picks])

  const mine = useMemo(
    () => (counted.status === "ready" && linked.status === "ready" ? [...linked.data.login_sites, ...counted.data.top_sites.map(s => s.domain)] : null),
    [counted, linked],
  )
  return useMemo(() => {
    const added: Record<string, string[]> = {}
    if (!mine) return { added, total: null }
    for (const login of picks) {
      const c = counts[loginKey(login)]
      if (c) added[loginKey(login)] = addedSites(mine, c.top_sites.map(s => s.domain))
    }
    const settled = picks.every(login => loginKey(login) in counts)
    return { added, total: settled ? new Set(Object.values(added).flat().map(loginKey)).size : null }
  }, [mine, picks, counts])
}

/** The marks of some sites (done, skip, to look at) as the Site Counts page keeps them, read-only here. A failure only means no marks are shown. */
export function useSiteMarks(hosts: string[]): Record<string, SiteMark> {
  const [marks, setMarks] = useState<Record<string, SiteMark>>({})
  const key = hosts.join("\n")
  const list = useMemo(() => (key === "" ? [] : key.split("\n")), [key])

  useEffect(() => {
    if (list.length === 0) {
      setMarks({})
      return
    }
    const controller = new AbortController()
    fetch("/api/lookup/marks", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ hosts: list }), signal: controller.signal })
      .then(res => res.json())
      .then(json => {
        if (json?.success && json.marks) setMarks(json.marks as Record<string, SiteMark>)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [list])

  return marks
}
