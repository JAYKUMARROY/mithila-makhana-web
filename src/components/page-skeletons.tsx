import {
  Skeleton,
  SkeletonRegion,
  SkeletonText,
  ProductGridSkeleton,
  PageHeaderSkeleton,
} from "@/components/ui/skeleton"

/** Generic page: hero text + card grid. Used for routes without their own skeleton. */
export function GenericPageSkeleton() {
  return (
    <SkeletonRegion label="Loading page" className="bg-cream-bg min-h-[70vh] pt-28 sm:pt-32 pb-20">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6">
        <div className="max-w-2xl space-y-5 mb-14">
          <Skeleton className="h-8 w-44 rounded-full" />
          <Skeleton className="h-12 sm:h-16 w-full" />
          <Skeleton className="h-12 sm:h-16 w-4/5" />
          <SkeletonText lines={2} className="pt-2" />
          <div className="flex flex-col sm:flex-row gap-4 pt-4">
            <Skeleton className="h-14 w-full sm:w-56 rounded-xl" />
            <Skeleton className="h-14 w-full sm:w-44 rounded-xl" />
          </div>
        </div>
        <ProductGridSkeleton count={3} />
      </div>
    </SkeletonRegion>
  )
}

/** Shop page: dark hero banner, sidebar filters, product grid. */
export function ShopSkeleton() {
  return (
    <SkeletonRegion label="Loading products" className="bg-cream-bg min-h-screen">
      <div className="bg-forest-deep pt-28 sm:pt-32 pb-16 sm:pb-24">
        <div className="max-w-3xl mx-auto px-6 flex flex-col items-center gap-5">
          <Skeleton className="h-9 w-52 rounded-full bg-white/10" />
          <Skeleton className="h-12 sm:h-14 w-full max-w-xl bg-white/10" />
          <Skeleton className="h-5 w-full max-w-lg bg-white/10" />
        </div>
      </div>
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="flex flex-col lg:flex-row gap-8 lg:gap-12">
          <aside className="w-full lg:w-[280px] shrink-0 space-y-8">
            <div className="bg-white rounded-3xl p-6 border border-outline-variant/30 space-y-4">
              <Skeleton className="h-6 w-32" />
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full rounded-xl" />
              ))}
            </div>
            <Skeleton className="hidden lg:block h-44 w-full rounded-3xl" />
          </aside>
          <section className="flex-1 min-w-0">
            <div className="flex flex-col sm:flex-row justify-between gap-4 mb-8 bg-white p-4 rounded-2xl border border-outline-variant/30">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-10 w-full sm:w-48 rounded-xl" />
            </div>
            <ProductGridSkeleton count={6} />
          </section>
        </div>
      </div>
    </SkeletonRegion>
  )
}

/** Product detail page: gallery on the left, buying details on the right. */
export function ProductDetailSkeleton() {
  return (
    <SkeletonRegion label="Loading product" className="pt-20 sm:pt-24 pb-16 px-4 sm:px-6 max-w-[1280px] mx-auto">
      <div className="mb-8 flex items-center gap-2">
        <Skeleton className="h-4 w-12" />
        <Skeleton className="h-4 w-10" />
        <Skeleton className="h-4 w-32" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
        <div className="lg:col-span-7 flex flex-col md:flex-row-reverse gap-4">
          <Skeleton className="w-full h-[320px] min-[480px]:h-[400px] md:h-[480px] lg:h-[600px] md:flex-1 rounded-[32px]" />
          <div className="flex md:flex-col gap-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 rounded-lg" />
            ))}
          </div>
        </div>
        <div className="lg:col-span-5 space-y-6">
          <Skeleton className="h-9 w-3/4" />
          <div className="flex items-center gap-3">
            <Skeleton className="h-9 w-28" />
            <Skeleton className="h-6 w-16" />
          </div>
          <div className="space-y-3">
            <Skeleton className="h-4 w-28" />
            <div className="flex gap-3">
              <Skeleton className="h-11 w-20 rounded-lg" />
              <Skeleton className="h-11 w-20 rounded-lg" />
            </div>
          </div>
          <div className="flex gap-4">
            <Skeleton className="h-12 w-36 rounded-lg" />
            <Skeleton className="h-12 flex-1 rounded-lg" />
          </div>
          <Skeleton className="h-14 w-full rounded-lg" />
          <Skeleton className="h-32 w-full rounded-2xl" />
          <div className="grid grid-cols-3 gap-4 py-6">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex flex-col items-center gap-2">
                <Skeleton className="h-8 w-8 rounded-full" />
                <Skeleton className="h-3 w-16" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-12 md:mt-16 space-y-4 max-w-3xl">
        <Skeleton className="h-6 w-32" />
        <SkeletonText lines={4} />
      </div>
    </SkeletonRegion>
  )
}

function BlogCardSkeleton() {
  return (
    <div className="flex flex-col bg-white rounded-3xl border border-outline-variant/20 overflow-hidden">
      <Skeleton className="h-64 rounded-none" />
      <div className="p-8 space-y-4">
        <Skeleton className="h-7 w-5/6" />
        <SkeletonText lines={3} />
        <div className="flex justify-between items-center pt-6 border-t border-outline-variant/20">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-10 w-10 rounded-full" />
        </div>
      </div>
    </div>
  )
}

/** Blog list: featured hero, filter bar, post grid. */
export function BlogListSkeleton() {
  return (
    <SkeletonRegion label="Loading journal" className="bg-cream-bg min-h-screen pb-24">
      <section className="pt-24 pb-12">
        <div className="max-w-[1280px] mx-auto px-6">
          <Skeleton className="w-full h-[600px] md:h-[700px] rounded-[3rem]" />
        </div>
      </section>
      <section className="max-w-[1280px] mx-auto px-6 mb-16">
        <div className="flex flex-col md:flex-row justify-between items-center gap-6 bg-white p-4 rounded-2xl border border-outline-variant/30">
          <Skeleton className="h-7 w-48" />
          <div className="flex flex-wrap gap-2 justify-center">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-24 rounded-xl" />
            ))}
          </div>
        </div>
      </section>
      <section className="max-w-[1280px] mx-auto px-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {Array.from({ length: 3 }).map((_, i) => (
            <BlogCardSkeleton key={i} />
          ))}
        </div>
      </section>
    </SkeletonRegion>
  )
}

/** Single blog post: back link, title block, cover image, paragraphs. */
export function BlogPostSkeleton() {
  return (
    <SkeletonRegion label="Loading article" className="bg-cream-bg min-h-screen pt-32 pb-32">
      <div className="max-w-[800px] mx-auto px-6">
        <Skeleton className="h-4 w-36 mb-12" />
        <div className="mb-12 space-y-6">
          <div className="flex flex-wrap gap-4 justify-center md:justify-start">
            <Skeleton className="h-7 w-24 rounded-full" />
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-5 w-20" />
          </div>
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-3/4" />
          <SkeletonText lines={2} />
        </div>
        <Skeleton className="w-full aspect-[16/9] rounded-3xl mb-16" />
        <div className="space-y-8">
          {Array.from({ length: 4 }).map((_, i) => (
            <SkeletonText key={i} lines={4} />
          ))}
        </div>
      </div>
    </SkeletonRegion>
  )
}

/** Login / signup card. */
export function AuthCardSkeleton() {
  return (
    <SkeletonRegion label="Loading sign in" className="flex items-center justify-center pt-24 pb-10 md:py-16 px-3 sm:px-4 min-h-[70vh]">
      <div className="max-w-5xl w-full bg-white rounded-xl shadow-2xl overflow-hidden flex flex-col md:flex-row md:min-h-[700px]">
        <div className="hidden md:block w-1/2 bg-forest-deep/90 animate-pulse" aria-hidden="true" />
        <div className="w-full md:w-1/2 p-6 sm:p-8 md:p-12 lg:p-16 flex flex-col justify-center space-y-6">
          <PageHeaderSkeleton className="mb-4" />
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-12 w-full" />
            </div>
          ))}
          <Skeleton className="h-14 w-full rounded-lg" />
          <Skeleton className="h-12 w-full rounded-lg" />
        </div>
      </div>
    </SkeletonRegion>
  )
}
