/**
 * Password lookup API v1
 * POST /api/v1/lookup/password   { "password": "...", "type": "email", "limit": 100, "domain": "example.com",
 *                                   "imported_after": "2026-10-05T14:37:00Z", "imported_before": "2026-10-06T00:00:00Z" }
 *
 * The logins that use exactly this password (case-sensitive), one row per login with how many sites and which (up to 5) it was seen on. "type" is
 * email (default), username, phone or any; "domain" narrows to one site. A POST body, not a query string, so the password stays out of URLs and access logs;
 * it is never logged or returned. The scan reads at most 100,000 matching rows: a more common password answers from the first rows in domain order and says
 * "partial": true (narrow it with "domain"). An exact match is pruned by the bloom filter on password, so a rare password answers in well under a second.
 * imported_after (exclusive) / imported_before (inclusive), both optional, UTC (lib/imported-range.ts): only the rows added in that window count; the answer
 * repeats the effective window.
 *
 * The checks and the answer are in lib/login-association-answer.ts, shared with the Linked Logins page's session route (POST /api/lookup/password).
 */

import { NextRequest, NextResponse } from 'next/server'
import { withApiKeyAuth, addRateLimitHeaders, logApiRequest } from '@/lib/api-key-auth'
import { answerPasswordLookup, INVALID_JSON } from '@/lib/login-association-answer'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const authResult = await withApiKeyAuth(request, ['admin', 'analyst'])
  if (!authResult.success) {
    return NextResponse.json({ success: false, error: authResult.error }, { status: authResult.status || 401 })
  }

  await logApiRequest(authResult.apiKey!, request, 'v1/lookup/password')

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(INVALID_JSON.json, { status: INVALID_JSON.status })
  }

  const reply = await answerPasswordLookup(body)
  const response = NextResponse.json(reply.json, { status: reply.status })
  return reply.status === 200 ? addRateLimitHeaders(response, authResult.rateLimit) : response
}
