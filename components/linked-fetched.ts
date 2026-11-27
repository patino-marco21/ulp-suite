"use client"

import { useEffect, useState } from "react"
import type { Load } from "@/components/linked-overview-hooks"

const JSON_HEADERS = { "Content-Type": "application/json" }

/** POST a body and read the answer as one Load; a 408 says what it means. */
export function useFetched<T>(url: string, body: unknown, key: string, timedOut: string): Load<T> {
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
