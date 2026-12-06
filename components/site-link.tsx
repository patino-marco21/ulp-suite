"use client"

import { ArrowUpRight } from "lucide-react"
import { pageUrl, siteUrl } from "@/lib/site-url"

interface SiteLinkProps {
  /** The host the counts name (never what was pasted: see lib/site-url.ts). The arrow opens the site's front page. */
  host?: string
  /**
   * A path (`host/path`) or a URL as a table stores it, instead of a host: the arrow opens that page. The link is built again from checked parts (lib/site-url.ts,
   * pageUrl), and there is no arrow when the address is not an ordinary one. Give `host` or `address`, not both.
   */
  address?: string
  /** Words next to the arrow, for a place with room (the mark editor's header). Without it the link is the arrow alone. */
  label?: string
}

/**
 * The arrow beside a domain, a path or a URL: opens the site's front page (a host) or that page (an address) in another tab. A real link, so middle-click,
 * copy-link and Enter work; the opened site is not told which app it came from. Nothing at all for what is not a plain host or an ordinary address.
 */
export function SiteLink({ host, address, label }: SiteLinkProps) {
  const shown = (address ?? host ?? "").trim()
  const href = address !== undefined ? pageUrl(address) : siteUrl(host ?? "")
  if (href === null) return null
  const name = `Open ${shown} in a new tab`
  return (
    // The row it sits in opens its detail on a click: the arrow is not a click on the row.
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
      aria-label={name}
      title={name}
      onClick={event => event.stopPropagation()}
      className="inline-flex h-5 shrink-0 items-center gap-0.5 rounded px-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {label}
      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
    </a>
  )
}
