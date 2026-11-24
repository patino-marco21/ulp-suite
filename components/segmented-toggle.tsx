"use client"

interface SegmentedToggleProps<T extends string> {
  value: T
  options: ReadonlyArray<{ value: T; label: string }>
  onChange: (next: T) => void
  /** What the group chooses, for screen readers. */
  label: string
  disabled?: boolean
}

export function SegmentedToggle<T extends string>({ value, options, onChange, label, disabled }: SegmentedToggleProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="flex items-center gap-1 p-0.5 bg-muted rounded-md">
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          className={`flex-1 text-xs py-1.5 rounded transition-colors disabled:opacity-50 ${
            value === option.value ? "bg-background shadow-sm font-medium" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
