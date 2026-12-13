'use server'

import { createClient } from '@/utils/supabase/server'
import { requireAdmin } from '@/lib/auth'

export async function requestStockNotification(productId: string, variantSize: string, email: string) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return { success: false, error: 'You must be logged in to request stock notifications.' };
    }

    // Simple email validation
    if (!email || !email.includes('@')) {
      return { success: false, error: 'Please enter a valid email address.' };
    }

    // Check if already requested
    let query = supabase
      .from('stock_notifications')
      .select('id')
      .eq('product_id', productId)
      .eq('email', email)
      .eq('status', 'PENDING');

    if (variantSize) {
      query = query.eq('variant_size', variantSize);
    } else {
      query = query.is('variant_size', null);
    }

    const { data: existing } = await query;
    
    if (existing && existing.length > 0) {
      return { success: false, error: 'You are already on the waitlist for this item.' };
    }

    // Insert into the database
    const { error } = await supabase
      .from('stock_notifications')
      .insert([
        {
          product_id: productId,
          variant_size: variantSize || null,
          email: email
        }
      ]);

    if (error) {
      console.error("Error requesting stock notification:", error);
      return { success: false, error: 'Failed to set up notification. Please try again.' };
    }

    return { success: true };
  } catch (error) {
    console.error("Server error requesting stock notification:", error);
    return { success: false, error: 'An unexpected error occurred.' };
  }
}

export async function checkUserWaitlistStatus(productId: string, variantSize: string | null, email: string) {
  try {
    if (!email) return { onWaitlist: false };
    const supabase = await createClient();
    let query = supabase
      .from('stock_notifications')
      .select('id')
      .eq('product_id', productId)
      .eq('email', email)
      .eq('status', 'PENDING');

    if (variantSize) {
      query = query.eq('variant_size', variantSize);
    } else {
      query = query.is('variant_size', null);
    }

    const { data: existing } = await query;
    return { onWaitlist: !!(existing && existing.length > 0) };
  } catch {
    return { onWaitlist: false };
  }
}

export async function getWaitlistSummary() {
  try {
    const { error: authError, supabase: adminDb } = await requireAdmin();
    if (authError) {
      return { success: false, error: 'Unauthorized.' };
    }

    // Fetch all PENDING notifications joined with products
    const { data, error } = await adminDb
      .from('stock_notifications')
      .select('*, product:products(name, image_url)')
      .eq('status', 'PENDING')
      .order('created_at', { ascending: true });

    if (error) throw error;

    // Group by product_id and variant_size
    interface WaitlistSummaryItem {
      product_id: string;
      product_name: string;
      product_image: string | null;
      variant_size: string | null;
      count: number;
      oldest_request: string;
      emails: string[];
    }
    const summary: Record<string, WaitlistSummaryItem> = {};

    data?.forEach(notification => {
      const key = `${notification.product_id}_${notification.variant_size || 'default'}`;
      if (!summary[key]) {
        summary[key] = {
          product_id: notification.product_id,
          product_name: notification.product?.name || 'Unknown Product',
          product_image: notification.product?.image_url || null,
          variant_size: notification.variant_size,
          count: 0,
          oldest_request: notification.created_at,
          emails: []
        };
      }
      summary[key].count += 1;
      // Deduplicate emails in case a user submitted twice
      if (!summary[key].emails.includes(notification.email)) {
        summary[key].emails.push(notification.email);
      }
    });

    return { success: true, data: Object.values(summary) };
  } catch (error) {
    console.error("Error fetching waitlist summary:", error);
    return { success: false, error: 'Failed to fetch waitlist data.' };
  }
}

export async function markWaitlistAsNotified(productId: string, variantSize: string | null) {
  try {
    const { error: authError, supabase: adminDb } = await requireAdmin();
    if (authError) {
      return { success: false, error: 'Unauthorized.' };
    }

    let query = adminDb
      .from('stock_notifications')
      .update({ status: 'NOTIFIED' })
      .eq('product_id', productId)
      .eq('status', 'PENDING');

    if (variantSize) {
      query = query.eq('variant_size', variantSize);
    } else {
      query = query.is('variant_size', null);
    }

    const { error } = await query;

    if (error) throw error;

    return { success: true };
  } catch (error) {
    console.error("Error marking waitlist as notified:", error);
    return { success: false, error: 'Failed to update waitlist status.' };
  }
}

