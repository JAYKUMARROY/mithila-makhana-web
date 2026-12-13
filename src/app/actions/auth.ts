'use server'

import { createClient } from '@/utils/supabase/server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { checkRateLimit } from '@/lib/rate-limit'

/**
 * Derives a best-effort client identifier from forwarding headers for use as a
 * rate-limit key. Falls back to a constant when no IP is available.
 */
async function getClientIp(): Promise<string> {
  const h = await headers()
  const fwd = h.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim()
  return h.get('x-real-ip') || 'unknown'
}

export async function login(formData: FormData) {
  const ip = await getClientIp()
  const limit = await checkRateLimit(`login:${ip}`, 10, 60_000)
  if (!limit.allowed) {
    return { error: `Too many login attempts. Please try again in ${limit.retryAfter}s.` }
  }

  const supabase = await createClient()

  const identifier = formData.get('identifier') as string
  const password = formData.get('password') as string

  const credentials: { password: string } & ({ phone: string; email?: undefined } | { email: string; phone?: undefined }) = /^\d{10}$/.test(identifier)
    ? { password, phone: `+91${identifier}` }
    : { password, email: identifier };
  // If it looks like a phone number (10 digits), use Supabase phone auth

  const { data, error } = await supabase.auth.signInWithPassword(credentials)

  if (error) {
    // Generic message to avoid leaking whether an account exists (user
    // enumeration). The specific reason is logged server-side only.
    console.error('login failed:', error.message)
    return { error: 'Invalid credentials. Please check your details and try again.' }
  }

  // Check if banned
  if (data.user) {
    const { data: profile } = await supabase.from('profiles').select('status').eq('id', data.user.id).single()
    if (profile && profile.status === 'BANNED') {
      await supabase.auth.signOut()
      return { error: 'Your account has been suspended.' }
    }
  }

  revalidatePath('/', 'layout')
  redirect('/profile')
}

export async function adminLogin(formData: FormData) {
  const ip = await getClientIp()
  const limit = await checkRateLimit(`admin-login:${ip}`, 5, 60_000)
  if (!limit.allowed) {
    return { error: `Too many login attempts. Please try again in ${limit.retryAfter}s.` }
  }

  const supabase = await createClient()

  const email = formData.get('email') as string
  const password = formData.get('password') as string

  const { data: authData, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  })

  if (error) {
    console.error('adminLogin failed:', error.message)
    return { error: 'Invalid credentials. Please check your details and try again.' }
  }

  if (authData.user) {
    const adminEmails = process.env.ADMIN_EMAILS ? process.env.ADMIN_EMAILS.split(',').map(e => e.trim()) : [];
    if (!adminEmails.includes(authData.user.email || '')) {
      await supabase.auth.signOut()
      return { error: 'Unauthorized access: Email not recognized as admin.' }
    }
  }

  revalidatePath('/', 'layout')
  redirect('/admin')
}

export async function signup(formData: FormData) {
  const ip = await getClientIp()
  const limit = await checkRateLimit(`signup:${ip}`, 5, 60_000)
  if (!limit.allowed) {
    return { error: `Too many sign-up attempts. Please try again in ${limit.retryAfter}s.` }
  }

  const supabase = await createClient()

  const identifier = formData.get('identifier') as string
  const password = formData.get('password') as string
  const name = formData.get('name') as string
  const referralCode = formData.get('referral_code') as string || ''

  const isPhone = /^\d{10}$/.test(identifier);
  const phone = isPhone ? `+91${identifier}` : '';
  const email = isPhone ? '' : identifier;

  const options = { data: { full_name: name } };
  const credentials = isPhone
    ? { password, options, phone }
    : { password, options, email };

  // Check for duplicate phone
  if (phone) {
    const { data: existingPhone } = await supabase.from('profiles').select('id').eq('phone', phone).maybeSingle();
    if (existingPhone) {
      return { error: 'An account with this mobile number already exists.' };
    }
  }

  const { data, error } = await supabase.auth.signUp(credentials)

  if (error) {
    if (error.message.includes('already registered')) {
      return { error: 'An account with this email address already exists.' };
    }
    return { error: error.message }
  }

  // Explicitly create or update the profile row in case a DB trigger doesn't exist
  if (data.user) {
    const { error: profileError } = await supabase.from('profiles').upsert([
      { 
        id: data.user.id, 
        name: name, 
        email: email || null,
        phone: phone || null,
        status: 'ACTIVE'
      }
    ], { onConflict: 'id' });

    // 23505 = unique_violation. The DB-level partial unique index on
    // profiles.phone is the authoritative duplicate check (the app-layer
    // select above is unreliable under RLS).
    if (profileError) {
      if ((profileError as { code?: string }).code === '23505') {
        return { error: 'An account with this mobile number already exists.' };
      }
      console.error('signup profile upsert failed:', profileError.message)
    }

    // Link referrer if valid code provided
    if (referralCode) {
      const { data: referrers } = await supabase
        .rpc('get_referrer_by_code', { code_to_check: referralCode.toUpperCase() })
        
      if (referrers && referrers.length > 0) {
        const referrer = referrers[0];
        if (referrer.id !== data.user.id) {
          // Verify daily limit (max 3 per day) before crediting using RPC
          const { data: limitExceeded } = await supabase
            .rpc('check_referral_limit_exceeded', { referrer_uuid: referrer.id })

          if (!limitExceeded) {
            // Under limit, apply referral
            await supabase.from('profiles').update({ referred_by: referrer.id }).eq('id', data.user.id);
            await supabase.from('referral_ledger').insert({
              referrer_id: referrer.id,
              referred_id: data.user.id,
              status: 'PENDING'
            });
          } else {
            console.warn(`Signup referral blocked: ${referrer.id} exceeded daily limit.`);
          }
        }
      }
    }

    // Auto-generate referral code for new user
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
    let newCode = ''
    let isUnique = false
    while (!isUnique) {
      newCode = ''
      for (let i = 0; i < 8; i++) newCode += chars.charAt(Math.floor(Math.random() * chars.length))
      const { data: exists } = await supabase.rpc('check_referral_code_exists', { code_to_check: newCode })
      if (!exists) isUnique = true
    }
    await supabase.from('profiles').update({ referral_code: newCode }).eq('id', data.user.id);
  }

  revalidatePath('/', 'layout')
  redirect('/profile')
}

export async function logout() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  revalidatePath('/', 'layout')
  redirect('/')
}

export async function getUser() {
  const supabase = await createClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return null
  return user
}
