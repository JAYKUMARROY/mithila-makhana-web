import { cn } from "@/lib/utils"

/**
 * Shared skeleton (placeholder) building blocks.
 * Server-safe: no hooks, so they work in loading.tsx files and client pages alike.
 */

/** One grey pulsing block. Size and shape come from className. */
export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-lg bg-surface-container-high/80", className)}
      {...props}
    />
  )
}

/** Wraps a skeleton layout so screen readers announce a single "Loading" status. */
export function SkeletonRegion({
  label = "Loading",
  className,
  children,
}: {
  label?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  )
}

/** A few lines of text; the last line is shorter. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn("space-y-2.5", className)}>
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className={cn("h-4", i === lines - 1 && lines > 1 ? "w-2/3" : "w-full")} />
      ))}
    </div>
  )
}

/** Matches the product card used on the home and shop pages. */
export function ProductCardSkeleton() {
  return (
    <div className="bg-white rounded-3xl p-5 border border-outline-variant/20 shadow-sm flex flex-col">
      <Skeleton className="h-64 rounded-2xl mb-6" />
      <Skeleton className="h-3 w-1/3 mb-2" />
      <Skeleton className="h-6 w-3/4 mb-6" />
      <div className="mt-auto flex justify-between items-end">
        <div className="space-y-2">
          <Skeleton className="h-3 w-12" />
          <Skeleton className="h-7 w-20" />
        </div>
        <Skeleton className="h-12 w-12 rounded-full" />
      </div>
    </div>
  )
}

export function ProductGridSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <div className={cn("grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8", className)}>
      {Array.from({ length: count }).map((_, i) => (
        <ProductCardSkeleton key={i} />
      ))}
    </div>
  )
}

/** Centered page title + subtitle, as used at the top of most customer pages. */
export function PageHeaderSkeleton({ className, align = "left" }: { className?: string; align?: "left" | "center" }) {
  return (
    <div className={cn("mb-10 space-y-4", align === "center" && "flex flex-col items-center", className)}>
      <Skeleton className="h-10 w-64 max-w-full" />
      <Skeleton className="h-5 w-96 max-w-full" />
    </div>
  )
}

/** Row of summary cards (dashboard stats, wallet balance, referral counts). */
export function StatCardsSkeleton({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 lg:grid-cols-4 gap-4", className)}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="bg-white rounded-2xl p-5 border border-outline-variant/20 space-y-3">
          <Skeleton className="h-10 w-10 rounded-xl" />
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-7 w-24" />
        </div>
      ))}
    </div>
  )
}

/**
 * Table placeholder. Renders <tr>s when `asRows` is set, so it can sit inside an
 * existing <tbody>; otherwise renders a stand-alone card with div rows.
 */
export function TableSkeleton({
  rows = 6,
  cols = 5,
  asRows = false,
}: {
  rows?: number
  cols?: number
  asRows?: boolean
}) {
  const widths = ["w-3/4", "w-1/2", "w-2/3", "w-1/3", "w-1/2", "w-2/5"]
  if (asRows) {
    return (
      <>
        {Array.from({ length: rows }).map((_, r) => (
          <tr key={r} aria-hidden="true" className="border-b border-outline-variant/10">
            {Array.from({ length: cols }).map((_, c) => (
              <td key={c} className="px-6 py-5">
                {c === 0 ? (
                  <div className="flex items-center gap-3">
                    <Skeleton className="h-10 w-10 shrink-0 rounded-lg" />
                    <Skeleton className="h-4 w-32" />
                  </div>
                ) : (
                  <Skeleton className={cn("h-4", widths[c % widths.length])} />
                )}
              </td>
            ))}
          </tr>
        ))}
      </>
    )
  }
  return (
    <div className="bg-white rounded-2xl border border-outline-variant/20 overflow-hidden">
      <div className="flex gap-6 px-6 py-4 border-b border-outline-variant/10">
        {Array.from({ length: cols }).map((_, c) => (
          <Skeleton key={c} className="h-3 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-6 px-6 py-5 border-b border-outline-variant/10 last:border-0">
          {Array.from({ length: cols }).map((_, c) => (
            <Skeleton key={c} className={cn("h-4 flex-1", c === 0 && "h-10")} />
          ))}
        </div>
      ))}
    </div>
  )
}

/** Generic card with an optional media block and text lines (orders, blog posts, addresses). */
export function CardSkeleton({ media = false, lines = 3, className }: { media?: boolean; lines?: number; className?: string }) {
  return (
    <div className={cn("bg-white rounded-2xl p-6 border border-outline-variant/20 space-y-4", className)}>
      {media && <Skeleton className="h-48 w-full rounded-xl" />}
      <Skeleton className="h-6 w-1/2" />
      <SkeletonText lines={lines} />
    </div>
  )
}
