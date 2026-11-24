/**
 * Internal password lookup API (the Linked Logins page)
 * POST /api/lookup/password
 *
 * Session-authenticated endpoint (same JWT auth as the dashboard). The body, the checks and the answer are those of POST /api/v1/lookup/password and
 * live in lib/login-association-answer.ts. The password is read from the body only: it is never logged, never echoed and never put in a URL.
 */

import { NextRequest, NextResponse } from "next/server"
import { validateRequest } from "@/lib/auth"
import { answerPasswordLookup, INVALID_JSON } from "@/lib/login-association-answer"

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

  const reply = await answerPasswordLookup(body)
  return NextResponse.json(reply.json, { status: reply.status })
}
