"use client"
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { LayoutDashboard, Package, ShoppingBag, Warehouse, LogOut, Users, Truck, Menu, X, Bell, Landmark } from 'lucide-react'
import { useState, useEffect } from 'react'
import { getUser, logout } from '@/app/actions/auth'
import { getMyFounder, getInboxCount } from '@/app/actions/founder-ledger'

interface AdminUser {
  email?: string
  user_metadata?: { full_name?: string }
}

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const pathname = usePathname();
  const [adminUser, setAdminUser] = useState<AdminUser | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  // Lets touch devices (no hover) expand the collapsed desktop sidebar by tapping it.
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const isOpen = mobileMenuOpen || sidebarExpanded;
  const closeSidebar = () => { setMobileMenuOpen(false); setSidebarExpanded(false); };
  const [isFounder, setIsFounder] = useState(false);
  const [pendingRequests, setPendingRequests] = useState(0);

  useEffect(() => {
    if (pathname !== '/admin/login') {
      getUser().then(user => {
        if (user) setAdminUser(user as AdminUser);
      });
      // Only founders see the ledger link; the server re-checks on every action.
      getMyFounder().then(f => setIsFounder(!!f));
    }
  }, [pathname]);

  // Founders: show how many ledger requests wait for their decision, refreshed every minute.
  useEffect(() => {
    if (!isFounder) return;
    let cancelled = false;
    const load = async () => {
      if (document.hidden) return;
      const n = await getInboxCount();
      if (!cancelled) setPendingRequests(n);
    };
    load();
    const id = setInterval(load, 60_000);
    return () => { cancelled = true; clearInterval(id); };
  }, [isFounder, pathname]);

  const handleLogout = async () => {
    await logout();
  };

  const navLinks: { name: string; href: string; icon: typeof LayoutDashboard; badge?: number }[] = [
    { name: 'Dashboard', href: '/admin', icon: LayoutDashboard },
    { name: 'Users', href: '/admin/users', icon: Users },
    { name: 'Products', href: '/admin/products', icon: Package },
    { name: 'Orders', href: '/admin/orders', icon: ShoppingBag },
    { name: 'Shipments', href: '/admin/shipments', icon: Truck },
    { name: 'Inventory', href: '/admin/inventory', icon: Warehouse },
    { name: 'Waitlist', href: '/admin/waitlist', icon: Bell },
    ...(isFounder ? [{ name: 'Founder Ledger', href: '/admin/founder-ledger', icon: Landmark, badge: pendingRequests }] : []),
  ];

  if (pathname === '/admin/login') {
    return <main className="min-h-screen bg-cream-bg">{children}</main>;
  }

  return (
    <div className="bg-cream-bg text-on-surface font-body-md antialiased min-h-screen flex">
      {/* Mobile Top Bar */}
      <div className="lg:hidden fixed top-0 left-0 right-0 h-16 bg-surface-container-lowest border-b border-outline-variant/20 z-40 flex items-center justify-between px-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 flex items-center justify-center bg-forest-deep text-white rounded-lg font-headline-md font-bold text-sm shadow-sm">
            M
          </div>
          <span className="font-headline-md text-forest-deep">Admin Panel</span>
        </div>
        <button onClick={() => setMobileMenuOpen(!mobileMenuOpen)} className="p-2 text-on-surface-variant">
          {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>

      {/* Mobile Menu Overlay */}
      {isOpen && (
        <div className="fixed inset-0 bg-black/50 lg:bg-black/20 z-40" onClick={closeSidebar}></div>
      )}

      {/* Sidebar Navigation */}
      <aside className={`fixed left-0 top-0 h-full z-50 flex flex-col py-6 bg-surface-container-lowest shadow-md lg:hover:shadow-2xl transition-all duration-300 overflow-hidden group ${isOpen ? 'w-64 translate-x-0' : '-translate-x-full lg:translate-x-0 lg:w-20 lg:hover:w-64'}`}>
        <div className="mb-8 px-4 flex items-center h-10 overflow-hidden whitespace-nowrap">
          <button type="button" onClick={() => setSidebarExpanded(!sidebarExpanded)} aria-label={sidebarExpanded ? 'Collapse sidebar' : 'Expand sidebar'} aria-expanded={isOpen} className="w-12 h-12 shrink-0 flex items-center justify-center bg-forest-deep text-white rounded-xl font-headline-md font-bold text-xl shadow-sm">
            M
          </button>
          <div className={`${isOpen ? 'opacity-100' : 'opacity-0 lg:group-hover:opacity-100'} transition-opacity duration-300 ml-4 flex flex-col justify-center`}>
            <h1 className="font-headline-md text-headline-md text-forest-deep leading-none">Admin Panel</h1>
            <p className="font-label-sm text-label-sm text-on-surface-variant opacity-70 leading-none mt-1">Mithila Makhana</p>
          </div>
        </div>
        
        <nav className="flex-grow space-y-2 px-3 overflow-y-auto overflow-x-hidden [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          {navLinks.map((link) => {
            const Icon = link.icon;
            const isActive = pathname === link.href;
            return (
              <Link
                key={link.name}
                href={link.href}
                onClick={closeSidebar}
                className={`flex items-center rounded-xl px-3 py-3 transition-all whitespace-nowrap ${
                  isActive 
                    ? 'bg-secondary-container text-on-secondary-container shadow-sm' 
                    : 'text-on-surface-variant hover:bg-surface-container-high'
                }`}
                title={link.name}
              >
                <div className="relative w-8 h-8 shrink-0 flex items-center justify-center">
                  <Icon className={`w-5 h-5 ${isActive ? 'active-nav-fill' : ''}`} />
                  {link.badge ? (
                    <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold-accent px-1 text-[10px] font-bold text-forest-deep" aria-label={`${link.badge} pending`}>
                      {link.badge}
                    </span>
                  ) : null}
                </div>
                <span className={`font-label-lg text-label-lg ml-3 transition-opacity duration-300 ${isOpen ? 'opacity-100' : 'opacity-0 lg:group-hover:opacity-100'}`}>
                  {link.name}
                </span>
              </Link>
            )
          })}
        </nav>
        
        <div className="mt-auto border-t border-outline-variant/30 pt-4 px-4 flex items-center overflow-hidden whitespace-nowrap">
          <div className="w-12 h-12 rounded-full bg-primary-container flex items-center justify-center text-on-primary-container font-bold flex-shrink-0 shadow-sm border border-outline-variant/20">
            {adminUser?.user_metadata?.full_name ? adminUser.user_metadata.full_name.split(' ').map((n: string) => n[0]).join('').substring(0, 2).toUpperCase() : 'AU'}
          </div>
          <div className={`transition-opacity duration-300 ml-3 flex-1 overflow-hidden ${isOpen ? 'opacity-100' : 'opacity-0 lg:group-hover:opacity-100'}`}>
            <p className="font-label-lg text-label-lg leading-none truncate">{adminUser?.user_metadata?.full_name || 'Admin User'}</p>
            <p className="text-[10px] text-on-surface-variant truncate mt-1" title={adminUser?.email}>{adminUser?.email || 'Super Admin'}</p>
          </div>
          {adminUser ? (
            <button onClick={handleLogout} title="Logout" className={`transition-all duration-300 ml-auto p-2 text-on-surface-variant hover:text-error hover:bg-error/10 hover:scale-110 hover:-translate-y-0.5 rounded-lg flex-shrink-0 ${isOpen ? 'opacity-100' : 'opacity-0 lg:group-hover:opacity-100'}`}>
              <LogOut className="w-5 h-5" />
            </button>
          ) : (
            <Link href="/admin/login" title="Login" className={`transition-all duration-300 ml-auto p-2 text-on-surface-variant hover:text-primary-custom hover:bg-primary-container/20 hover:scale-110 hover:-translate-y-0.5 rounded-lg flex-shrink-0 ${isOpen ? 'opacity-100' : 'opacity-0 lg:group-hover:opacity-100'}`}>
              <LogOut className="w-5 h-5 rotate-180" />
            </Link>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="mt-16 lg:mt-0 lg:ml-20 p-4 lg:p-8 min-h-screen flex flex-col flex-1 min-w-0 transition-all duration-300">
        {children}
      </main>
    </div>
  )
}
