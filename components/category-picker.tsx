"use client"

import { forwardRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react"
import { Check, ChevronDown } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  NO_CATEGORY_LABEL, SITE_CATEGORIES, SITE_CATEGORY_GROUPS, categoryLabel, filterGroup, type SiteCategory, type SiteCategoryGroup,
} from "@/lib/site-categories-input"

/** The dot that says which group a category is in, wherever a category is shown. The word is always beside it: colour is never the only signal. */
export const GROUP_DOT: Record<SiteCategoryGroup, string> = {
  crypto: "bg-amber-500",
  not_crypto: "bg-sky-500",
}

export function CategoryDot({ category, className = "" }: { category: SiteCategory | null; className?: string }) {
  const group = category === null ? null : filterGroup(category)
  return (
    <span
      aria-hidden
      className={`h-2 w-2 shrink-0 rounded-full ${group ? GROUP_DOT[group] : "border border-dashed border-muted-foreground/70"} ${className}`}
    />
  )
}

interface CategoryMenuProps {
  /** The category the thing is in now: it gets a tick. */
  value: SiteCategory | null | undefined
  /** Called with the category chosen, or null for "take the category off". */
  onPick: (category: SiteCategory | null) => void
  /** What the menu is called (a heading above the list). */
  title: string
}

/**
 * The menu that moves a site (or a selection of sites) to another category: every category under its group, the current one ticked, and "Not sorted yet"
 * at the foot, which takes the category off.
 */
export function CategoryMenu({ value, onPick, title }: CategoryMenuProps) {
  const item = "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
  return (
    <>
      <p className="border-b px-3 py-2 text-xs font-medium">{title}</p>
      <div className="max-h-[min(32rem,75vh)] overflow-y-auto p-1.5" role="menu">
        {/* the two groups side by side: every category is in view at once, with nothing to scroll to */}
        <div className="grid grid-cols-2 gap-x-3">
          {SITE_CATEGORY_GROUPS.map(group => (
            <div key={group.id} role="group" aria-label={group.label} className="min-w-0">
              <p className="px-2 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{group.label}</p>
              {SITE_CATEGORIES.filter(c => c.group === group.id).map(c => (
                <button key={c.id} type="button" role="menuitemradio" aria-checked={value === c.id} onClick={() => onPick(c.id)} className={item}>
                  <CategoryDot category={c.id} />
                  <span className="min-w-0 flex-1 truncate">{c.label}</span>
                  {value === c.id && <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="mt-1.5 border-t pt-1.5">
          <button type="button" role="menuitemradio" aria-checked={value === null} onClick={() => onPick(null)} className={item}>
            <CategoryDot category={null} />
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{NO_CATEGORY_LABEL} (take the category off)</span>
            {value === null && <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />}
          </button>
        </div>
      </div>
    </>
  )
}

interface CategoryPickerProps extends CategoryMenuProps {
  /** The button that opens the menu. */
  children: ReactNode
  align?: "start" | "center" | "end"
}

/** `CategoryMenu` in a popover that opens from `children` and closes when a category is chosen: one menu for the pill on a row and for "Move to" in the selection bar. */
export function CategoryPicker({ value, onPick, children, title, align = "start" }: CategoryPickerProps) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align={align} className="w-[27rem] p-0" onClick={event => event.stopPropagation()}>
        <CategoryMenu
          value={value}
          title={title}
          onPick={category => {
            setOpen(false)
            onPick(category)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

interface CategoryPillButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  host: string
  category: SiteCategory | null
}

/**
 * A site's category as the button that opens its menu: the dot, the whole name and a chevron; a site with none says so and invites one. It passes what a
 * popover trigger hands it (its ref, its click, its open state) on to the button: without that the menu never opens.
 */
export const CategoryPillButton = forwardRef<HTMLButtonElement, CategoryPillButtonProps>(function CategoryPillButton({ host, category, className = "", ...rest }, ref) {
  return (
    <button
      type="button"
      title="Move to another category"
      {...rest}
      ref={ref}
      aria-label={`Category of ${host}: ${category === null ? NO_CATEGORY_LABEL : categoryLabel(category)}. Change it`}
      className={`group/cat inline-flex h-7 max-w-full items-center gap-2 rounded-md border px-2 text-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        category === null ? "border-dashed text-muted-foreground" : "bg-muted/30"
      } ${className}`}
    >
      <CategoryDot category={category} />
      <span className="min-w-0 truncate">{category === null ? "Add a category" : categoryLabel(category)}</span>
      <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground group-hover/cat:text-foreground" aria-hidden />
    </button>
  )
})
