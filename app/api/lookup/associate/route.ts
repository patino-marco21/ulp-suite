/**
 * Internal login association API (the Linked Logins page)
 * POST /api/lookup/associate
 *
 * Session-authenticated endpoint (same JWT auth as the dashboard). The body, the checks and the answer are those of POST /api/v1/lookup/associate and
 * live in lib/login-association-answer.ts: { login, site?, password?, want? } or { items: [...] } (up to 10), imported_after / imported_before at the top.
 */

import { NextRequest, NextResponse } from "next/server"
import { validateRequest } from "@/lib/auth"
import { answerAssociate, INVALID_JSON } from "@/lib/login-association-answer"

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

  const reply = await answerAssociate(body)
  return NextResponse.json(reply.json, { status: reply.status })
}
