"use client"

/** One label/value tile, shared by the overview and the password summary. With `onClick` it is a button: the number opens what it counts. */
export function Stat({ label, value, onClick, title }: { label: string; value: string; onClick?: () => void; title?: string }) {
  const body = (
    <>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 whitespace-nowrap text-base font-semibold tabular-nums">{value}</div>
    </>
  )
  if (!onClick) return <div className="rounded-lg border px-3 py-2">{body}</div>
  return (
    <button type="button" onClick={onClick} title={title} className="rounded-lg border px-3 py-2 text-left transition-colors hover:border-foreground/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
      {body}
    </button>
  )
}
