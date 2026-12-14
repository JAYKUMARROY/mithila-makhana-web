"use client"
import { useState, useEffect, useCallback } from 'react'
import { getWaitlistSummary, markWaitlistAsNotified } from '@/app/actions/notifications'
import { useToast } from '@/components/toast'
import { Bell, Copy, CheckCircle, Clock, Package, Users } from 'lucide-react'
import Image from 'next/image'
import { Skeleton, SkeletonRegion } from '@/components/ui/skeleton'

interface WaitlistItem {
  product_id: string
  product_name: string
  product_image: string | null
  variant_size: string | null
  count: number
  oldest_request: string
  emails: string[]
}

export default function AdminWaitlistPage() {
  const [waitlist, setWaitlist] = useState<WaitlistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const { showToast } = useToast();

  const fetchWaitlist = useCallback(async () => {
    setLoading(true);
    const res = await getWaitlistSummary();
    if (res.success && res.data) {
      setWaitlist(res.data);
    } else {
      showToast(res.error || 'Failed to load waitlist', 'error');
    }
    setLoading(false);
  }, [showToast]);

  useEffect(() => {
    let cancelled = false;
    getWaitlistSummary().then(res => {
      if (cancelled) return;
      if (res.success && res.data) {
        setWaitlist(res.data);
      } else {
        showToast(res.error || 'Failed to load waitlist', 'error');
      }
      setLoading(false);
    });
    return () => { cancelled = true };
  }, [showToast]);

  const handleCopyEmails = (emails: string[]) => {
    navigator.clipboard.writeText(emails.join(', '));
    showToast(`${emails.length} email(s) copied to clipboard!`, 'success');
  };

  const handleMarkNotified = async (productId: string, variantSize: string | null) => {
    if (!confirm('Are you sure you want to mark these requests as notified? This will remove them from the waitlist.')) return;
    
    const res = await markWaitlistAsNotified(productId, variantSize);
    if (res.success) {
      showToast('Successfully marked as notified.', 'success');
      fetchWaitlist();
    } else {
      showToast(res.error || 'Failed to update status', 'error');
    }
  };

  const totalRequests = waitlist.reduce((sum, item) => sum + item.count, 0);
  const totalProducts = waitlist.length;

  return (
    <div className="max-w-[1400px] mx-auto px-4 md:px-8 py-8 space-y-12 min-h-[calc(100vh-100px)]">
      
      {/* Premium Hero Header */}
      <div className="relative rounded-[2.5rem] overflow-hidden bg-forest-deep text-white shadow-2xl p-10 md:p-14 animate-fade-in-up">
        <div className="absolute inset-0 opacity-20 pointer-events-none mix-blend-overlay">
          <div className="absolute inset-0 bg-gradient-to-r from-forest-deep via-transparent to-transparent z-10"></div>
          <img src="https://images.unsplash.com/photo-1596435345758-75c1200259b1?q=80&w=2000&auto=format&fit=crop" className="w-full h-full object-cover" alt="Background" />
        </div>
        
        <div className="relative z-20 flex flex-col md:flex-row md:items-end justify-between gap-8">
          <div className="space-y-4 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 backdrop-blur-md border border-white/20 font-label-lg tracking-wider text-sm">
              <Bell className="w-4 h-4 text-gold-accent" /> Waitlist Management
            </div>
            <h1 className="font-display-lg text-4xl md:text-6xl font-bold leading-tight">
              Customer Demand <br/> <span className="text-gold-accent">At a Glance.</span>
            </h1>
            <p className="text-white/80 font-body-lg text-lg max-w-xl">
              Track highly requested out-of-stock items and notify waiting customers instantly when inventory is replenished.
            </p>
          </div>
          
          <div className="flex gap-4">
            <div className="bg-white/10 backdrop-blur-md border border-white/20 p-6 rounded-3xl min-w-[160px] text-center transform transition-transform hover:-translate-y-1">
              <p className="text-white/70 font-label-md uppercase tracking-widest mb-1 text-xs">Total Waiting</p>
              <p className="text-5xl font-display-lg text-white">{totalRequests}</p>
            </div>
            <div className="bg-gold-accent/20 backdrop-blur-md border border-gold-accent/40 p-6 rounded-3xl min-w-[160px] text-center transform transition-transform hover:-translate-y-1">
              <p className="text-gold-accent font-label-md uppercase tracking-widest mb-1 text-xs">Products</p>
              <p className="text-5xl font-display-lg text-gold-accent">{totalProducts}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      {loading ? (
        <SkeletonRegion label="Loading waitlist" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="bg-surface-container-lowest rounded-3xl border border-outline-variant/30 overflow-hidden flex flex-col">
              <Skeleton className="h-48 w-full rounded-none" />
              <div className="p-6 space-y-4">
                <Skeleton className="h-6 w-2/3" />
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-12 w-full rounded-xl" />
              </div>
            </div>
          ))}
        </SkeletonRegion>
      ) : waitlist.length === 0 ? (
        <div className="bg-surface-container-lowest border border-outline-variant/30 rounded-[2.5rem] p-20 text-center flex flex-col items-center justify-center shadow-sm">
          <div className="w-24 h-24 bg-emerald-50 rounded-full flex items-center justify-center mb-6 shadow-inner">
            <CheckCircle className="w-12 h-12 text-emerald-500" />
          </div>
          <h2 className="text-3xl font-display-lg text-forest-deep mb-3">All Caught Up!</h2>
          <p className="text-on-surface-variant text-lg max-w-md">There are currently no customers waiting for out-of-stock products. You&apos;re doing great!</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {waitlist.map((item, idx) => (
            <div 
              key={idx} 
              className="group bg-surface-container-lowest rounded-3xl border border-outline-variant/30 overflow-hidden shadow-[0_8px_30px_rgb(0,0,0,0.04)] hover:shadow-[0_20px_40px_rgb(0,0,0,0.08)] transition-all duration-500 flex flex-col transform hover:-translate-y-2"
              style={{ animationDelay: `${idx * 100}ms` }}
            >
              {/* Card Image Header */}
              <div className="h-48 relative overflow-hidden bg-surface-container">
                {item.product_image ? (
                  <Image 
                    src={item.product_image} 
                    alt={item.product_name} 
                    fill 
                    className="object-cover group-hover:scale-110 transition-transform duration-700 ease-in-out"
                    sizes="(max-width: 768px) 100vw, 33vw"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-on-surface-variant/50">
                    <Package className="w-12 h-12" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent"></div>
                
                {/* Floating Badge */}
                <div className="absolute top-4 right-4 bg-white/90 backdrop-blur shadow-lg rounded-2xl px-4 py-2 flex items-center gap-2">
                  <Users className="w-4 h-4 text-vermillion-clay" />
                  <span className="font-bold text-forest-deep">{item.count} Waiting</span>
                </div>

                <div className="absolute bottom-4 left-4 right-4">
                  <h3 className="text-white font-headline-md text-xl line-clamp-1 group-hover:text-gold-accent transition-colors">
                    {item.product_name}
                  </h3>
                  {item.variant_size && (
                    <p className="text-white/80 text-sm mt-1 flex items-center gap-1">
                      <span className="px-2 py-0.5 bg-white/20 rounded-md backdrop-blur-sm text-xs font-bold uppercase tracking-wide">
                        {item.variant_size}
                      </span>
                    </p>
                  )}
                </div>
              </div>

              {/* Card Body */}
              <div className="p-6 flex-grow flex flex-col">
                <div className="flex items-center justify-between mb-6 pb-6 border-b border-outline-variant/20">
                  <div>
                    <p className="text-xs font-label-md text-on-surface-variant uppercase tracking-widest mb-1">Oldest Request</p>
                    <p className="text-sm font-bold text-forest-deep flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-primary-custom" />
                      {new Date(item.oldest_request).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-label-md text-on-surface-variant uppercase tracking-widest mb-1">Status</p>
                    <p className="text-sm font-bold text-vermillion-clay flex items-center justify-end gap-1.5">
                      <Bell className="w-4 h-4 animate-pulse" />
                      Action Needed
                    </p>
                  </div>
                </div>

                {/* Actions */}
                <div className="grid grid-cols-2 gap-3 mt-auto">
                  <button 
                    onClick={() => handleCopyEmails(item.emails)}
                    className="w-full py-3 bg-surface-container hover:bg-surface-container-high text-forest-deep font-label-lg rounded-xl flex items-center justify-center gap-2 transition-colors active:scale-95"
                  >
                    <Copy className="w-4 h-4" /> Copy Emails
                  </button>
                  <button 
                    onClick={() => handleMarkNotified(item.product_id, item.variant_size)}
                    className="w-full py-3 bg-forest-deep hover:bg-primary-custom text-white font-label-lg rounded-xl flex items-center justify-center gap-2 transition-all active:scale-95 shadow-md hover:shadow-lg"
                  >
                    <CheckCircle className="w-4 h-4" /> Resolve
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
