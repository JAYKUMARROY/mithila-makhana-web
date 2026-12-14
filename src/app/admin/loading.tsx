import { Skeleton, SkeletonRegion, StatCardsSkeleton, TableSkeleton } from "@/components/ui/skeleton"

export default function AdminLoading() {
  return (
    <SkeletonRegion label="Loading dashboard" className="max-w-7xl mx-auto space-y-8 pb-12">
      <div className="rounded-3xl bg-surface-container-high/60 p-8 md:p-10 flex flex-col lg:flex-row justify-between lg:items-end gap-6">
        <div className="space-y-4 w-full max-w-2xl">
          <Skeleton className="h-10 md:h-12 w-72 max-w-full" />
          <Skeleton className="h-5 w-full" />
        </div>
        <Skeleton className="h-14 w-full sm:w-96 rounded-2xl" />
      </div>

      <StatCardsSkeleton count={4} className="grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6" />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
        <div className="lg:col-span-2">
          <TableSkeleton rows={6} cols={4} />
        </div>
        <div className="bg-white rounded-3xl border border-outline-variant/20 p-8 space-y-6">
          <Skeleton className="h-7 w-40" />
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="flex gap-4 items-center">
              <Skeleton className="h-16 w-16 shrink-0 rounded-2xl" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/3" />
                <Skeleton className="h-1.5 w-full rounded-full" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </SkeletonRegion>
  )
}
