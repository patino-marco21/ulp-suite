/**
 * Internal rows API (what a click opens on the Linked Logins page)
 * POST /api/lookup/rows   { "login": "alice_w", "site"?: "example.com", "password"?: "...", "limit"?: 100 }
 *
 * Session-authenticated endpoint (same JWT auth as the dashboard). The stored rows of one login, optionally on one site and with one password, newest first
 * (lib/login-rows.ts). All-time. A password is read from the body only: it is never logged and never put in a URL.
 */

import { NextRequest, NextResponse } from "next/server"
import { validateRequest } from "@/lib/auth"
import { INVALID_JSON } from "@/lib/login-association-answer"
import { answerRows } from "@/lib/login-rows"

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

  const reply = await answerRows(body)
  return NextResponse.json(reply.json, { status: reply.status })
}
