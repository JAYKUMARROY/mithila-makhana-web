'use server'

import { createClient } from '@/utils/supabase/server'
import { revalidatePath, revalidateTag } from 'next/cache'

import { requireAdmin } from '@/lib/auth'
import { creditReferrerReward } from './referral'
import { calcLoyaltyDiscount } from '@/lib/loyalty'
import { calcShipping } from '@/lib/shipping'

interface ProductMetaSize {
  size?: string;
  stock?: number | string;
  price?: number | string;
  discountedPrice?: number | string;
}

interface ProductMeta {
  sizes?: ProductMetaSize[];
}

interface ShipmozoOrderItem {
  size?: string;
  quantity: number;
  product_id: string;
  price_at_time: number;
  product?: { name?: string };
}

export async function validateCheckout(items: { product_id: string; size?: string; quantity: number }[]) {
  const supabase = await createClient()
  for (const item of items) {
    const { data: product } = await supabase.from('products').select('name, description').eq('id', item.product_id).single();
    if (!product) return { error: `Product not found` };

    if (item.size) {
      // First try the separate table
      const { data: variant } = await supabase.from('product_variants').select('stock').eq('product_id', item.product_id).eq('size', item.size).single();
      
      let stock = -1;
      
      if (variant) {
        stock = variant.stock;
      } else {
        // Fallback to description JSON meta.sizes
        let meta: ProductMeta = {};
        try { meta = JSON.parse(product.description || '{}') } catch {}
        const jsonVariant = (meta.sizes || []).find((s) => s.size === item.size);
        if (jsonVariant) stock = Number(jsonVariant.stock) || 0;
      }

      if (stock === -1) return { error: `Variant ${item.size} not found for ${product.name}` };
      if (item.quantity > stock) {
        return { error: `Sorry, we only have ${stock} left in stock for ${product.name} (${item.size}).` };
      }
    }
  }
  return { success: true };
}

export async function createOrder(orderData: {
  total_amount: number,
  shipping_address: Record<string, unknown>,
  items: { product_id: string, quantity: number, price_at_time: number, size?: string }[],
  payment_method?: string,
  wallet_amount?: number,
  use_loyalty_reward?: boolean
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not logged in' }

  if (!orderData.items || orderData.items.length === 0) return { error: 'No items in order' }
  if (orderData.total_amount <= 0) return { error: 'Invalid order total' }

  // Server-side validation of the shipping address. The client validates too,
  // but server actions can be invoked directly, so never trust the client.
  const addr = orderData.shipping_address || {}
  const pincode = String(addr.zip ?? addr.pincode ?? '').trim()
  const phone = String(addr.phone ?? '').replace(/\D/g, '')
  if (!String(addr.name ?? '').trim()) return { error: 'Shipping name is required' }
  if (!String(addr.address ?? '').trim()) return { error: 'Shipping address is required' }
  if (!String(addr.city ?? '').trim()) return { error: 'Shipping city is required' }
  if (!/^\d{6}$/.test(pincode)) return { error: 'A valid 6-digit PIN code is required' }
  if (!/^\d{10}$/.test(phone)) return { error: 'A valid 10-digit phone number is required' }

  // Validate each line item: quantity must be a sane positive integer and the
  // product id must be present. Prevents zero/negative/fractional/huge values.
  for (const item of orderData.items) {
    if (!item.product_id || typeof item.product_id !== 'string') {
      return { error: 'Invalid product in order' }
    }
    if (!Number.isInteger(item.quantity) || item.quantity <= 0 || item.quantity > 100) {
      return { error: 'Invalid quantity for an item in your order' }
    }
  }

  // Prepare enriched items and calculate server-side total
  const enrichedItems = [];
  let calculatedTotal = 0;
  
  for (const item of orderData.items) {
    const { data: product } = await supabase.from('products').select('name, price, description').eq('id', item.product_id).single();
    if (!product) return { error: `Product not found` };

    if (item.size) {
      const { data: variant } = await supabase.from('product_variants').select('stock, price').eq('product_id', item.product_id).eq('size', item.size).single();
      
      let stock = -1;
      let price = 0;
      let isJsonVariant = false;

      if (variant) {
        stock = variant.stock;
        price = Number(variant.price);
      } else {
        let meta: ProductMeta = {};
        try { meta = JSON.parse(product.description || '{}') } catch {}
        const jsonVariant = (meta.sizes || []).find((s) => s.size === item.size);
        if (jsonVariant) {
          stock = Number(jsonVariant.stock) || 0;
          price = Number(jsonVariant.discountedPrice || jsonVariant.price);
          isJsonVariant = true;
        }
      }

      if (stock === -1) return { error: `Variant ${item.size} not found for ${product.name}` };
      if (item.quantity > stock) {
        return { error: `Sorry, we only have ${stock} left in stock for ${product.name} (${item.size}).` };
      }
      calculatedTotal += (price * item.quantity);
      enrichedItems.push({ ...item, name: product.name, price_at_time: price, isJsonVariant });
    } else {
      calculatedTotal += (Number(product.price) * item.quantity);
      enrichedItems.push({ ...item, name: product.name, price_at_time: Number(product.price), isJsonVariant: false });
    }
  }
  // Delivery charge is based on the product subtotal before any discounts.
  const shippingFee = calcShipping(calculatedTotal);

  // Only one discount at a time: loyalty reward OR wallet balance.
  if (orderData.use_loyalty_reward && orderData.wallet_amount && orderData.wallet_amount > 0) {
    return { error: 'Only one discount can be applied at a time.' }
  }

  // Loyalty reward (80% off the product subtotal, max 300). The user must hold
  // a completed card; redeem_loyalty_card re-validates it atomically below.
  let loyaltyDiscount = 0;
  if (orderData.use_loyalty_reward) {
    const { count } = await supabase
      .from('loyalty_cards')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('status', 'COMPLETED');
    if (!count) return { error: 'No loyalty reward available.' }
    loyaltyDiscount = calcLoyaltyDiscount(calculatedTotal);
  }
  // Handle Wallet Discount (intended amount; the real spend is verified
  // atomically below via the spend_wallet_balance RPC).
  let discountAmount = 0;
  if (orderData.wallet_amount && orderData.wallet_amount > 0 && calculatedTotal >= 349) {
    const maxWallet = Math.floor(calculatedTotal * 0.7);
    const requestedWallet = Math.min(orderData.wallet_amount, maxWallet);

    // Best-effort balance read for computing the displayed total. The
    // authoritative deduction happens atomically after the order is created.
    const { data: profile } = await supabase.from('profiles').select('wallet_balance').eq('id', user.id).single();
    const actualBalance = profile?.wallet_balance || 0;

    discountAmount = Math.min(requestedWallet, actualBalance);
    calculatedTotal -= discountAmount;
  }

  calculatedTotal -= loyaltyDiscount;
  calculatedTotal += shippingFee;
  orderData.total_amount = calculatedTotal;

  const isCOD = orderData.payment_method === 'COD';

  const { data: order, error: orderError } = await supabase
    .from('orders')
    .insert([{
      user_id: user.id,
      total_amount: orderData.total_amount,
      shipping_address: orderData.shipping_address,
      status: 'PENDING',
      payment_status: isCOD ? 'PENDING' : 'COMPLETED',
      discount_amount: discountAmount + loyaltyDiscount,
      wallet_used: discountAmount > 0
    }])
    .select()
    .single()

  if (orderError) {
    console.error('Failed to create order:', orderError.message)
    return { error: 'Could not place your order. Please try again.' }
  }

  const itemsToInsert = enrichedItems.map(item => ({
    order_id: order.id,
    product_id: item.product_id,
    quantity: item.quantity,
    price: item.price_at_time,
    price_at_time: item.price_at_time,
    size: item.size || null
  }))

  const { error: itemsError } = await supabase.from('order_items').insert(itemsToInsert)
  if (itemsError) {
    await supabase.from('orders').delete().eq('id', order.id)
    console.error('Failed to insert order items:', itemsError.message)
    return { error: 'Could not place your order. Please try again.' }
  }

  // Atomically decrement stock per size. Track successful decrements so we can
  // compensate (restore) if a later item fails, preventing oversell.
  const decremented: { item: typeof enrichedItems[number] }[] = [];
  let stockError: string | null = null;

  for (const item of enrichedItems) {
    if (!item.size) continue;

    const rpcName = item.isJsonVariant ? 'decrement_json_variant_stock' : 'decrement_variant_stock';
    const { data: ok, error: rpcErr } = await supabase.rpc(rpcName, {
      p_product_id: item.product_id,
      p_size: item.size,
      p_quantity: item.quantity
    });

    if (rpcErr || ok !== true) {
      stockError = `Sorry, ${item.name} (${item.size}) just went out of stock.`;
      break;
    }
    decremented.push({ item });
  }

  if (stockError) {
    // Roll back any stock we already decremented, then remove the order.
    for (const { item } of decremented) {
      const restoreName = item.isJsonVariant ? 'restore_json_variant_stock' : 'restore_variant_stock';
      await supabase.rpc(restoreName, {
        p_product_id: item.product_id,
        p_size: item.size,
        p_quantity: item.quantity
      });
    }
    await supabase.from('order_items').delete().eq('order_id', order.id);
    await supabase.from('orders').delete().eq('id', order.id);
    return { error: stockError };
  }

  // Atomically deduct wallet balance if used. If this fails, roll back stock
  // and the order so the customer is never charged a discount that wasn't
  // actually debited.
  if (discountAmount > 0) {
    const { error: walletErr } = await supabase.rpc('spend_wallet_balance', {
      p_user_id: user.id,
      p_amount: discountAmount,
      p_order_id: order.id
    });

    if (walletErr) {
      console.error('Wallet deduction failed, rolling back order:', walletErr.message)
      for (const { item } of decremented) {
        const restoreName = item.isJsonVariant ? 'restore_json_variant_stock' : 'restore_variant_stock';
        await supabase.rpc(restoreName, {
          p_product_id: item.product_id,
          p_size: item.size,
          p_quantity: item.quantity
        });
      }
      await supabase.from('order_items').delete().eq('order_id', order.id);
      await supabase.from('orders').delete().eq('id', order.id);
      return { error: 'Could not apply wallet balance. Please try again.' };
    }
  }

  // Redeem the loyalty card atomically. The DB re-checks every stamp and the
  // discount amount; on failure roll back stock and the order.
  if (loyaltyDiscount > 0) {
    const { error: loyaltyErr } = await supabase.rpc('redeem_loyalty_card', {
      p_order_id: order.id,
      p_discount: loyaltyDiscount
    });

    if (loyaltyErr) {
      console.error('Loyalty redemption failed, rolling back order:', loyaltyErr.message)
      for (const { item } of decremented) {
        const restoreName = item.isJsonVariant ? 'restore_json_variant_stock' : 'restore_variant_stock';
        await supabase.rpc(restoreName, {
          p_product_id: item.product_id,
          p_size: item.size,
          p_quantity: item.quantity
        });
      }
      await supabase.from('order_items').delete().eq('order_id', order.id);
      await supabase.from('orders').delete().eq('id', order.id);
      return { error: 'Could not apply loyalty reward. Please try again.' };
    }
  }
  // Create payment record
  const { error: paymentError } = await supabase.from('payments').insert({
    order_id: order.id,
    user_id: user.id,
    amount: orderData.total_amount,
    status: isCOD ? 'PENDING' : 'SUCCESS',
    transaction_id: isCOD ? '' : `TXN-${crypto.randomUUID()}`,
    payment_method: isCOD ? 'COD' : 'SIMULATED'
  })

  if (paymentError) {
    console.error('Failed to create payment record:', paymentError.message)
  }

  // Removed auto-push to Shipmozo; this is now handled during Order Confirmation.

  revalidatePath('/order-history')
  revalidatePath('/admin/orders')
  revalidateTag('products', 'max')
  return { data: order }
}

export async function getUserOrders() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data, error } = await supabase
    .from('orders')
    .select(`*, order_items (*, product:products (name, image_url))`)
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })

  if (error) return []
  return data
}

export async function getOrderById(id: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data, error } = await supabase
    .from('orders')
    .select(`*, order_items (*, product:products (name, image_url))`)
    .eq('id', id)
    .eq('user_id', user.id)
    .single()

  if (error) return null
  return data
}

export async function getAllOrders() {
  const { error, supabase } = await requireAdmin()
  if (error) return []

  const { data } = await supabase
    .from('orders')
    .select(`*, profile:profiles (name, email), order_items (*, product:products (name))`)
    .order('created_at', { ascending: false })

  return data || []
}

export async function updateOrderStatus(id: string, status: string) {
  const { error, supabase } = await requireAdmin()
  if (error) return { error }

  const validStatuses = ['PENDING', 'PROCESSING', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED']
  if (!validStatuses.includes(status)) return { error: 'Invalid status' }

  const updateData: Record<string, string> = { status }
  const now = new Date().toISOString()
  if (status === 'CONFIRMED') updateData.confirmed_at = now
  if (status === 'SHIPPED') updateData.shipped_at = now
  if (status === 'DELIVERED') updateData.delivered_at = now

  const { error: updateError } = await supabase.from('orders').update(updateData).eq('id', id)
  if (updateError) {
    console.error('updateOrderStatus failed:', updateError.message)
    return { error: 'Could not update order status.' }
  }
  
  if (status === 'DELIVERED') {
    try {
      await creditReferrerReward(id)
    } catch (e) {
      console.error('Failed to credit referral reward:', e)
    }
  }

  if (status === 'CONFIRMED') {
    try {
      await pushOrderToShipmozo(id);
    } catch (e) {
      console.error('Failed to auto-push to Shipmozo:', e);
    }
  }

  revalidatePath('/admin/orders')
  revalidatePath('/order-history')
  return { data: true }
}

export async function pushOrderToShipmozo(orderId: string) {
  const { error, supabase } = await requireAdmin()
  if (error) return { error }

  const { data: order, error: orderError } = await supabase
    .from('orders')
    .select(`*, order_items (*, product:products (name, id)), profile:profiles (email)`)
    .eq('id', orderId)
    .single()

  if (orderError || !order) return { error: 'Order not found' }
  if (order.shipmozo_order_id) return { error: 'Already pushed to Shipmozo' }

  // Check payment method from payments table
  const { data: payment } = await supabase.from('payments').select('payment_method').eq('order_id', orderId).single();
  const isCOD = payment?.payment_method === 'COD';

  try {
    let totalWeight = 0;
    const shipmozoItems = order.order_items.map((item: ShipmozoOrderItem) => {
      let weight = 300; // default
      if (item.size === '50g') weight = 100;
      if (item.size === '100g') weight = 150;
      if (item.size === '200g' || item.size === '250g') weight = 300;
      if (item.size === '500g') weight = 600;
      totalWeight += (weight * item.quantity);
      
      return {
        name: item.product?.name || 'Makhana Product',
        sku_number: item.product_id.substring(0, 8),
        quantity: item.quantity,
        discount: "",
        hsn: "",
        unit_price: item.price_at_time,
        product_category: "Food"
      };
    });

    const shipmozoData = {
      order_id: order.id.toString(),
      order_date: new Date(order.created_at).toISOString().split('T')[0],
      order_type: "ESSENTIALS",
      consignee_name: order.shipping_address.name,
      consignee_phone: Number(order.shipping_address.phone.replace(/\D/g,'')) || 9999999999,
      consignee_alternate_phone: "",
      consignee_email: order.profile?.email || "",
      consignee_address_line_one: order.shipping_address.address,
      consignee_address_line_two: "",
      consignee_pin_code: Number(order.shipping_address.zip || order.shipping_address.pincode),
      consignee_city: order.shipping_address.city,
      consignee_state: order.shipping_address.state || "Delhi",
      product_detail: shipmozoItems,
      payment_type: isCOD ? "COD" : "PREPAID",
      cod_amount: isCOD ? order.total_amount.toString() : "",
      weight: totalWeight || 500,
      length: 20,
      width: 15,
      height: 10,
      warehouse_id: "",
      gst_ewaybill_number: "",
      gstin_number: ""
    };

    const smRes = await fetch('https://shipping-api.com/app/api/v1/push-order', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'public-key': process.env.SHIPMOZO_PUBLIC_KEY || '',
        'private-key': process.env.SHIPMOZO_PRIVATE_KEY || ''
      },
      body: JSON.stringify(shipmozoData)
    });

    const smData = await smRes.json();
    if (smData.result === "1") {
      await supabase.from('orders').update({
        shipmozo_order_id: smData.data?.reference_id
      }).eq('id', order.id);
      revalidatePath('/admin/orders');
      return { data: true };
    } else {
      return { error: smData.message || 'Failed to push to Shipmozo' };
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export async function markLabelsAsPrinted(orderIds: string[]) {
  if (!orderIds || orderIds.length === 0) return { data: true };
  const { error, supabase } = await requireAdmin();
  if (error) return { error };
  
  const { error: updateError } = await supabase
    .from('orders')
    .update({ label_printed: true })
    .in('id', orderIds);
    
  if (updateError) {
    console.error('markLabelsAsPrinted failed:', updateError.message)
    return { error: 'Could not update labels.' }
  }
  
  revalidatePath('/admin/shipments');
  return { data: true };
}
