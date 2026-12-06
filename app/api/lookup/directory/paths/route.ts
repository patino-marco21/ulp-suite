/**
 * Internal Site Directory paths API
 * POST /api/lookup/directory/paths   body { host }  -> { success, site }   the site as the list sends it, with its paths
 *
 * Reads the paths with the most rows of one site (its host and every subdomain), stores them, and answers. Called when a directory row with no paths is
 * opened, and by Refresh. Session-authenticated, any signed-in user; it shares the split's limit of two heavy reads at once in the app. The query, the limits
 * and the answers are in lib/site-directory-paths.ts.
 */

import { NextRequest, NextResponse } from "next/server"
import { validateRequest } from "@/lib/auth"
import { answerPaths } from "@/lib/site-directory-paths"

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
    return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 })
  }

  const reply = await answerPaths(body)
  return NextResponse.json(reply.json, { status: reply.status })
}
