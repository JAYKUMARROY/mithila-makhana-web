'use server'

import { createClient } from '@/utils/supabase/server'
import { LOYALTY_GOAL, LOYALTY_MIN_ORDER } from '@/lib/loyalty'

export type LoyaltyStatus = 'ACTIVE' | 'COMPLETED' | 'REDEEMED'

export interface LoyaltyCardData {
  status: LoyaltyStatus
  goal: number
  collected: number
  remaining: number
  minOrder: number
}

/** Returns the user's current card, or null when logged out. */
export async function getLoyaltyCard() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data } = await supabase
    .from('loyalty_cards')
    .select('id, status, stamps_goal, stamps_collected, stamps_remaining')
    .eq('user_id', user.id)
    .in('status', ['ACTIVE', 'COMPLETED'])

  // A completed card (reward ready) takes priority over the next active one.
  const card = data?.find((c) => c.status === 'COMPLETED') ?? data?.[0]

  return {
    status: (card?.status ?? 'ACTIVE') as LoyaltyStatus,
    goal: card?.stamps_goal ?? LOYALTY_GOAL,
    collected: card?.stamps_collected ?? 0,
    remaining: card?.stamps_remaining ?? LOYALTY_GOAL,
    minOrder: LOYALTY_MIN_ORDER,
  }
}

/** True when the user has a completed, unredeemed card. */
export async function hasLoyaltyReward() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false
  const { count } = await supabase
    .from('loyalty_cards')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .eq('status', 'COMPLETED')
  return (count ?? 0) > 0
}