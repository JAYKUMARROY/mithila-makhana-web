import { cn } from "@/lib/utils"
import {
  Skeleton,
  SkeletonRegion,
  SkeletonText,
  PageHeaderSkeleton,
  StatCardsSkeleton,
  TableSkeleton,
  CardSkeleton,
} from "@/components/ui/skeleton"

/**
 * Loading skeletons for the customer account pages. Each one reproduces the
 * outer wrapper (padding, max-width) of the real page so content does not jump.
 * Server-safe: usable in loading.tsx and in client pages.
 */

const darkBlock = "bg-white/15"

/** /order-history: page header + a few order cards. */
export function OrderListSkeleton() {
  return (
    <SkeletonRegion label="Loading orders" className="pt-32 pb-24 bg-cream-bg min-h-screen">
      <div className="max-w-[1000px] mx-auto px-6">
        <PageHeaderSkeleton className="mb-12" />
        <div className="space-y-8">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="bg-white rounded-2xl shadow-sm border border-outline-variant/30 overflow-hidden">
              <div className="border-b border-outline-variant/30 px-6 md:px-8 py-5 flex flex-col md:flex-row justify-between md:items-center gap-4">
                <div className="flex flex-wrap gap-x-8 gap-y-4">
                  {[20, 16, 28].map((w, j) => (
                    <div key={j} className="space-y-2">
                      <Skeleton className="h-3 w-20" />
                      <Skeleton className="h-5" style={{ width: `${w * 4}px` }} />
                    </div>
                  ))}
                </div>
                <div className="flex gap-3 md:justify-end">
                  <Skeleton className="h-10 w-28" />
                  <Skeleton className="h-10 w-32" />
                </div>
              </div>
              <div className="p-6 md:p-8 space-y-6">
                <Skeleton className="h-6 w-32" />
                <div className="flex gap-6 items-center">
                  <Skeleton className="w-20 h-20 md:w-24 md:h-24 rounded-xl shrink-0" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-5 w-3/4 max-w-xs" />
                    <Skeleton className="h-4 w-16" />
                  </div>
                  <Skeleton className="hidden md:block h-10 w-32" />
                </div>
                <Skeleton className="md:hidden h-12 w-full" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </SkeletonRegion>
  )
}

/** /order-history/[id]: back link, header with actions, items card + summary cards. */
export function OrderDetailSkeleton() {
  return (
    <SkeletonRegion label="Loading order details" className="pt-32 pb-24 bg-cream-bg min-h-screen">
      <div className="max-w-[1000px] mx-auto px-6">
        <Skeleton className="h-5 w-36 mb-8" />
        <div className="mb-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-3">
            <Skeleton className="h-9 w-64 max-w-full" />
            <Skeleton className="h-4 w-44" />
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <Skeleton className="h-10 w-full sm:w-36" />
            <Skeleton className="h-10 w-full sm:w-32" />
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-8">
            <div className="bg-white rounded-2xl shadow-sm border border-outline-variant/30 overflow-hidden">
              <div className="p-6 border-b border-outline-variant/20">
                <Skeleton className="h-6 w-40" />
              </div>
              <div className="divide-y divide-outline-variant/10">
                {Array.from({ length: 2 }).map((_, i) => (
                  <div key={i} className="p-6 flex gap-6">
                    <Skeleton className="w-20 h-20 rounded-xl shrink-0" />
                    <div className="flex-1 flex flex-col justify-center gap-2">
                      <Skeleton className="h-5 w-3/4" />
                      <Skeleton className="h-4 w-1/3" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <CardSkeleton lines={4} />
          </div>
          <div className="space-y-8">
            <CardSkeleton lines={4} />
            <CardSkeleton lines={3} />
          </div>
        </div>
      </div>
    </SkeletonRegion>
  )
}

/** /profile: header, sidebar cards, and the main details form card. */
export function ProfileSkeleton() {
  return (
    <SkeletonRegion label="Loading profile" className="pt-32 pb-24 bg-cream-bg min-h-screen">
      <div className="max-w-[1000px] mx-auto px-6">
        <PageHeaderSkeleton className="mb-12" />
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-4 space-y-6">
            <div className="bg-white rounded-2xl shadow-sm border border-outline-variant/30 p-8 flex flex-col items-center gap-3">
              <Skeleton className="w-24 h-24 rounded-full" />
              <Skeleton className="h-6 w-36" />
              <Skeleton className="h-4 w-44 max-w-full" />
              <Skeleton className="h-6 w-28 rounded-full" />
            </div>
            <div className="bg-white rounded-2xl shadow-sm border border-outline-variant/30 p-6 space-y-3">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-10 w-full" />
            </div>
            <div className="bg-white rounded-2xl shadow-sm border border-outline-variant/30 p-6 space-y-3">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-10 w-full" />
            </div>
          </div>
          <div className="md:col-span-8 bg-white rounded-2xl shadow-sm border border-outline-variant/30 p-8 space-y-6">
            <Skeleton className="h-7 w-48" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-11 w-full" />
                </div>
              ))}
            </div>
            <div className="pt-6 border-t border-outline-variant/20 flex justify-end">
              <Skeleton className="h-11 w-32" />
            </div>
            <div className="pt-8 border-t border-outline-variant/20 space-y-4">
              <Skeleton className="h-6 w-40" />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <Skeleton className="h-32 w-full" />
                <Skeleton className="h-32 w-full" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </SkeletonRegion>
  )
}

/** /wallet: balance hero card + transaction list. */
export function WalletSkeleton() {
  return (
    <SkeletonRegion label="Loading wallet" className="min-h-screen bg-cream-bg py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-3xl mx-auto space-y-8">
        <div className="bg-gradient-to-br from-[#1a1400] via-[#3a2e00] to-[#1a1400] rounded-3xl p-8 sm:p-12 shadow-xl space-y-5">
          <Skeleton className={cn("h-5 w-28", darkBlock)} />
          <Skeleton className={cn("h-14 w-48", darkBlock)} />
          <SkeletonText lines={2} className="max-w-md [&>div]:bg-white/15" />
          <div className="flex flex-wrap gap-4 pt-3">
            <Skeleton className={cn("h-12 w-44 rounded-xl", darkBlock)} />
            <Skeleton className={cn("h-12 w-36 rounded-xl", darkBlock)} />
          </div>
        </div>
        <div className="bg-surface-container-lowest rounded-3xl border border-outline-variant/30 overflow-hidden">
          <div className="p-6 sm:p-8 border-b border-outline-variant/20">
            <Skeleton className="h-6 w-48" />
          </div>
          <div className="divide-y divide-outline-variant/10">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="p-6 sm:px-8 flex items-center gap-4">
                <Skeleton className="w-10 h-10 rounded-full shrink-0" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
                <Skeleton className="h-5 w-16" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </SkeletonRegion>
  )
}

/** /referral: hero with code, how-it-works cards, stats, history. */
export function ReferralSkeleton() {
  return (
    <SkeletonRegion label="Loading referrals" className="min-h-screen bg-cream-bg py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="bg-gradient-to-br from-[#1a1400] via-[#3a2e00] to-[#1a1400] rounded-3xl p-8 sm:p-12 shadow-xl flex flex-col items-center gap-5">
          <Skeleton className={cn("h-10 w-64 max-w-full", darkBlock)} />
          <SkeletonText lines={2} className="w-full max-w-xl [&>div]:bg-white/15" />
          <Skeleton className={cn("h-24 w-full max-w-sm rounded-2xl", darkBlock)} />
          <div className="flex flex-wrap justify-center gap-4">
            <Skeleton className={cn("h-12 w-32 rounded-xl", darkBlock)} />
            <Skeleton className={cn("h-12 w-32 rounded-xl", darkBlock)} />
            <Skeleton className={cn("h-12 w-32 rounded-xl", darkBlock)} />
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="bg-surface-container-lowest p-6 rounded-3xl border border-outline-variant/30 flex flex-col items-center gap-3">
              <Skeleton className="w-12 h-12 rounded-full" />
              <Skeleton className="h-5 w-32" />
              <SkeletonText lines={2} className="w-full" />
            </div>
          ))}
        </div>
        <StatCardsSkeleton />
        <TableSkeleton rows={4} cols={4} />
      </div>
    </SkeletonRegion>
  )
}

/** /refer: centered landing with icon, heading, code card and three feature columns. */
export function ReferLandingSkeleton() {
  return (
    <SkeletonRegion label="Loading" className="min-h-screen bg-cream-bg flex flex-col">
      <div className="flex-1 flex flex-col items-center justify-center py-16 px-4 sm:px-6">
        <div className="flex flex-col items-center gap-4 mb-10 w-full">
          <Skeleton className="w-14 h-14 rounded-full" />
          <Skeleton className="h-12 w-80 max-w-full" />
          <Skeleton className="h-5 w-full max-w-xl" />
        </div>
        <div className="bg-white rounded-3xl p-8 max-w-md w-full border border-outline-variant/20 mb-12 space-y-4">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-4xl w-full">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="flex flex-col items-center gap-3">
              <Skeleton className="w-12 h-12 rounded-full" />
              <Skeleton className="h-5 w-32" />
              <SkeletonText lines={2} className="w-full" />
            </div>
          ))}
        </div>
      </div>
    </SkeletonRegion>
  )
}

/**
 * Document-shaped skeleton for the A4 tax invoice: header, address blocks,
 * line-item table, totals. Same wrapper classes as the real invoice.
 */
export function InvoiceDocumentSkeleton() {
  return (
    <SkeletonRegion
      label="Generating tax invoice"
      className="max-w-[21cm] mx-auto p-8 md:p-12 bg-white print:hidden"
    >
      <div className="flex flex-col sm:flex-row justify-between gap-6 mb-10">
        <div className="space-y-3">
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-4 w-56 max-w-full" />
        </div>
        <div className="space-y-2 sm:items-end flex flex-col">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-4 w-40" />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 mb-10">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-3 w-24" />
            <SkeletonText lines={4} />
          </div>
        ))}
      </div>
      <TableSkeleton rows={4} cols={4} />
      <div className="mt-8 ml-auto w-full sm:w-64 space-y-3">
        <div className="flex justify-between"><Skeleton className="h-4 w-20" /><Skeleton className="h-4 w-16" /></div>
        <div className="flex justify-between"><Skeleton className="h-4 w-16" /><Skeleton className="h-4 w-16" /></div>
        <div className="flex justify-between pt-3 border-t border-outline-variant/30"><Skeleton className="h-6 w-20" /><Skeleton className="h-6 w-24" /></div>
      </div>
    </SkeletonRegion>
  )
}

/** /invoice/[id] shipping label page: gray backdrop, toolbar, one label sheet. */
export function LabelPageSkeleton() {
  return (
    <SkeletonRegion label="Loading invoice" className="min-h-screen bg-gray-100 py-8 print:hidden flex flex-col items-center">
      <div className="max-w-[800px] w-full mb-4 px-4 flex justify-end">
        <Skeleton className="h-10 w-28" />
      </div>
      <div className="bg-white shadow-md w-full max-w-[800px] mx-auto p-4 space-y-6">
        <div className="flex justify-between gap-4">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-8 w-28" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <SkeletonText lines={4} />
          <SkeletonText lines={4} />
        </div>
        <TableSkeleton rows={3} cols={4} />
        <Skeleton className="h-16 w-full" />
      </div>
    </SkeletonRegion>
  )
}

/** /invoice/bulk: top toolbar + a large PDF viewer area. */
export function BulkLabelsSkeleton() {
  return (
    <SkeletonRegion label="Generating bulk labels" className="h-screen w-full flex flex-col bg-charcoal-text">
      <div className="h-16 bg-white shrink-0 flex items-center justify-between px-6 shadow-sm">
        <div className="flex items-center gap-4">
          <Skeleton className="h-9 w-9" />
          <Skeleton className="h-5 w-40" />
        </div>
        <Skeleton className="h-10 w-28" />
      </div>
      <div className="flex-1 p-4 sm:p-8 flex justify-center">
        <Skeleton className="h-full w-full max-w-3xl rounded-md bg-white/10" />
      </div>
    </SkeletonRegion>
  )
}
