import { createClient, createAdminClient } from '@/utils/supabase/server'
import { isAdmin, getAdminEmails } from '@/lib/admin'

export { isAdmin, getAdminEmails }

export async function requireAdmin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not logged in', supabase, user: null }
  if (!isAdmin(user)) return { error: 'Unauthorized', supabase, user }

  // Upgrade to service role client to bypass RLS for admin operations
  const adminDb = createAdminClient()
  return { error: null, supabase: adminDb, user }
}

export interface FounderRecord {
  id: string
  name: string
  email: string
  upi_id: string | null
  account_no: string | null
  ifsc: string | null
}

/**
 * Admin check plus a lookup in the `founders` table by the logged-in e-mail.
 * Regular admins who are not founders are rejected.
 */
export async function requireFounder() {
  const admin = await requireAdmin()
  if (admin.error || !admin.user?.email) {
    return { error: admin.error ?? 'Unauthorized', supabase: admin.supabase, founder: null as FounderRecord | null }
  }

  const { data } = await admin.supabase
    .from('founders')
    .select('id, name, email, upi_id, account_no, ifsc')
    .eq('email', admin.user.email.trim().toLowerCase())
    .eq('active', true)
    .maybeSingle()

  if (!data) return { error: 'Unauthorized', supabase: admin.supabase, founder: null as FounderRecord | null }
  return { error: null, supabase: admin.supabase, founder: data as FounderRecord }
}

export async function requireUser() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not logged in', supabase, user: null }
  return { error: null, supabase, user }
}
