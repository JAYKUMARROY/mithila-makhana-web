'use server'

import { createClient } from '@/utils/supabase/server'
import { revalidatePath } from 'next/cache'

export async function getWalletBalance() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return 0

  // Run expiry check before returning balance
  await expireStaleCredits(user.id)

  const { data: profile } = await supabase
    .from('profiles')
    .select('wallet_balance')
    .eq('id', user.id)
    .single()

  return profile?.wallet_balance || 0
}

export async function getWalletTransactions(page: number = 1, limit: number = 20) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const offset = (page - 1) * limit

  const { data } = await supabase
    .from('wallet_transactions')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)

  return data || []
}

export async function useWalletBalance(amount: number, orderId: string, orderTotal: number) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Not logged in' }

  if (orderTotal < 349) {
    return { success: false, error: 'Minimum order total of ₹349 required to use wallet' }
  }

  const maxWallet = Math.floor(orderTotal * 0.7)
  if (amount > maxWallet) {
    return { success: false, error: `Maximum ₹${maxWallet} (70%) can be used from wallet` }
  }

  const currentBalance = await getWalletBalance()
  const actualAmount = Math.min(amount, maxWallet, currentBalance)
  if (actualAmount <= 0) return { success: false, error: 'Invalid amount' }

  // Atomic FIFO deduction + DEBIT record + balance update inside the DB so
  // concurrent calls cannot double-spend (see spend_wallet_balance RPC).
  const { error: rpcError } = await supabase.rpc('spend_wallet_balance', {
    p_user_id: user.id,
    p_amount: actualAmount,
    p_order_id: orderId
  })

  if (rpcError) {
    console.error('spend_wallet_balance failed:', rpcError.message)
    return { success: false, error: 'Could not use wallet balance.' }
  }

  revalidatePath('/wallet')
  revalidatePath('/profile')

  return { success: true, actualAmount }
}

export async function expireStaleCredits(userId?: string) {
  const supabase = await createClient()

  let userToCheck = userId
  if (!userToCheck) {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    userToCheck = user.id
  }

  // Atomic, race-safe expiry inside the DB. Replaces the previous
  // read-modify-write loop that could corrupt the cached balance when run
  // concurrently with a wallet spend.
  const { error } = await supabase.rpc('expire_stale_wallet_credits', {
    p_user_id: userToCheck
  })

  if (error) {
    console.error('expire_stale_wallet_credits failed:', error.message)
    return
  }

  revalidatePath('/wallet')
}
