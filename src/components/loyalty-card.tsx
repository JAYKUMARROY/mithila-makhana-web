'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Stamp, Check, Gift } from 'lucide-react'
import { getLoyaltyCard, type LoyaltyCardData } from '@/app/actions/loyalty'
import { LOYALTY_DISCOUNT_MAX, LOYALTY_DISCOUNT_PERCENT, LOYALTY_GOAL, LOYALTY_MIN_ORDER } from '@/lib/loyalty'

export function LoyaltyCard() {
  const [card, setCard] = useState<LoyaltyCardData | null>(null)
  useEffect(() => {
    getLoyaltyCard().then(setCard)
  }, [])
  const loggedIn = card !== null
  const count = card?.collected ?? 0
  const filled = Math.min(count, LOYALTY_GOAL)
  const remaining = LOYALTY_GOAL - filled
  const complete = card?.status === 'COMPLETED'

  return (
    <section className="py-16 md:py-24 bg-white relative">
      <div className="max-w-[1280px] mx-auto px-6">
        <div className="bg-gradient-to-br from-forest-deep to-[#0A2F1D] rounded-[2rem] p-6 sm:p-10 md:p-14 text-white shadow-2xl grid grid-cols-1 lg:grid-cols-2 gap-10 items-center">
          <div>
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 border border-white/20 mb-6">
              <Stamp className="w-4 h-4 text-gold-accent" />
              <span className="text-xs font-bold tracking-widest uppercase">Loyalty Card</span>
            </div>
            <h2 className="font-display-lg text-3xl sm:text-4xl md:text-5xl mb-4">
              Collect {LOYALTY_GOAL} stamps, get {LOYALTY_DISCOUNT_PERCENT}% off
            </h2>
            <p className="text-white/80 text-lg mb-6">
              Earn 1 stamp when an order of ₹{LOYALTY_MIN_ORDER} or more is delivered. Complete the card to unlock{' '}
              <strong className="text-gold-accent">{LOYALTY_DISCOUNT_PERCENT}% off (up to ₹{LOYALTY_DISCOUNT_MAX})</strong> on your next order. Only one discount can be used per order.
            </p>
            {!loggedIn && (
              <Link href="/login" className="inline-block bg-gold-accent text-forest-deep font-bold px-6 py-3 rounded-xl">
                Log in to see your stamps
              </Link>
            )}
            {complete && (
              <Link href="/shop" className="inline-block bg-gold-accent text-forest-deep font-bold px-6 py-3 rounded-xl">
                Shop and apply your reward at checkout
              </Link>
            )}
          </div>

          <div className="bg-white/10 border border-white/20 rounded-3xl p-6">
            <div className="flex items-center justify-between mb-5 font-bold">
              <span>{loggedIn ? `${count} stamp${count === 1 ? '' : 's'} collected` : 'Your stamps'}</span>
              <span className="text-white/70 text-sm">{filled}/{LOYALTY_GOAL}</span>
            </div>
            <div className="grid grid-cols-4 gap-3">
              {Array.from({ length: LOYALTY_GOAL }).map((_, i) => (
                <div
                  key={i}
                  className={`aspect-square rounded-full flex items-center justify-center border-2 ${
                    i < filled ? 'bg-gold-accent border-gold-accent text-forest-deep' : 'border-dashed border-white/40 text-white/50'
                  }`}
                >
                  {i < filled ? <Check className="w-6 h-6" /> : <span className="text-sm font-bold">{i + 1}</span>}
                </div>
              ))}
            </div>
            <p className="mt-5 text-sm text-white/80 flex items-center gap-2">
              <Gift className="w-4 h-4 text-gold-accent" />
              {complete
                ? `Card complete! ${LOYALTY_DISCOUNT_PERCENT}% off (up to ₹${LOYALTY_DISCOUNT_MAX}) unlocked.`
                : `${remaining} more stamp${remaining === 1 ? '' : 's'} to unlock your reward.`}
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}