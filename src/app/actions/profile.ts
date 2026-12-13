'use server'

import { createClient } from '@/utils/supabase/server'
import { revalidatePath } from 'next/cache'

export async function getProfile() {
  const supabase = await createClient()
  
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  // Fetch the basic profile
  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single()

  return {
    id: user.id,
    email: user.email,
    name: profile?.name || user.user_metadata?.full_name || '',
    phone: profile?.phone || user.user_metadata?.phone || '',
    addresses: profile?.addresses || user.user_metadata?.addresses || [],
    referral_code: profile?.referral_code || '',
    referred_by: profile?.referred_by || null,
    wallet_balance: profile?.wallet_balance || 0
  }
}

export async function updateProfile(formData: FormData) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not logged in' }

  const name = formData.get('name') as string
  const phone = formData.get('phone') as string

  if (phone) {
    const { data: existingUser } = await supabase
      .from('profiles')
      .select('id')
      .eq('phone', phone)
      .neq('id', user.id)
      .maybeSingle()
    
    if (existingUser) return { error: 'This phone number is already registered to another account.' }
  }

  // Update user metadata
  const { error: authError } = await supabase.auth.updateUser({
    data: {
      full_name: name,
      phone
    }
  })

  if (authError) {
    console.error('updateProfile auth error:', authError.message)
    return { error: 'Could not update profile.' }
  }

  // Update profiles table
  const { error: profileError } = await supabase
    .from('profiles')
    .update({ name, phone })
    .eq('id', user.id)

  if (profileError) {
    // 23505 = unique_violation on the profiles.phone partial unique index.
    if ((profileError as { code?: string }).code === '23505') {
      return { error: 'This phone number is already registered to another account.' }
    }
    console.error('updateProfile db error:', profileError.message)
    return { error: 'Could not update profile.' }
  }

  revalidatePath('/profile')
  return { data: true }
}

interface Address {
  id?: string;
  isDefault?: boolean;
  [key: string]: unknown;
}

export async function manageAddress(action: 'add' | 'edit' | 'delete' | 'set_default', addressData: Address) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not logged in' }

  // Fetch from profiles to get the latest addresses JSONB array
  const { data: profile } = await supabase.from('profiles').select('addresses').eq('id', user.id).single();
  
  // Fallback to user_metadata in case of migrating existing addresses
  let addresses = profile?.addresses || user.user_metadata?.addresses || [];

  if (action === 'add') {
    if (addresses.length >= 10) return { error: 'Maximum 10 addresses allowed' }
    const newAddress = {
      id: Math.random().toString(36).substr(2, 9),
      isDefault: addresses.length === 0, // First address is default
      ...addressData
    };
    if (newAddress.isDefault) {
      addresses = addresses.map((a: Address) => ({ ...a, isDefault: false }));
    }
    addresses.push(newAddress);
  } 
  else if (action === 'edit') {
    addresses = addresses.map((a: Address) => a.id === addressData.id ? { ...a, ...addressData } : a);
  } 
  else if (action === 'delete') {
    addresses = addresses.filter((a: Address) => a.id !== addressData.id);
    // If we deleted the default, make the first one default
    if (addresses.length > 0 && !addresses.some((a: Address) => a.isDefault)) {
      addresses[0].isDefault = true;
    }
  } 
  else if (action === 'set_default') {
    addresses = addresses.map((a: Address) => ({ ...a, isDefault: a.id === addressData.id }));
  }

  // Save to public.profiles instead of updateUser (which saves to user_metadata)
  const { error } = await supabase.from('profiles').update({ addresses }).eq('id', user.id);

  if (error) {
    console.error('manageAddress db error:', error.message)
    return { error: 'Could not update address.' }
  }
  
  revalidatePath('/profile')
  revalidatePath('/') // To update navbar
  return { data: true }
}
