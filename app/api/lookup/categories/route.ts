/**
 * Internal Site Categories API (the Site Directory page)
 * PUT  /api/lookup/categories   body { host: string, category: <a category> | null }
 *                               -> { success, host, category }       the category as stored after the change (null: none)
 * POST /api/lookup/categories   body { category: <a category> | null, hosts: string[] }   (at most 2,000)
 *                               or { category, query: { q?, rows?, mark?, category? }, expect: number }
 *                               -> { success, changed, category }    the sites named, or every site the query matches if exactly `expect` sites match; else 409
 *
 * Session-authenticated (the same auth as /api/lookup/marks): any signed-in user, admin or analyst. A category is kept under the host the counts name, is
 * shared by everyone who signs in, and is not on /api/v1: an API key has no person to attribute it to. The checks, the SQL and the answers are in
 * lib/site-categories.ts (one site) and lib/site-directory.ts (a whole list, which owns the list's filters).
 */

import { NextRequest, NextResponse } from "next/server"
import { validateRequest } from "@/lib/auth"
import { answerCategoryChange } from "@/lib/site-categories"
import { answerCategoryBulk } from "@/lib/site-directory"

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

  const reply = answerCategoryChange(parsed.body, user.email ?? user.username)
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

  const reply = answerCategoryBulk(parsed.body, user.email ?? user.username)
  return NextResponse.json(reply.json, { status: reply.status })
}
