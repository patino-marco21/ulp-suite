"use client"

/** One label/value tile, shared by the overview and the password summary. With `onClick` it is a button: the number opens what it counts. */
export function Stat({ label, value, onClick, title }: { label: string; value: string; onClick?: () => void; title?: string }) {
  const body = (
    <>
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="text-sm font-medium tabular-nums">{value}</div>
    </>
  )
  if (!onClick) return <div className="rounded-md border px-3 py-2">{body}</div>
  return (
    <button type="button" onClick={onClick} title={title} className="rounded-md border px-3 py-2 text-left transition-colors hover:border-foreground/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
      {body}
    </button>
  )
}
