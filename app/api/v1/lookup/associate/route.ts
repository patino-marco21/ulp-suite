/**
 * Login association API v1
 * POST /api/v1/lookup/associate   { "login": "name", "site": "example.com", "password": "...", "want": "email" }
 *                                 { "items": [ { "login": ... }, ... ] }     (up to 10 logins)
 *   optional, once at the top of either form: "imported_after" / "imported_before" (UTC; exclusive / inclusive; lib/imported-range.ts)
 *
 * Which other logins (e-mail by default, or username / phone with "want") belong to the same account as a login: the account's own password, on the
 * site the login is known from (optional "site") and anywhere else, is the identity; the handle alone is weak evidence. Every candidate comes with
 * a confidence (high / medium / low) and the evidence behind it. Heuristics, not proof. Design, signals and measurements:
 * docs/superpowers/specs/2026-10-18-login-association-design.md and lib/login-association.ts. A login takes a few seconds; up to three are probed at once.
 * With a window, a candidate qualifies only when a row that produced it was added in the window; the login's own rows and its anchor are always read from
 * the whole table, and the answer repeats the effective window.
 *
 * The checks and the answer are in lib/login-association-answer.ts, shared with the Linked Logins page's session route (POST /api/lookup/associate).
 */

import { NextRequest, NextResponse } from 'next/server'
import { withApiKeyAuth, addRateLimitHeaders, logApiRequest } from '@/lib/api-key-auth'
import { answerAssociate, INVALID_JSON } from '@/lib/login-association-answer'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const authResult = await withApiKeyAuth(request, ['admin', 'analyst'])
  if (!authResult.success) {
    return NextResponse.json({ success: false, error: authResult.error }, { status: authResult.status || 401 })
  }

  await logApiRequest(authResult.apiKey!, request, 'v1/lookup/associate')

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(INVALID_JSON.json, { status: INVALID_JSON.status })
  }

  const reply = await answerAssociate(body)
  const response = NextResponse.json(reply.json, { status: reply.status })
  return reply.status === 200 ? addRateLimitHeaders(response, authResult.rateLimit) : response
}
