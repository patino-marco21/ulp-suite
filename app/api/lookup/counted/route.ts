/**
 * Internal counted-group API (the overview of the Linked Logins page)
 * POST /api/lookup/counted   { "login": "alice_w" }   or   { "password": "..." }
 *
 * Session-authenticated endpoint (same JWT auth as the dashboard). What the table holds for one login (rows, sites, passwords, first and last imported) or
 * one password (logins, sites, rows, top sites), counted and never inferred: lib/login-counted.ts, answered by lib/login-association-answer.ts. All-time; a
 * login with 500 or more (site, password) groups answers `capped: true` and its numbers are lower bounds. A password is read from the body only: it is never
 * logged, never echoed and never put in a URL.
 */

import { NextRequest, NextResponse } from "next/server"
import { validateRequest } from "@/lib/auth"
import { answerCounted, INVALID_JSON } from "@/lib/login-association-answer"

export const dynamic = "force-dynamic"

export async function POST(request: NextRequest) {
  const user = await validateRequest(request)
  if (!user) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(INVALID_JSON.json, { status: INVALID_JSON.status })
  }

  const reply = await answerCounted(body)
  return NextResponse.json(reply.json, { status: reply.status })
}
