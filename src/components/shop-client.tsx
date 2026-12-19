"use client"
import { useState, useMemo } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { Verified, ChevronRight, Filter, ShoppingCart, Truck, Check } from 'lucide-react'
import { StaggerContainer, StaggerItem } from '@/components/animations'
import { useCart } from '@/components/cart-context'
import { useToast } from '@/components/toast'
import { FREE_SHIPPING_THRESHOLD } from '@/lib/shipping'

const PAGE_SIZE = 12

interface ShopVariant {
  size?: string;
  price: number;
  discountedPrice?: number | null;
}

interface ShopProduct {
  id: string;
  name: string;
  slug: string;
  image_url: string;
  price: number;
  description?: string | null;
  short_description?: string | null;
  variants?: ShopVariant[];
}

interface ShopMeta {
  sizes?: ShopVariant[];
}

function sizeToGrams(size?: string): number {
  if (!size) return 0;
  const n = parseFloat(size.replace(/[^\d.]/g, ''));
  if (!n) return 0;
  return /kg/i.test(size) ? n * 1000 : n;
}

function getVariants(product: ShopProduct): ShopVariant[] {
  let meta: ShopMeta = {};
  try { meta = JSON.parse(product.description || '{}') } catch {}
  const fromMeta = meta.sizes ?? [];
  const list = fromMeta.length > 0 ? fromMeta : (product.variants || []);
  return list.length > 0 ? list : [{ price: product.price }];
}

const effective = (v: ShopVariant) => v.discountedPrice && v.discountedPrice < v.price ? v.discountedPrice : v.price;

function ProductCard({ product }: { product: ShopProduct }) {
  const { addToCart } = useCart();
  const { showToast } = useToast();
  const variants = useMemo(() => getVariants(product), [product]);

  // "Best value" = lowest price per gram, only meaningful with 2+ sizes that have parseable weights.
  const bestValueIdx = useMemo(() => {
    if (variants.length < 2) return -1;
    let best = -1, bestRate = Infinity;
    variants.forEach((v, i) => {
      const g = sizeToGrams(v.size);
      if (!g) return;
      const rate = effective(v) / g;
      if (rate < bestRate) { bestRate = rate; best = i; }
    });
    return best;
  }, [variants]);

  const [selected, setSelected] = useState(bestValueIdx >= 0 ? bestValueIdx : 0);
  const [justAdded, setJustAdded] = useState(false);
  const variant = variants[selected] ?? variants[0];
  const price = effective(variant);
  const hasDiscount = price < variant.price;
  const pctOff = hasDiscount ? Math.round(((variant.price - price) / variant.price) * 100) : 0;
  const grams = sizeToGrams(variant.size);
  const per100 = grams ? Math.round((price / grams) * 100) : null;
  const category = product.short_description || 'Premium Makhana';

  const handleAdd = () => {
    addToCart({
      product: { id: product.id, name: product.name, slug: product.slug, image_url: product.image_url, price: product.price },
      quantity: 1,
      price_at_time: price,
      size: variant.size,
    });
    showToast(`${product.name} (${variant.size}) added to cart!`);
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1500);
  };

  return (
    <StaggerItem className="group bg-white rounded-3xl p-3 sm:p-4 border border-outline-variant/20 hover:border-primary-custom/30 shadow-sm hover:shadow-[0_20px_40px_rgba(0,0,0,0.08)] transition-shadow duration-500 flex flex-col relative">
      <div className="absolute top-5 left-5 sm:top-6 sm:left-6 z-20 flex flex-col gap-2">
        {category === 'Raw Makhana' && (
          <span className="bg-gradient-to-r from-gold-accent to-yellow-400 text-forest-deep font-bold text-xs px-3 py-1.5 rounded-full shadow-md flex items-center gap-1 w-max">
            <Verified className="w-3 h-3" /> GI TAGGED
          </span>
        )}
        {hasDiscount && (
          <span className="bg-vermillion-clay text-white font-bold text-xs px-3 py-1.5 rounded-full shadow-md w-max">
            {pctOff}% OFF
          </span>
        )}
      </div>

      <Link href={`/shop/${product.slug}`} className="relative aspect-square rounded-2xl bg-surface-container-low mb-4 overflow-hidden block focus-visible:outline-2 focus-visible:outline-gold-accent">
        <Image
          fill
          className="object-cover motion-safe:group-hover:scale-105 transition-transform duration-700 ease-out"
          alt={product.name}
          src={product.image_url || '/product-placeholder.svg'}
          sizes="(max-width: 640px) 50vw, (max-width: 1024px) 50vw, 33vw"
        />
      </Link>

      <div className="flex-grow flex flex-col px-1">
        <Link href={`/shop/${product.slug}`} className="block mb-3">
          <p className="text-primary-custom font-bold text-[11px] tracking-widest uppercase mb-1">{category}</p>
          <h3 className="font-display-sm text-base sm:text-xl text-forest-deep font-bold line-clamp-2 group-hover:text-primary-custom transition-colors">{product.name}</h3>
        </Link>

        {variants.length > 1 && (
          <div className="flex flex-wrap gap-2 mb-4" role="radiogroup" aria-label={`Pack size for ${product.name}`}>
            {variants.map((v, i) => (
              <button
                key={v.size ?? i}
                type="button"
                role="radio"
                aria-checked={i === selected}
                onClick={() => setSelected(i)}
                className={`inline-flex items-center whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-bold border transition-colors focus-visible:outline-2 focus-visible:outline-gold-accent ${
                  i === selected
                    ? 'bg-forest-deep text-white border-forest-deep'
                    : 'bg-white text-on-surface-variant border-outline-variant/50 hover:border-forest-deep hover:text-forest-deep'
                }`}
              >
                <span>{v.size}</span>
                {i === bestValueIdx && (<span className="ml-1.5 whitespace-nowrap rounded-full bg-gold-accent px-1.5 py-0.5 text-[9px] leading-none font-bold text-forest-deep">BEST VALUE</span>)}
              </button>
            ))}
          </div>
        )}

        <div className="mt-auto">
          <div className="flex items-baseline gap-2 flex-wrap mb-3">
            <span className="text-forest-deep font-display-sm font-bold text-xl sm:text-2xl">₹{price}</span>
            {hasDiscount && <span className="text-on-surface-variant line-through text-sm">₹{variant.price}</span>}
            {hasDiscount && <span className="text-xs font-bold text-primary-custom">Save ₹{variant.price - price}</span>}
          </div>
          {per100 !== null && <p className="text-xs text-on-surface-variant -mt-2 mb-3">₹{per100} per 100g</p>}

          <button
            type="button"
            onClick={handleAdd}
            className="w-full flex items-center justify-center gap-2 bg-forest-deep text-white font-bold text-sm py-3 rounded-xl hover:bg-primary-custom transition-colors active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-accent"
            aria-label={`Add ${product.name} ${variant.size ?? ''} to cart`}
          >
            {justAdded ? <><Check className="w-4 h-4" /> Added</> : <><ShoppingCart className="w-4 h-4" /> Add to Cart</>}
          </button>
        </div>
      </div>
    </StaggerItem>
  );
}

function FreeShippingBar() {
  const { cartItems } = useCart();
  const subtotal = cartItems.reduce((s, i) => s + i.price_at_time * i.quantity, 0);
  const remaining = FREE_SHIPPING_THRESHOLD - subtotal;
  const pct = Math.min(100, Math.round((subtotal / FREE_SHIPPING_THRESHOLD) * 100));

  return (
    <div className="bg-white rounded-2xl border border-outline-variant/30 shadow-sm px-4 py-3 mb-6" role="status">
      <div className="flex items-center gap-2 text-sm text-forest-deep font-bold mb-2">
        <Truck className="w-4 h-4 text-gold-accent" />
        {subtotal <= 0
          ? `Free delivery on orders above ₹${FREE_SHIPPING_THRESHOLD}`
          : remaining > 0
            ? `Add ₹${remaining} more for free delivery`
            : 'You’ve unlocked free delivery!'}
      </div>
      <div className="h-1.5 rounded-full bg-cream-bg overflow-hidden">
        <div className="h-full bg-gold-accent rounded-full transition-all duration-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function ShopClient({ products }: { products: ShopProduct[] }) {
  const [category, setCategory] = useState<string>('All');
  const [visible, setVisible] = useState(PAGE_SIZE);

  // Categories come from the products themselves, so edits to product copy can't break the filter.
  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach(p => set.add(p.short_description || 'Premium Makhana'));
    return ['All', ...Array.from(set)];
  }, [products]);

  const activeProducts = useMemo(() => {
    let res = [...products]; // incoming order is created_at desc from the server
    if (category !== 'All') res = res.filter(p => (p.short_description || 'Premium Makhana') === category);
    return res;
  }, [products, category]);

  const shown = activeProducts.slice(0, visible);

  const selectCategory = (c: string) => { setCategory(c); setVisible(PAGE_SIZE); };

  return (
    <>
      <nav className="mb-4 flex items-center gap-2 text-on-surface-variant text-xs uppercase tracking-wider" aria-label="Breadcrumb">
        <Link className="hover:text-primary-custom hover:underline transition-all" href="/">Home</Link>
        <ChevronRight className="w-4 h-4 opacity-50" />
        <span className="text-forest-deep font-bold" aria-current="page">Shop All</span>
      </nav>

      <FreeShippingBar />

      {/* Category chips */}
      <div className="sticky top-[60px] sm:top-[72px] z-30 -mx-4 sm:mx-0 px-4 sm:px-0 py-3 mb-6 bg-cream-bg/95 backdrop-blur flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex-1 min-w-0 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="Filter by category">
          {categories.map(c => (
            <button
              key={c}
              type="button"
              onClick={() => selectCategory(c)}
              aria-pressed={category === c}
              className={`shrink-0 px-4 py-2 rounded-full text-sm font-bold border transition-colors focus-visible:outline-2 focus-visible:outline-gold-accent ${
                category === c
                  ? 'bg-forest-deep text-white border-forest-deep'
                  : 'bg-white text-on-surface-variant border-outline-variant/40 hover:border-forest-deep hover:text-forest-deep'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
        <span className="text-xs text-on-surface-variant whitespace-nowrap shrink-0">{activeProducts.length} products</span>
      </div>

      {activeProducts.length === 0 ? (
        <div className="text-center py-24 bg-white rounded-3xl border border-outline-variant/30 shadow-sm px-6">
          <div className="w-20 h-20 bg-cream-bg rounded-full flex items-center justify-center mx-auto mb-6">
            <Filter className="w-10 h-10 text-outline-variant" />
          </div>
          <h3 className="font-display-sm text-3xl font-bold text-forest-deep mb-2">No matching products</h3>
          <p className="text-on-surface-variant text-lg">Try another category to find what you&apos;re looking for.</p>
          <button
            onClick={() => selectCategory('All')}
            className="mt-8 px-6 py-3 bg-forest-deep text-white font-bold rounded-xl hover:bg-primary-custom transition-colors"
          >
            Show all products
          </button>
        </div>
      ) : (
        <>
          <StaggerContainer key={category} className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6">
            {shown.map(product => <ProductCard key={product.id} product={product} />)}
          </StaggerContainer>

          {activeProducts.length > visible && (
            <div className="mt-12 flex flex-col items-center gap-2">
              <p className="text-sm text-on-surface-variant">Showing {shown.length} of {activeProducts.length}</p>
              <button
                type="button"
                onClick={() => setVisible(v => v + PAGE_SIZE)}
                className="px-8 py-3 rounded-full bg-white border border-forest-deep text-forest-deep font-bold hover:bg-forest-deep hover:text-white transition-colors"
              >
                Load more
              </button>
            </div>
          )}
        </>
      )}

      {/* Reassurance */}
      <section className="mt-16 bg-forest-deep rounded-3xl p-6 sm:p-10 text-white grid sm:grid-cols-3 gap-6" aria-label="Why Mithila Makhana">
        <div>
          <div className="flex items-center gap-3 mb-2"><Verified className="w-6 h-6 shrink-0 text-gold-accent" /><h4 className="font-bold text-lg leading-snug">GI-tagged authenticity</h4></div>
          <p className="text-sm text-white/70">Sourced from the Mithila region of Bihar, the home of genuine Gorgon nuts.</p>
        </div>
        <div>
          <div className="flex items-center gap-3 mb-2"><Truck className="w-6 h-6 shrink-0 text-gold-accent" /><h4 className="font-bold text-lg leading-snug">Free delivery above ₹{FREE_SHIPPING_THRESHOLD}</h4></div>
          <p className="text-sm text-white/70">Packed with care and shipped across India.</p>
        </div>
        <div>
          <div className="flex items-center gap-3 mb-2"><Check className="w-6 h-6 shrink-0 text-gold-accent" /><h4 className="font-bold text-lg leading-snug">Pick the size that suits you</h4></div>
          <p className="text-sm text-white/70">Larger packs cost less per 100g. Look for the Best Value tag.</p>
        </div>
      </section>
    </>
  )
}
