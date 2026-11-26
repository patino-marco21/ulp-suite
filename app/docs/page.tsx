"use client"

import { useState, useEffect, useRef, useCallback } from "react"
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Copy, BookOpen, Key, Search, Upload, Database, Shield, Clock, Zap, CheckCircle2, AlertCircle, ArrowRight, BarChart3, ChevronLeft, ChevronRight } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import Link from "next/link"

export default function DocsPage() {
  const { toast } = useToast()
  const [activeSection, setActiveSection] = useState("search-credentials")
  const [baseUrl, setBaseUrl] = useState("")

  useEffect(() => {
    // Auto-detect domain from current URL
    if (typeof window !== 'undefined') {
      setBaseUrl(window.location.origin)
    }
  }, [])

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text)
    toast({
      title: "Copied",
      description: "Code copied to clipboard"
    })
  }

  // Syntax highlighted code block component
  const CodeBlock = ({ code, language = "bash" }: { code: string; language?: string }) => {
    const highlightCode = (code: string, lang: string) => {
      if (lang === "json") {
        return code
          .replace(/"([^"]+)":/g, '<span class="text-purple-400">"$1"</span>:')
          .replace(/: "([^"]*)"/g, ': <span class="text-emerald-400">"$1"</span>')
          .replace(/: (\d+)/g, ': <span class="text-amber-400">$1</span>')
          .replace(/: (true|false|null)/g, ': <span class="text-blue-400">$1</span>')
          .replace(/\/\/.*$/gm, '<span class="text-muted-foreground">$&</span>')
      }
      if (lang === "bash") {
        return code
          .replace(/^(curl)/gm, '<span class="text-emerald-400">$1</span>')
          .replace(/(-X\s+)(GET|POST|PUT|DELETE|PATCH)/g, '$1<span class="text-amber-400">$2</span>')
          .replace(/(-H\s+)("[^"]*")/g, '$1<span class="text-blue-400">$2</span>')
          .replace(/(-d\s+)('[^']*')/g, '$1<span class="text-purple-400">$2</span>')
          .replace(/(-F\s+)("[^"]*")/g, '$1<span class="text-purple-400">$2</span>')
          .replace(/(https?:\/\/[^\s"'\\]+)/g, '<span class="text-cyan-400">$1</span>')
      }
      return code
    }

    return (
      <div className="relative group">
        <pre className="bg-zinc-950 border border-border/50 p-4 rounded-lg text-sm overflow-x-auto font-mono">
          <code 
            className={`language-${language}`}
            dangerouslySetInnerHTML={{ __html: highlightCode(code, language) }}
          />
        </pre>
        <Button
          size="icon"
          variant="ghost"
          className="absolute top-2 right-2 h-8 w-8 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-muted"
          onClick={() => copyToClipboard(code)}
        >
          <Copy className="h-4 w-4" />
        </Button>
      </div>
    )
  }

  // Parameter table component
  const ParameterTable = ({ params }: { params: Array<{ name: string; type: string; required: boolean; description: string; default?: string }> }) => (
    <div className="rounded-lg border border-border/50 overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow className="border-border/50 bg-muted/20 hover:bg-muted/20">
            <TableHead className="text-muted-foreground font-semibold">Parameter</TableHead>
            <TableHead className="text-muted-foreground font-semibold">Type</TableHead>
            <TableHead className="text-muted-foreground font-semibold">Required</TableHead>
            <TableHead className="text-muted-foreground font-semibold">Description</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {params.map((param) => (
            <TableRow key={param.name} className="border-border/50">
              <TableCell>
                <code className="text-sm font-mono text-foreground bg-muted/30 px-1.5 py-0.5 rounded">{param.name}</code>
              </TableCell>
              <TableCell>
                <span className="text-sm text-blue-400">{param.type}</span>
              </TableCell>
              <TableCell>
                {param.required ? (
                  <Badge className="bg-red-500/10 text-red-400 border-red-500/30 text-xs">Required</Badge>
                ) : (
                  <Badge variant="outline" className="text-muted-foreground text-xs">Optional</Badge>
                )}
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">
                {param.description}
                {param.default && (
                  <span className="block text-xs mt-1">Default: <code className="bg-muted/30 px-1 rounded">{param.default}</code></span>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )

  const sections = [
    { id: "search-credentials", label: "Search Credentials", icon: Search, method: "GET" },
    { id: "search-domain", label: "Search Domain", icon: Search, method: "GET" },
    { id: "lookup", label: "Lookup", icon: Database, method: "GET" },
    { id: "batch-lookup", label: "Batch Lookup", icon: Database, method: "POST" },
    { id: "site-counts", label: "Site Counts", icon: BarChart3, method: "POST" },
    { id: "associate", label: "Associate", icon: Search, method: "POST" },
    { id: "password-lookup", label: "Password Lookup", icon: Key, method: "POST" },
    { id: "summary", label: "Summary", icon: BarChart3, method: "GET" },
    { id: "upload", label: "Upload", icon: Upload, method: "POST" },
    { id: "api-keys", label: "API Keys", icon: Key, method: "CRUD" },
    { id: "check-portal", label: "Check Portal", icon: Shield, method: "GET" },
  ]

  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

  const checkScrollability = useCallback(() => {
    const el = scrollContainerRef.current
    if (!el) return
    setCanScrollLeft(el.scrollLeft > 0)
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1)
  }, [])

  useEffect(() => {
    checkScrollability()
    const el = scrollContainerRef.current
    if (!el) return
    el.addEventListener("scroll", checkScrollability)
    const resizeObserver = new ResizeObserver(checkScrollability)
    resizeObserver.observe(el)
    return () => {
      el.removeEventListener("scroll", checkScrollability)
      resizeObserver.disconnect()
    }
  }, [checkScrollability])

  const scroll = (direction: "left" | "right") => {
    const el = scrollContainerRef.current
    if (!el) return
    el.scrollBy({ left: direction === "left" ? -200 : 200, behavior: "smooth" })
  }

  return (
    <main className="flex-1 p-6 bg-background">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
              <div className="p-2 rounded-xl bg-primary/10">
                <BookOpen className="h-7 w-7 text-primary" />
              </div>
              API Documentation
            </h1>
            <p className="text-muted-foreground mt-2">
              Complete reference for the ULP Suite REST API v1
            </p>
          </div>
          <Link href="/api-keys">
            <Button className="bg-primary hover:bg-primary/90 text-primary-foreground">
              <Key className="mr-2 h-4 w-4" />
              Manage API Keys
            </Button>
          </Link>
        </div>

        {/* Base Info Cards */}
        <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
          <Card className="glass-card border-border/50">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-emerald-500/10">
                  <Shield className="h-5 w-5 text-emerald-500" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Authentication</p>
                  <code className="text-sm font-mono text-foreground">X-API-Key</code>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="glass-card border-border/50">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-blue-500/10">
                  <Database className="h-5 w-5 text-blue-400" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Format</p>
                  <p className="text-sm font-medium text-foreground">JSON</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="glass-card border-border/50">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-purple-500/10">
                  <Zap className="h-5 w-5 text-purple-400" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Base URL</p>
                  <code className="text-sm font-mono text-foreground">/api/v1</code>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="glass-card border-border/50">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-amber-500/10">
                  <Clock className="h-5 w-5 text-amber-400" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Rate Limit</p>
                  <p className="text-sm font-medium text-foreground">Per API Key</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Navigation */}
        <Card className="glass-card border-border/50">
          <CardContent className="p-3">
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                className={`h-8 w-8 shrink-0 transition-opacity ${canScrollLeft ? "opacity-100" : "opacity-0 pointer-events-none"}`}
                onClick={() => scroll("left")}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <div
                ref={scrollContainerRef}
                className="flex gap-2 overflow-x-auto scrollbar-hide"
                style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
              >
              {sections.map((section) => {
                const isActive = activeSection === section.id
                return (
                  <Button 
                    key={section.id}
                    variant={isActive ? "default" : "outline"} 
                    size="sm"
                    onClick={() => setActiveSection(section.id)}
                    className={`shrink-0 ${isActive ? "bg-primary text-primary-foreground" : "glass-card border-border/50"}`}
                  >
                    <section.icon className="h-4 w-4 mr-2" />
                    {section.label}
                    <Badge 
                      variant="outline" 
                      className={`ml-2 text-xs ${
                        isActive 
                          ? "bg-white/20 text-white border-white/30"
                          : section.method === "GET" 
                            ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/30" 
                            : section.method === "POST" 
                              ? "bg-blue-500/10 text-blue-400 border-blue-500/30" 
                              : "bg-purple-500/10 text-purple-400 border-purple-500/30"
                      }`}
                    >
                      {section.method}
                    </Badge>
                  </Button>
                )
              })}
              </div>
              <Button
                variant="ghost"
                size="icon"
                className={`h-8 w-8 shrink-0 transition-opacity ${canScrollRight ? "opacity-100" : "opacity-0 pointer-events-none"}`}
                onClick={() => scroll("right")}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Search Credentials Section */}
        {activeSection === "search-credentials" && (
          <div className="space-y-6">
            <Card className="glass-card border-border/50">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Badge className="bg-blue-500/10 text-blue-400 border-blue-500/30 font-mono">GET</Badge>
                  <code className="text-lg font-mono text-foreground">/api/v1/search/credentials</code>
                </div>
                <CardDescription className="text-muted-foreground mt-2">
                  Search credentials by email, username, or password. Returns paginated results with device information.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Parameters */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    Query Parameters
                  </h4>
                  <ParameterTable params={[
                    { name: "q", type: "string", required: true, description: "The search query (email, username, or password)" },
                    { name: "page", type: "number", required: false, description: "Page number for pagination", default: "1" },
                    { name: "limit", type: "number", required: false, description: "Number of results per page (max 1000)", default: "100" },
                    { name: "cursor", type: "string", required: false, description: "Keyset pagination token from a previous response's next_cursor (recommended for deep paging)" },
                    { name: "imported_after", type: "string", required: false, description: "Only rows imported after this UTC instant (exclusive). A date (2026-10-05, the whole day), a date-time (2026-10-05 14:37:00, read as UTC) or ISO-8601 with an offset (2026-10-05T14:37:00-05:00). Anything else is a 400. The response echoes the effective window." },
                    { name: "imported_before", type: "string", required: false, description: "Only rows imported up to and including this UTC instant (inclusive); same forms. Poll without gaps or overlap by passing the previous response's imported_before as the next imported_after." },
                  ]} />
                </div>

                {/* Example Request */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Example Request</h4>
                  <CodeBlock code={`curl -G "${baseUrl}/api/v1/search/credentials" \\
  -H "X-API-Key: bv_your_api_key" \\
  --data-urlencode "q=john@example.com" \\
  --data-urlencode "page=1" \\
  --data-urlencode "limit=50"`} />
                </div>

                {/* Response */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Success Response
                    <Badge variant="outline" className="text-xs">200 OK</Badge>
                  </h4>
                  <CodeBlock 
                    language="json"
                    code={`{
  "success": true,
  "data": {
    "credentials": [
      {
        "deviceId": "device_123",
        "deviceName": "WIN-ABC123",
        "url": "https://example.com/login",
        "domain": "example.com",
        "username": "john@example.com",
        "passwordMasked": "p********d",
        "browser": "Chrome",
        "country": "US",
        "uploadDate": "2024-01-15T10:30:00Z",
        "hostInfo": {
          "os": "Windows 10 Pro",
          "ipAddress": "203.0.113.45",
          "machineUsername": "john",
          "cpu": "Intel Core i7-10700",
          "ram": "16 GB",
          "gpu": "NVIDIA GeForce RTX 3060",
          "hwid": "ABCD-1234-EFGH-5678",
          "antivirus": "Windows Defender",
          "stealerType": "RedLine",
          "logDate": "2024-01-15"
        }
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 50,
      "total": 150,
      "totalPages": 3,
      "hasMore": true
    }
  },
  "meta": {
    "query": "john@example.com",
    "type": "email",
    "searchedAt": "2024-01-15T10:30:00Z"
  }
}`}
                  />
                </div>

                {/* Error Response */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 text-red-400" />
                    Error Response
                    <Badge variant="outline" className="text-xs">4xx/5xx</Badge>
                  </h4>
                  <CodeBlock 
                    language="json"
                    code={`{
  "success": false,
  "error": "Invalid or missing API key",
  "code": "INVALID_API_KEY"
}`}
                  />
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Search Domain Section */}
        {activeSection === "search-domain" && (
          <div className="space-y-6">
            <Card className="glass-card border-border/50">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Badge className="bg-blue-500/10 text-blue-400 border-blue-500/30 font-mono">GET</Badge>
                  <code className="text-lg font-mono text-foreground">/api/v1/search/domain</code>
                </div>
                <CardDescription className="text-muted-foreground mt-2">
                  Search all credentials for a specific domain. Optionally includes subdomains.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Parameters */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Query Parameters</h4>
                  <ParameterTable params={[
                    { name: "domain", type: "string", required: true, description: "The domain to search for (e.g., example.com)" },
                    { name: "page", type: "number", required: false, description: "Page number for pagination", default: "1" },
                    { name: "limit", type: "number", required: false, description: "Number of results per page (max 1000)", default: "100" },
                    { name: "imported_after", type: "string", required: false, description: "Only rows imported after this UTC instant (exclusive). A date (2026-10-05, the whole day), a date-time (2026-10-05 14:37:00, read as UTC) or ISO-8601 with an offset (2026-10-05T14:37:00-05:00). Anything else is a 400. The response echoes the effective window." },
                    { name: "imported_before", type: "string", required: false, description: "Only rows imported up to and including this UTC instant (inclusive); same forms. Poll without gaps or overlap by passing the previous response's imported_before as the next imported_after." },
                  ]} />
                </div>

                {/* Example Request */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Example Request</h4>
                  <CodeBlock code={`curl -G "${baseUrl}/api/v1/search/domain" \\
  -H "X-API-Key: bv_your_api_key" \\
  --data-urlencode "domain=example.com" \\
  --data-urlencode "page=1" \\
  --data-urlencode "limit=50"`} />
                </div>

                {/* Response */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Success Response
                    <Badge variant="outline" className="text-xs">200 OK</Badge>
                  </h4>
                  <CodeBlock 
                    language="json"
                    code={`{
  "success": true,
  "data": {
    "domain": "example.com",
    "credentials": [
      {
        "deviceId": "device_456",
        "deviceName": "DESKTOP-XYZ",
        "url": "https://login.example.com",
        "subdomain": "login.example.com",
        "username": "admin@example.com",
        "passwordMasked": "a********n",
        "browser": "Firefox",
        "country": "DE",
        "uploadDate": "2024-01-15T10:30:00Z",
        "hostInfo": {
          "os": "Windows 11",
          "ipAddress": "198.51.100.22",
          "machineUsername": "admin",
          "cpu": "AMD Ryzen 9 5900X",
          "ram": "32 GB",
          "gpu": "AMD Radeon RX 6800",
          "hwid": "WXYZ-9876-ABCD-5432",
          "antivirus": "Norton",
          "stealerType": "Lumma",
          "logDate": "2024-01-14"
        }
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 50,
      "total": 75,
      "totalPages": 2,
      "hasMore": true
    },
    "summary": {
      "totalCredentials": 75,
      "uniqueDevices": 12,
      "subdomains": [
        { "domain": "login.example.com", "count": 45 },
        { "domain": "mail.example.com", "count": 30 }
      ]
    }
  },
  "meta": {
    "searchedDomain": "example.com",
    "includeSubdomains": true,
    "searchedAt": "2024-01-15T10:30:00Z"
  }
}`}
                  />
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Lookup Section */}
        {activeSection === "lookup" && (
          <div className="space-y-6">
            <Card className="glass-card border-border/50">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Badge className="bg-emerald-500/10 text-emerald-500 border-emerald-500/30 font-mono">GET</Badge>
                  <code className="text-lg font-mono text-foreground">/api/v1/lookup</code>
                </div>
                <CardDescription className="text-muted-foreground mt-2">
                  Quick lookup to check if an email or domain exists. Returns the newest matching rows (up to 100, no passwords). An email matches in any letter case; each returned row shows the login as stored. A domain is an exact match on the host: a URL, a www. host, host:port or padded text is reduced to the bare host that is stored, as in the batch lookup, and the response carries searched_as when the host looked up differs from what you sent.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Parameters */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Query Parameters</h4>
                  <ParameterTable params={[
                    { name: "email", type: "string", required: false, description: "Email address to lookup (use this OR domain)" },
                    { name: "domain", type: "string", required: false, description: "Domain to look up (use this OR email). An exact match on the host. A URL, a www. host, host:port or padded text is reduced to the bare host that is stored (https://www.Example.com/login?x=1 is looked up as example.com). domain in the response is what you sent (trimmed, lower case); searched_as is the host looked up, present only when it differs." },
                    { name: "imported_after", type: "string", required: false, description: "Only rows imported after this UTC instant (exclusive). A date (2026-10-05, the whole day), a date-time (2026-10-05 14:37:00, read as UTC) or ISO-8601 with an offset (2026-10-05T14:37:00-05:00). Anything else is a 400. The response echoes the effective window." },
                    { name: "imported_before", type: "string", required: false, description: "Only rows imported up to and including this UTC instant (inclusive); same forms. Poll without gaps or overlap by passing the previous response's imported_before as the next imported_after." },
                  ]} />
                  <p className="text-sm text-amber-500 mt-3 flex items-center gap-2">
                    <AlertCircle className="h-4 w-4" />
                    Either <code className="bg-muted/50 px-1 rounded">email</code> or <code className="bg-muted/50 px-1 rounded">domain</code> must be provided, but not both.
                  </p>
                </div>

                {/* Example Request - Email */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Example Request (Email Lookup)</h4>
                  <CodeBlock code={`curl "${baseUrl}/api/v1/lookup?email=john@example.com" \\
  -H "X-API-Key: bv_your_api_key"`} />
                </div>

                {/* Example Request - Domain */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Example Request (Domain Lookup)</h4>
                  <CodeBlock code={`curl "${baseUrl}/api/v1/lookup?domain=example.com" \\
  -H "X-API-Key: bv_your_api_key"`} />
                </div>

                {/* Response */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Success Response
                    <Badge variant="outline" className="text-xs">200 OK</Badge>
                  </h4>
                  <CodeBlock
                    language="json"
                    code={`{
  "success": true,
  "found": true,
  "domain": "example.com",
  "count": 2,
  "results": [
    {
      "url": "https://example.com/login",
      "email": "john@example.com",
      "domain": "example.com",
      "source_file": "dump_2024.txt",
      "imported_at": "2024-03-15 09:22:00"
    }
    // ... up to 100 rows, newest first
  ]
}`}
                  />
                  <p className="text-sm text-muted-foreground mt-3">
                    An email lookup answers with <code className="bg-muted/50 px-1 rounded">email</code> in place of <code className="bg-muted/50 px-1 rounded">domain</code>.
                    Sent as <code className="bg-muted/50 px-1 rounded">https://www.Example.com/login</code>, the domain lookup above answers with{" "}
                    <code className="bg-muted/50 px-1 rounded">&quot;domain&quot;: &quot;https://www.example.com/login&quot;</code> and{" "}
                    <code className="bg-muted/50 px-1 rounded">&quot;searched_as&quot;: &quot;example.com&quot;</code>.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Summary Section */}
        {activeSection === "associate" && (
          <div className="space-y-6">
            <Card className="glass-card border-border/50">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Badge className="bg-blue-500/10 text-blue-400 border-blue-500/30 font-mono">POST</Badge>
                  <code className="text-lg font-mono text-foreground">/api/v1/lookup/associate</code>
                </div>
                <CardDescription className="text-muted-foreground mt-2">
                  Which other logins belong to the same account as a login: an e-mail address for a username, or the reverse. A ULP line never pairs the two, so the link is inferred
                  from the account&apos;s own password (on the site the login is known from, and anywhere else); a handle or a likeness of names counts for nothing. Every candidate has a confidence
                  (high, medium or low) and the evidence behind it: the sites it uses a password of the login on, against how many different people use that password (<code>overlap</code>). These are heuristics, not proof. The Linked Logins page (<code>/linked</code>) runs this lookup and the password lookup in the app, with no key.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">JSON Body</h4>
                  <ParameterTable params={[
                    { name: "login", type: "string", required: true, description: "The username, e-mail address or phone number to look up. Send one login, or use items for several." },
                    { name: "items", type: "object[]", required: false, description: "Up to 10 objects with the fields below, instead of a single login. Each login takes a few seconds; three are probed at a time." },
                    { name: "site", type: "string", required: false, description: "The site the login is known from, e.g. example.com. The password the login has THERE identifies the person, so it makes the answer much stronger." },
                    { name: "password", type: "string", required: false, description: "A password the account is known to use. Probed for reuse; with site it pins the account. Never logged or returned." },
                    { name: "want", type: "string", required: false, description: "email (default), username or phone: the kind of login to look for. username with an e-mail login answers 'which handle goes with this address'." },
                    { name: "variants", type: "boolean", required: false, description: "true: also look for changed forms of the login's passwords (the same word set apart by a symbol or alone, in a word two people or fewer build passwords on; at most two passwords). Found logins are low, count in overlap.variants and never raise a level. About 1 to 3 s more a login, so it is off unless asked for." },
                    { name: "imported_after", type: "string", required: false, description: "Given once at the top of the body (a single login or items): only rows imported after this UTC instant (exclusive) can produce a candidate, so the answer is 'what is new since'. A date (2026-10-05, the whole day), a date-time (2026-10-05 14:37:00, read as UTC) or ISO-8601 with an offset (2026-10-05T14:37:00-05:00). The login's own rows are always read from the whole table, because they identify the account. Anything else is a 400. The response echoes the effective window." },
                    { name: "imported_before", type: "string", required: false, description: "Only rows imported up to and including this UTC instant (inclusive); same forms." },
                  ]} />
                </div>
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Example Request</h4>
                  <CodeBlock code={`curl -X POST "${baseUrl}/api/v1/lookup/associate" \\
  -H "X-API-Key: bv_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{"items":[{"login":"somehandle","site":"example.com"}]}'`} />
                </div>
                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Success Response
                    <Badge variant="outline" className="text-xs">200 OK</Badge>
                  </h4>
                  <CodeBlock
                    language="json"
                    code={`{
  "success": true,
  "count": 1,
  "results": [
    {
      "login": "somehandle",
      "want": "email",
      "anchored": true,        // pinned to the given site, so reuse on other sites counts
      "too_common": false,     // true: the handle matches too many rows to attribute to one person
      "held_low": 0,           // entries held at low only because the login is on more than 5 sites and no site or password pinned it (they would be medium or high)
      "common_passwords": 0,   // passwords of the login that 300 or more logins use: they tell nothing and were left out
      "rare_handle": false,    // true: the name is 12 characters or more and one or two addresses carry it, so it is one person and the many-sites rule did not hold its links at low
      "login_sites": ["example.com", "other.org"],
      "candidates_total": 1,
      "candidates": [
        {
          "login": "someone@mail.example",
          "confidence": "medium",
          "evidence": "same password as the username on example.com (2 logins share it)",
          "overlap": { "sites": 3, "passwords": 1, "sharers": 2, "people": 1, "variants": 0 },   // what it has in common with the login: the numbers the confidence is made of
          "reason": "A password only 1 person uses, on 3 sites; high needs 10 sites or two of the login's passwords.",   // the level in those numbers
          "aliases": ["someone@other.example"]                        // the same person written another way, listed here instead of apart (only when there are any)
        }
      ],
      "errors": []             // steps that failed or were skipped, by kind, e.g. "reuse: timed out"
    }
  ]
}`}
                  />
                </div>
                <div className="grid gap-2">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    A rare handle answers in 0.5 to 2.5 s; a very common one (john) can take 15 s and a single letter 30 s, and is marked too_common
                  </div>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Each login has a 40 s budget; a step that did not run says so in errors
                  </div>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <AlertCircle className="h-4 w-4 text-amber-500" />
                    Confidence comes from the evidence only, the sites a candidate uses a password of the login on against how many different people use that password: high is 10 or more sites (or two of the login&apos;s passwords) with a password two people or fewer use, or on twice as many sites as people use it; medium is 3 or more sites with as many sites as people, or a password two people or fewer use; low is a weak hint (a few sites on a password that many people use, or only the same handle, which never raises a level and may be another person). Two exceptions are measured: a name of 12 characters or more that one or two addresses carry is one person, so the many-sites rule does not hold its links at low (<code>rare_handle</code>) and a weak password link on the address that carries it is medium, never higher; and, when asked for with <code>variants</code>, a login that only uses a changed form of the login&apos;s password (the same word set apart by a symbol, a word two people or fewer build passwords on) is listed as low with a note (<code>overlap.variants</code>), never above the level its exact passwords give
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {activeSection === "password-lookup" && (
          <div className="space-y-6">
            <Card className="glass-card border-border/50">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Badge className="bg-blue-500/10 text-blue-400 border-blue-500/30 font-mono">POST</Badge>
                  <code className="text-lg font-mono text-foreground">/api/v1/lookup/password</code>
                </div>
                <CardDescription className="text-muted-foreground mt-2">
                  The logins that use exactly this password (case-sensitive), one row per login with how many sites it was seen on and which. The password goes in the POST body,
                  so it stays out of URLs and access logs; it is never logged and never returned.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">JSON Body</h4>
                  <ParameterTable params={[
                    { name: "password", type: "string", required: true, description: "The exact password to look for (up to 256 characters)." },
                    { name: "type", type: "string", required: false, description: "email (default), username, phone or any: which kind of login to return." },
                    { name: "limit", type: "integer", required: false, description: "Logins to return, 1 to 1000 (default 100). has_more says whether there are more." },
                    { name: "domain", type: "string", required: false, description: "Only logins seen on this site. Narrows a very common password." },
                    { name: "imported_after", type: "string", required: false, description: "Only rows imported after this UTC instant (exclusive). A date (2026-10-05, the whole day), a date-time (2026-10-05 14:37:00, read as UTC) or ISO-8601 with an offset (2026-10-05T14:37:00-05:00). Anything else is a 400. The response echoes the effective window." },
                    { name: "imported_before", type: "string", required: false, description: "Only rows imported up to and including this UTC instant (inclusive); same forms." },
                  ]} />
                </div>
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Example Request</h4>
                  <CodeBlock code={`curl -X POST "${baseUrl}/api/v1/lookup/password" \\
  -H "X-API-Key: bv_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{"password":"the password","type":"email","limit":50}'`} />
                </div>
                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Success Response
                    <Badge variant="outline" className="text-xs">200 OK</Badge>
                  </h4>
                  <CodeBlock
                    language="json"
                    code={`{
  "success": true,
  "count": 2,
  "has_more": false,
  "partial": false,        // true: a very common password; only the first 100,000 matching rows were read
  "results": [
    { "login": "someone@mail.example", "login_type": "email", "sites": 3, "domains": ["a.example", "b.example", "c.example"], "rows": 4 },
    { "login": "other@mail.example", "login_type": "email", "sites": 1, "domains": ["a.example"], "rows": 1 }
  ]
}`}
                  />
                </div>
                <div className="grid gap-2">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    A rare password answers in about a second (a few seconds on a cold cache)
                  </div>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <AlertCircle className="h-4 w-4 text-amber-500" />
                    A very common password reads at most 100,000 rows and says partial; 408 means it timed out: add domain
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {activeSection === "summary" && (
          <div className="space-y-6">
            <Card className="glass-card border-border/50">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Badge className="bg-emerald-500/10 text-emerald-500 border-emerald-500/30 font-mono">GET</Badge>
                  <code className="text-lg font-mono text-foreground">/api/v1/summary</code>
                </div>
                <CardDescription className="text-muted-foreground mt-2">
                  Returns table-wide totals and the top 20 domains by credential volume. The figures are computed in the background at most every 10 minutes (see <code>as_of</code>), and <code>unique_domains</code> and <code>unique_emails</code> are estimates (within about 1-2%). Useful for integrations and reporting.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Query parameters */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Query Parameters (optional)</h4>
                  <ParameterTable params={[
                    { name: "imported_after", type: "string", required: false, description: "Summarise only the rows imported after this UTC instant (exclusive): credentials (exact), unique_domains and unique_emails (estimates), the files imported in the window (sources) and its top 20 domains. A date (2026-10-05, the whole day), a date-time (2026-10-05 14:37:00, read as UTC) or ISO-8601 with an offset. Computed on request and kept for 2 minutes (10 once the window is closed). A window the size of the table can time out (408): narrow it." },
                    { name: "imported_before", type: "string", required: false, description: "Close the window: rows imported up to and including this UTC instant (inclusive). Needs imported_after: an upper bound alone is the whole table up to a date and is a 400. The response echoes the effective window." },
                  ]} />
                </div>

                {/* Example Request */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Example Request</h4>
                  <CodeBlock code={`curl "${baseUrl}/api/v1/summary" \\
  -H "X-API-Key: bv_your_api_key"

# what the last day added
curl "${baseUrl}/api/v1/summary?imported_after=2026-10-17T16:00:00Z" \\
  -H "X-API-Key: bv_your_api_key"`} />
                </div>

                {/* Response */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Success Response
                    <Badge variant="outline" className="text-xs">200 OK</Badge>
                  </h4>
                  <CodeBlock
                    language="json"
                    code={`{
  "success": true,
  "stats": {
    "credentials": 48200000,
    "unique_domains": 182000,
    "unique_emails": 15400000,
    "sources": 127
  },
  "top_domains": [
    { "domain": "gmail.com",   "count": 9200000 },
    { "domain": "yahoo.com",   "count": 3100000 },
    { "domain": "hotmail.com", "count": 2800000 }
    // ... up to 20 domains
  ],
  "as_of": "2026-10-01T00:00:00.000Z",
  "stale": false,
  "approximate": ["unique_domains", "unique_emails"]
}`}
                  />
                </div>

                {/* Data Included */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Data Included</h4>
                  <div className="grid gap-2">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      Total credential count, unique domains, unique emails, and source file count
                    </div>
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      Top 20 domains by credential volume
                    </div>
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      <code>as_of</code> is when the figures were computed; <code>stale</code> is true once they are older than 10 minutes and a refresh is running
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Batch Lookup Section */}
        {activeSection === "batch-lookup" && (
          <div className="space-y-6">
            <Card className="glass-card border-border/50">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Badge className="bg-blue-500/10 text-blue-400 border-blue-500/30 font-mono">POST</Badge>
                  <code className="text-lg font-mono text-foreground">/api/v1/lookup/batch</code>
                </div>
                <CardDescription className="text-muted-foreground mt-2">
                  Submit up to 100 email and/or domain queries in a single API call. Returns a results map keyed by the string you sent. Each email lookup is an exact match that ignores ASCII letter case, narrowed by the text and bloom-filter skip indexes (100 addresses take about 3 s); each domain lookup is an exact match on the bare host. What you send is cleaned to what is stored before it is compared, and a result carries searched_as when that differs from what you sent.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Body Parameters */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">JSON Body</h4>
                  <ParameterTable params={[
                    { name: "emails", type: "string[]", required: false, description: "Array of email addresses to look up (exact match, any letter case). Padding, <address>, \"address\", mailto:address and address:password are reduced to the address. Max 100 total queries." },
                    { name: "domains", type: "string[]", required: false, description: "Array of domains to look up (exact match on the host). A URL, a www. host, host:port or padded text is reduced to the bare host that is stored (https://www.Example.com/login?x=1 is looked up as example.com). Max 100 total queries." },
                    { name: "imported_after", type: "string", required: false, description: "Only rows imported after this UTC instant (exclusive). A date (2026-10-05, the whole day), a date-time (2026-10-05 14:37:00, read as UTC) or ISO-8601 with an offset (2026-10-05T14:37:00-05:00). Anything else is a 400. The response echoes the effective window." },
                    { name: "imported_before", type: "string", required: false, description: "Only rows imported up to and including this UTC instant (inclusive); same forms. Poll without gaps or overlap by passing the previous response's imported_before as the next imported_after." },
                  ]} />
                </div>

                {/* Example Request */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Example Request</h4>
                  <CodeBlock code={`curl -X POST "${baseUrl}/api/v1/lookup/batch" \\
  -H "X-API-Key: bv_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{"emails":["alice@example.com","bob@test.org"],"domains":["github.com"]}'`} />
                </div>

                {/* Response */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Success Response
                    <Badge variant="outline" className="text-xs">200 OK</Badge>
                  </h4>
                  <CodeBlock
                    language="json"
                    code={`{
  "success": true,
  "queried": 3,
  "found": 2,
  "results": {
    "alice@example.com": {
      "found": true,
      "count": 3,
      "results": [
        {
          "email": "alice@example.com",
          "url": "https://example.com/login",
          "domain": "example.com",
          "source_file": "dump_2024.txt",
          "breach_name": "Example2024",
          "imported_at": "2024-03-15 09:22:00"
        }
        // ... up to 50 results per query
      ]
    },
    "bob@test.org": { "found": false, "count": 0, "results": [] },
    "github.com": {
      "found": true,
      "count": 50,
      "results": [ /* ... */ ]
    }
  }
}`}
                  />
                </div>

                {/* Notes */}
                <div className="grid gap-2">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Maximum 100 total queries per request (emails + domains combined)
                  </div>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Results capped at 50 rows per individual query
                  </div>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Email addresses match in any letter case (rows come back as stored)
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Site Counts Section */}
        {activeSection === "site-counts" && (
          <div className="space-y-6">
            <Card className="glass-card border-border/50">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Badge className="bg-blue-500/10 text-blue-400 border-blue-500/30 font-mono">POST</Badge>
                  <code className="text-lg font-mono text-foreground">/api/v1/lookup/counts</code>
                </div>
                <CardDescription className="text-muted-foreground mt-2">
                  How many rows each of up to 100 sites has, without the rows (a lookup caps what it returns, so it cannot say how many there are). A site is the host you send and every subdomain of it, reported separately. A list of 100 takes about 2 s. The same counts are on the Site Counts page, which takes a pasted or uploaded list. Every site counted here, by the page or by this route, is also kept in the Site Directory page for everyone who signs in (a count with an imported window adds the site but leaves its all-time numbers alone).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Body Parameters */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">JSON Body</h4>
                  <ParameterTable params={[
                    { name: "domains", type: "string[]", required: true, description: "The sites to count. A URL, a www. host, host:port, a *.host wildcard or padded text is reduced to the bare host that is stored (https://www.Example.com/login?x=1 is counted as example.com); a path is ignored. Max 100." },
                    { name: "imported_after", type: "string", required: false, description: "Only rows imported after this UTC instant (exclusive). A date (2026-10-05, the whole day), a date-time (2026-10-05 14:37:00, read as UTC) or ISO-8601 with an offset (2026-10-05T14:37:00-05:00). Anything else is a 400. The response echoes the effective window." },
                    { name: "imported_before", type: "string", required: false, description: "Only rows imported up to and including this UTC instant (inclusive); same forms." },
                  ]} />
                </div>

                {/* Example Request */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Example Request</h4>
                  <CodeBlock code={`curl -X POST "${baseUrl}/api/v1/lookup/counts" \\
  -H "X-API-Key: bv_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{"domains":["https://www.example.com/login","quiet.example.org","localhost"]}'`} />
                </div>

                {/* Response */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Success Response
                    <Badge variant="outline" className="text-xs">200 OK</Badge>
                  </h4>
                  <CodeBlock
                    language="json"
                    code={`{
  "success": true,
  "queried": 3,
  "found": 1,
  "subdomains_counted": true,
  "results": {
    "https://www.example.com/login": {
      "host": "example.com",
      "found": true,
      "count": 1520,
      "host_count": 20,
      "subdomain_count": 1500,
      "subdomains": 3,
      "top_subdomains": [
        { "domain": "login.example.com", "count": 1200 },
        { "domain": "app.example.com", "count": 280 },
        { "domain": "api.example.com", "count": 20 }
      ],
      "searched_as": "example.com"
    },
    "quiet.example.org": {
      "host": "quiet.example.org", "found": false, "count": 0,
      "host_count": 0, "subdomain_count": 0, "subdomains": 0, "top_subdomains": []
    },
    "localhost": {
      "host": "", "found": false, "count": null, "host_count": null,
      "subdomain_count": null, "subdomains": null, "top_subdomains": [],
      "error": "not a site address"
    }
  }
}`}
                  />
                </div>

                {/* Notes */}
                <div className="grid gap-2">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    count = host_count (the host and its www. spelling) + subdomain_count; top_subdomains lists up to 10, the ones with the most rows first
                  </div>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Rows are counted, not distinct logins: a login seen in two files is two rows
                  </div>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    An entry that is not a site, or a site too broad to count in the time allowed, has an error and null numbers, never a 0
                  </div>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    subdomains_counted: false means only each host could be counted (the index that finds subdomains was being rebuilt); subdomain numbers are then null
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Upload Section */}
        {activeSection === "upload" && (
          <div className="space-y-6">
            {/* Admin Warning */}
            <Card className="glass-card border-amber-500/20">
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-amber-500/10">
                    <Shield className="h-5 w-5 text-amber-500" />
                  </div>
                  <p className="text-sm text-amber-500">
                    <strong>Admin Role Required:</strong> Only API keys with admin role can access upload endpoints.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="glass-card border-border/50">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Badge className="bg-blue-500/10 text-blue-400 border-blue-500/30 font-mono">POST</Badge>
                  <code className="text-lg font-mono text-foreground">/api/v1/upload</code>
                </div>
                <CardDescription className="text-muted-foreground mt-2">
                  Upload a credential file (.txt only; archives and .csv are refused). The file is processed synchronously and returns import statistics when complete. Admin API key required.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Parameters */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Query Parameters</h4>
                  <ParameterTable params={[
                    { name: "filename", type: "string", required: true, description: "Original filename, which must end in .txt (anything else is refused with a 400), and which is used for breach-name matching. The request body is the raw file bytes." },
                  ]} />
                </div>

                {/* Example Request */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Example Request</h4>
                  <CodeBlock code={`curl -X POST "${baseUrl}/api/v1/upload?filename=credentials.txt" \\
  -H "X-API-Key: bv_admin_api_key" \\
  -T credentials.txt`} />
                </div>

                {/* Response */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Success Response
                    <Badge variant="outline" className="text-xs">200 OK</Badge>
                  </h4>
                  <CodeBlock
                    language="json"
                    code={`{
  "success": true,
  "imported": 12480,
  "known": 32750,
  "inFileDuplicates": 0,
  "skipped": 4770,
  "errors": 0,
  "filename": "credentials.txt"
}`}
                  />
                  <p className="text-sm text-muted-foreground mt-3">
                    <code className="text-xs bg-muted px-1 rounded">imported</code> counts NEW rows only.{" "}
                    <code className="text-xs bg-muted px-1 rounded">known</code> is how many distinct credentials of the file the database
                    already held, and <code className="text-xs bg-muted px-1 rounded">inFileDuplicates</code> how many rows repeated an
                    earlier row of the same file.
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* Upload form data note */}
            <Card className="glass-card border-border/50">
              <CardContent className="p-4">
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-lg bg-blue-500/10 shrink-0">
                    <Zap className="h-4 w-4 text-blue-400" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-foreground">Supported file formats</p>
                    <p className="text-sm text-muted-foreground">
                      The upload endpoint accepts plain <code className="text-xs bg-muted px-1 rounded">.txt</code> files only: archives
                      (<code className="text-xs bg-muted px-1 rounded">.zip</code>, <code className="text-xs bg-muted px-1 rounded">.rar</code>,{" "}
                      <code className="text-xs bg-muted px-1 rounded">.7z</code>) and <code className="text-xs bg-muted px-1 rounded">.csv</code> are refused.
                      Breach tagging, duplicate detection, and domain extraction happen automatically at ingest time.
                    </p>
                    <p className="text-sm text-muted-foreground mt-1">
                      To preview how a file will parse without storing anything, use the{" "}
                      <code className="text-xs bg-muted px-1 rounded">POST /api/admin/parse-sample</code> diagnostic endpoint
                      (admin only, plain-text body, max 10,000 lines).
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* API Keys Section */}
        {activeSection === "api-keys" && (
          <div className="space-y-6">
            {/* List API Keys */}
            <Card className="glass-card border-border/50">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Badge className="bg-emerald-500/10 text-emerald-500 border-emerald-500/30 font-mono">GET</Badge>
                    <code className="text-lg font-mono text-foreground">/api/v1/api-keys</code>
                  </div>
                  <Link href="/api-keys">
                    <Button variant="outline" size="sm" className="glass-card border-border/50">
                      <ArrowRight className="h-4 w-4 mr-2" />
                      Manage Keys
                    </Button>
                  </Link>
                </div>
                <CardDescription className="text-muted-foreground mt-2">
                  List all API keys. Analysts see only their own keys, admins see all keys.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Example Request</h4>
                  <CodeBlock code={`curl "${baseUrl}/api/v1/api-keys" \\
  -H "X-API-Key: bv_your_api_key"`} />
                </div>

                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Success Response
                    <Badge variant="outline" className="text-xs">200 OK</Badge>
                  </h4>
                  <CodeBlock 
                    language="json"
                    code={`{
  "success": true,
  "data": {
    "apiKeys": [
      {
        "id": 1,
        "name": "My Integration",
        "keyPrefix": "bv_abc123",
        "role": "analyst",
        "rateLimit": 100,
        "rateLimitWindow": 60,
        "isActive": true,
        "expiresAt": null,
        "lastUsedAt": "2024-01-20T15:30:00Z",
        "createdAt": "2024-01-01T10:00:00Z"
      }
    ]
  }
}`}
                  />
                </div>
              </CardContent>
            </Card>

            {/* Create API Key */}
            <Card className="glass-card border-border/50">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Badge className="bg-blue-500/10 text-blue-400 border-blue-500/30 font-mono">POST</Badge>
                  <code className="text-lg font-mono text-foreground">/api/v1/api-keys</code>
                </div>
                <CardDescription className="text-muted-foreground mt-2">
                  Create a new API key. The full key is only returned once.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Parameters */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Request Body Parameters</h4>
                  <ParameterTable params={[
                    { name: "name", type: "string", required: true, description: "A descriptive name for the API key" },
                    { name: "role", type: "string", required: false, description: "Key role: analyst or admin", default: "analyst" },
                    { name: "rateLimit", type: "number", required: false, description: "Max requests per window", default: "100" },
                    { name: "rateLimitWindow", type: "number", required: false, description: "Time window in seconds", default: "60" },
                  ]} />
                </div>

                {/* Example Request */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Example Request</h4>
                  <CodeBlock code={`curl -X POST "${baseUrl}/api/v1/api-keys" \\
  -H "X-API-Key: bv_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{"name": "My Integration", "role": "analyst", "rateLimit": 100, "rateLimitWindow": 60}'`} />
                </div>

                {/* Response */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Success Response
                    <Badge variant="outline" className="text-xs">201 Created</Badge>
                  </h4>
                  <CodeBlock 
                    language="json"
                    code={`{
  "success": true,
  "message": "API key created successfully. Save this key - it will not be shown again!",
  "data": {
    "apiKey": "bv_newkeyhere123456789012345678",
    "keyInfo": {
      "id": 123,
      "name": "My Integration",
      "keyPrefix": "bv_newkey",
      "role": "analyst",
      "rateLimit": 100,
      "rateLimitWindow": 60
    }
  }
}`}
                  />
                  <div className="mt-3 p-3 rounded-lg bg-amber-500/5 border border-amber-500/20">
                    <p className="text-sm text-amber-500 flex items-center gap-2">
                      <AlertCircle className="h-4 w-4" />
                      The full API key is only shown once. Store it securely.
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Delete API Key */}
            <Card className="glass-card border-border/50">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Badge className="bg-red-500/10 text-red-400 border-red-500/30 font-mono">DELETE</Badge>
                  <code className="text-lg font-mono text-foreground">/api/v1/api-keys/:id</code>
                </div>
                <CardDescription className="text-muted-foreground mt-2">
                  Delete an API key. This action cannot be undone.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Parameters */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Path Parameters</h4>
                  <ParameterTable params={[
                    { name: "id", type: "number", required: true, description: "The ID of the API key to delete" },
                  ]} />
                </div>

                {/* Example Request */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Example Request</h4>
                  <CodeBlock code={`curl -X DELETE "${baseUrl}/api/v1/api-keys/123" \\
  -H "X-API-Key: bv_your_api_key"`} />
                </div>

                {/* Response */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Success Response
                    <Badge variant="outline" className="text-xs">200 OK</Badge>
                  </h4>
                  <CodeBlock 
                    language="json"
                    code={`{
  "success": true,
  "message": "API key deleted successfully"
}`}
                  />
                </div>
              </CardContent>
            </Card>

            {/* Toggle API Key Status */}
            <Card className="glass-card border-border/50">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Badge className="bg-orange-500/10 text-orange-400 border-orange-500/30 font-mono">PATCH</Badge>
                  <code className="text-lg font-mono text-foreground">/api/v1/api-keys/:id</code>
                </div>
                <CardDescription className="text-muted-foreground mt-2">
                  Update API key status (activate/deactivate).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Parameters */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Path Parameters</h4>
                  <ParameterTable params={[
                    { name: "id", type: "number", required: true, description: "The ID of the API key to update" },
                  ]} />
                </div>

                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Request Body Parameters</h4>
                  <ParameterTable params={[
                    { name: "isActive", type: "boolean", required: true, description: "Set to true to activate, false to deactivate" },
                  ]} />
                </div>

                {/* Example Request */}
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Example Request</h4>
                  <CodeBlock code={`curl -X PATCH "${baseUrl}/api/v1/api-keys/123" \\
  -H "X-API-Key: bv_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{"isActive": false}'`} />
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* ── Check Portal ── */}
        {activeSection === "check-portal" && (
          <div className="space-y-6" id="check-portal">
            <Card className="glass-card border-border/50">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Badge className="bg-emerald-500/10 text-emerald-400 border-emerald-500/30 font-mono">GET</Badge>
                  <code className="text-lg font-mono text-foreground">/api/check</code>
                  <Badge variant="outline" className="text-xs text-green-500 border-green-500/40">No API key required</Badge>
                </div>
                <CardDescription className="text-muted-foreground mt-2">
                  Self-service email breach check. Returns breach names only — <strong>passwords are never exposed</strong>.
                  Designed for end-user self-lookup (HIBP-style). Rate-limited per IP and per email address.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Query Parameters</h4>
                  <ParameterTable params={[
                    { name: "email", type: "string", required: true, description: "The email address to check. Must be a valid email containing @." },
                  ]} />
                </div>

                <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-4 space-y-1">
                  <p className="text-sm font-medium text-amber-400 flex items-center gap-2">
                    <Clock className="h-4 w-4" />Rate Limits
                  </p>
                  <ul className="text-sm text-muted-foreground space-y-1 ml-6 list-disc">
                    <li>10 requests per IP per minute</li>
                    <li>50 lookups per email address per hour (prevents enumeration of a specific target)</li>
                    <li>Returns <code className="bg-muted/30 px-1 rounded">429</code> with <code className="bg-muted/30 px-1 rounded">Retry-After</code> header when exceeded</li>
                  </ul>
                </div>

                <div>
                  <h4 className="font-semibold mb-3 text-foreground">Example Request</h4>
                  <CodeBlock code={`curl "${baseUrl}/api/check?email=alice%40example.com"`} />
                </div>

                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Found Response
                    <Badge variant="outline" className="text-xs">200 OK</Badge>
                  </h4>
                  <CodeBlock language="json" code={`{
  "success": true,
  "email": "alice@example.com",
  "found": true,
  "breach_count": 2,
  "breaches": [
    {
      "name": "ExampleBreach2024",
      "domains": ["example.com", "shop.example.com"],
      "first_seen": "2024-03-15T00:00:00Z"
    },
    {
      "name": "ComboList2023",
      "domains": ["example.com"],
      "first_seen": "2023-11-01T00:00:00Z"
    }
  ]
}`} />
                </div>

                <div>
                  <h4 className="font-semibold mb-3 text-foreground flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Clean Response
                    <Badge variant="outline" className="text-xs">200 OK</Badge>
                  </h4>
                  <CodeBlock language="json" code={`{
  "success": true,
  "email": "clean@example.com",
  "found": false,
  "breach_count": 0,
  "breaches": []
}`} />
                </div>

                <div className="rounded-lg border border-border/50 bg-muted/10 p-4 space-y-2">
                  <p className="text-sm font-medium text-foreground">Security notes</p>
                  <ul className="text-sm text-muted-foreground space-y-1 ml-4 list-disc">
                    <li>Passwords are <strong>never</strong> returned by this endpoint — breach names and domains only</li>
                    <li>Responses carry <code className="bg-muted/30 px-1 rounded">Cache-Control: private, no-store</code></li>
                    <li>A browser-friendly UI is available at <Link href="/check" className="text-primary hover:underline">/check</Link></li>
                  </ul>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </main>
  )
}
