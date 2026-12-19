"use client"
import { useState, useMemo, useEffect, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'
import { logout } from '@/app/actions/auth'
import { getProfile } from '@/app/actions/profile'
import { Search, ShoppingCart, Menu, Wallet } from 'lucide-react'
import { getPublicProducts } from '@/app/actions/products'
import { useCart } from '@/components/cart-context'
import { SearchOverlay } from '@/components/search-overlay'
import { CartDrawer } from '@/components/cart-drawer'

interface NavProduct {
  id: string;
  name: string;
  slug: string;
  image_url: string;
  description?: string | null;
  price: number;
  is_active?: boolean;
  sizes?: string[];
}

const subscribeNoop = () => () => {};

export function Navbar() {
  const pathname = usePathname();
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [allProducts, setAllProducts] = useState<NavProduct[]>([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const { cartItems, isCartOpen, setIsCartOpen } = useCart();

  const supabase = useMemo(() => createClient(), []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setIsLoggedIn(!!session);
      if (session) {
        getProfile().then(p => {
          if (p) setWalletBalance(p.wallet_balance || 0);
        });
      }
    });
  }, [pathname, supabase]);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setIsLoggedIn(!!session);
      if (session) {
        getProfile().then(p => {
          if (p) setWalletBalance(p.wallet_balance || 0);
        });
      } else {
        setWalletBalance(0);
      }
    });
    getPublicProducts()
      .then(res => setAllProducts(res.data || []))
      .finally(() => setProductsLoading(false));
    return () => subscription.unsubscribe();
  }, [supabase]);

  // Close mobile menu on route change
  const [lastPathname, setLastPathname] = useState(pathname);
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    setIsMobileMenuOpen(false);
  }

  const toggleCart = () => setIsCartOpen(!isCartOpen);
  const toggleSearch = () => setIsSearchOpen(!isSearchOpen);

  const cartItemCount = cartItems.reduce((acc, item) => acc + item.quantity, 0);

  const isMounted = useSyncExternalStore(subscribeNoop, () => true, () => false);

  if (pathname?.startsWith('/admin')) return null;

  return (
    <>
      <nav className="fixed top-0 left-0 w-full z-50 bg-cream-bg shadow-sm print:hidden">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-3 sm:py-4 flex justify-between items-center gap-2">
          <div className="flex items-center gap-8 min-w-0">
            <Link href="/" className="font-headline-md text-base min-[360px]:text-lg min-[400px]:text-xl sm:text-headline-md font-bold text-forest-deep truncate">
              Mithila Makhana
            </Link>
            <div className="hidden md:flex gap-6">
              <Link href="/shop" className={`font-label-lg text-label-lg transition-colors duration-200 ${pathname?.startsWith('/shop') ? 'text-primary-custom border-b-2 border-primary-custom pb-1' : 'text-forest-deep hover:text-primary-custom'}`}>Shop</Link>
              <Link href="/about" className={`font-label-lg text-label-lg transition-colors duration-200 ${pathname === '/about' ? 'text-primary-custom border-b-2 border-primary-custom pb-1' : 'text-forest-deep hover:text-primary-custom'}`}>Story</Link>
              <Link href="/blog" className={`font-label-lg text-label-lg transition-colors duration-200 ${pathname?.startsWith('/blog') ? 'text-primary-custom border-b-2 border-primary-custom pb-1' : 'text-forest-deep hover:text-primary-custom'}`}>Blog</Link>
            </div>
          </div>
          <div className="flex items-center gap-0 min-[360px]:gap-1 sm:gap-3 md:gap-4 shrink-0">
            <button onClick={toggleSearch} className="text-forest-deep hover:text-primary-custom transition-colors duration-200 p-1.5 min-[360px]:p-2 flex items-center justify-center" aria-label="Search products">
              <Search className="w-6 h-6" />
            </button>
            {isLoggedIn && (
              <Link href="/wallet" className="text-forest-deep hover:text-primary-custom transition-colors duration-200 flex items-center gap-1 font-bold bg-primary-container/20 px-2 sm:px-3 py-1.5 rounded-full" aria-label="Wallet">
                <Wallet className="w-5 h-5" />
                <span className="text-sm">₹{walletBalance}</span>
              </Link>
            )}
            <button onClick={toggleCart} className="text-forest-deep hover:text-primary-custom transition-colors duration-200 relative p-1.5 min-[360px]:p-2 flex items-center justify-center" aria-label="Open shopping cart" aria-expanded={isCartOpen}>
              <ShoppingCart className="w-6 h-6" />
              {isMounted && cartItemCount > 0 && (
                <span className="absolute top-0 right-0 bg-error-custom text-white text-[10px] w-5 h-5 flex items-center justify-center rounded-full font-bold">{cartItemCount}</span>
              )}
            </button>
            {/* Hamburger */}
            <button onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)} className="text-forest-deep hover:text-primary-custom transition-colors duration-200 p-1.5 min-[360px]:p-2 flex items-center justify-center" aria-label="Toggle navigation menu" aria-expanded={isMobileMenuOpen}>
              <Menu className="w-6 h-6" />
            </button>
          </div>
        </div>
        {/* Mobile Menu */}
        {isMobileMenuOpen && (<div className="fixed inset-0 -z-10 hidden md:block" onClick={() => setIsMobileMenuOpen(false)} aria-hidden="true" />)}
        {isMobileMenuOpen && (
          <div onClick={() => setIsMobileMenuOpen(false)} className="border-t border-outline-variant/20 bg-cream-bg px-4 sm:px-6 py-4 space-y-1 max-h-[calc(100dvh-4rem)] overflow-y-auto animate-in slide-in-from-top-2 duration-200 md:absolute md:right-6 md:top-full md:w-60 md:rounded-b-2xl md:border md:border-t-0 md:shadow-xl" role="menu">
            <div className="md:hidden space-y-1 pb-2 mb-2 border-b border-outline-variant/20">
              <Link href="/shop" className="block font-label-lg text-label-lg text-forest-deep hover:text-primary-custom py-2" role="menuitem">Shop</Link>
              <Link href="/about" className="block font-label-lg text-label-lg text-forest-deep hover:text-primary-custom py-2" role="menuitem">Our Story</Link>
              <Link href="/blog" className="block font-label-lg text-label-lg text-forest-deep hover:text-primary-custom py-2" role="menuitem">Blog</Link>
            </div>
            {isLoggedIn ? (
              <>
                <Link href="/profile" className="block font-label-lg text-label-lg text-forest-deep hover:text-primary-custom py-2" role="menuitem">Profile</Link>
                <Link href="/order-history" className="block font-label-lg text-label-lg text-forest-deep hover:text-primary-custom py-2" role="menuitem">Orders</Link>
                <Link href="/wallet" className="block font-label-lg text-label-lg text-forest-deep hover:text-primary-custom py-2" role="menuitem">Wallet</Link>
                <Link href="/referral" className="block font-label-lg text-label-lg text-emerald-600 py-2" role="menuitem">Refer &amp; Earn</Link>
                <button onClick={async () => { setIsMobileMenuOpen(false); await logout(); }} className="block w-full text-left font-label-lg text-label-lg text-vermillion-clay py-2" role="menuitem">Logout</button>
              </>
            ) : (
              <Link href="/login" className="block font-label-lg text-label-lg text-primary-custom py-2" role="menuitem">Login</Link>
            )}
          </div>
        )}      </nav>

      <SearchOverlay 
        isOpen={isSearchOpen} 
        onClose={() => setIsSearchOpen(false)} 
        allProducts={allProducts} 
        isLoading={productsLoading}
      />
      
      <CartDrawer 
        isLoggedIn={isLoggedIn}
        allProducts={allProducts}
      />
    </>
  )
}
