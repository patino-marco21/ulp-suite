/**
 * Internal Site Tags API (the Site Directory page)
 * PUT  /api/lookup/tags   body { host: string, add?: <tags>, remove?: <tags> }
 *                         -> { success, host, tags }          the tags the site has after the change
 * POST /api/lookup/tags   body { add?: <tags>, remove?: <tags>, hosts: string[] }   (at most 2,000)
 *                         or { add?, remove?, query: { q?, rows?, mark?, category?, tags? }, expect: number }
 *                         -> { success, changed, add, remove } the sites named, or every site the query matches if exactly `expect` sites match; else 409
 *
 * Session-authenticated (the same auth as /api/lookup/categories): any signed-in user, admin or analyst. A tag is kept under the host the counts name, is
 * shared by everyone who signs in, and is not on /api/v1: an API key has no person to attribute it to. The checks, the SQL and the answers are in
 * lib/site-tags.ts (one site) and lib/site-tags-bulk.ts (many sites, or a whole list).
 */

import { NextRequest, NextResponse } from "next/server"
import { validateRequest } from "@/lib/auth"
import { answerTagChange } from "@/lib/site-tags"
import { answerTagBulk } from "@/lib/site-tags-bulk"

export const dynamic = "force-dynamic"

async function readJson(request: NextRequest): Promise<{ ok: true; body: unknown } | { ok: false }> {
  try {
    return { ok: true, body: await request.json() }
  } catch {
    return { ok: false }
  }
}

export async function PUT(request: NextRequest) {
  const user = await validateRequest(request)
  if (!user) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const parsed = await readJson(request)
  if (!parsed.ok) {
    return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 })
  }

  const reply = answerTagChange(parsed.body, user.email ?? user.username)
  return NextResponse.json(reply.json, { status: reply.status })
}

export async function POST(request: NextRequest) {
  const user = await validateRequest(request)
  if (!user) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
  }

  const parsed = await readJson(request)
  if (!parsed.ok) {
    return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 })
  }

  const reply = answerTagBulk(parsed.body, user.email ?? user.username)
  return NextResponse.json(reply.json, { status: reply.status })
}
