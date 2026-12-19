import type { Metadata } from 'next'
import { FadeInUp } from '@/components/animations'
import { getPublicProducts } from '@/app/actions/products'
import { ShopClient } from '@/components/shop-client'
import { Verified, Truck, Leaf } from 'lucide-react'
import type { ProductWithVariants } from '@/lib/product-utils'

export const metadata: Metadata = {
  title: 'Shop All Makhana Products | Mithila Makhana',
  description: 'Browse our premium collection of GI-tagged Makhana products from Bihar — raw, roasted, flavored, and gift packs. Free shipping on orders above ₹499.',
}

export const revalidate = 60

export default async function Shop() {
  const { data: productsData } = await getPublicProducts()
  const activeProducts = ((productsData || []) as (ProductWithVariants & { image_url: string })[]).filter((p) => p.is_active !== false);

  return (
    <div className="bg-cream-bg min-h-screen selection:bg-gold-accent/30">
      
      {/* Compact hero: products stay near the top of the screen */}
      <div className="relative pt-24 sm:pt-28 pb-8 sm:pb-10 overflow-hidden bg-forest-deep">
        <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
          <div className="absolute top-[-60%] left-[20%] w-[60%] h-[120%] rounded-full bg-gold-accent/10 blur-[120px]"></div>
        </div>
        <div className="relative z-10 max-w-[1280px] mx-auto px-6 text-center">
          <FadeInUp delay={0.1} className="max-w-2xl mx-auto">
            <h1 className="font-display-lg text-3xl sm:text-5xl text-white mb-3 leading-tight">
              Curated <span className="text-gold-accent italic font-serif">Mithila</span> Collections
            </h1>
            <p className="font-body-md text-base text-white/70 leading-relaxed">
              Authentic GI-tagged Gorgon nuts from the heart of Bihar.
            </p>
          </FadeInUp>
          <ul className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-2 text-xs sm:text-sm text-white/80 font-bold">
            <li className="flex items-center gap-1.5"><Verified className="w-4 h-4 text-gold-accent" /> GI Tagged</li>
            <li className="flex items-center gap-1.5"><Truck className="w-4 h-4 text-gold-accent" /> Free delivery ₹499+</li>
            <li className="flex items-center gap-1.5"><Leaf className="w-4 h-4 text-gold-accent" /> Farm direct from Bihar</li>
          </ul>
        </div>
      </div>
      {/* Main Shop Interface */}
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6 sm:py-10">
        <ShopClient products={activeProducts} />
      </div>
    </div>
  )
}
