'use server'

import { requireAdmin, requireUser, isAdmin } from '@/lib/auth';

const BASE_URL = 'https://shipping-api.com/app/api/v1';

export async function checkPincodeServiceability(deliveryPincode: string) {
  try {
    const res = await fetch(`${BASE_URL}/pincode-serviceability`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'public-key': process.env.SHIPMOZO_PUBLIC_KEY || '',
        'private-key': process.env.SHIPMOZO_PRIVATE_KEY || ''
      },
      body: JSON.stringify({
        pickup_pincode: "141211", // using a mock warehouse pincode or default
        delivery_pincode: String(deliveryPincode)
      })
    });

    if (!res.ok) return { success: false, message: 'Failed to connect to API' };
    
    const data = await res.json();
    if (data.result === "1" && data.data?.serviceable) {
      // Simulate estimated delivery date logic
      const estimatedDate = new Date();
      estimatedDate.setDate(estimatedDate.getDate() + 4);
      return { 
        success: true, 
        serviceable: true,
        estimatedDelivery: estimatedDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
      };
    } else {
      return { success: false, message: data.message || 'Not serviceable', serviceable: false };
    }
  } catch (err) {
    return { success: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export async function getOrderLabel(awbNumber: string) {
  if (!awbNumber) return { success: false, message: 'No AWB Number assigned' };

  // AuthN: must be logged in. AuthZ: admins can fetch any label; regular
  // users may only fetch labels for AWBs that belong to their own orders.
  const { error: authError, supabase, user } = await requireUser();
  if (authError || !user) return { success: false, message: 'Unauthorized' };

  // Support a single AWB or a comma-separated list (bulk printing).
  const awbList = awbNumber.split(',').map(a => a.trim()).filter(Boolean);
  if (awbList.length === 0) return { success: false, message: 'No AWB Number assigned' };

  if (!isAdmin(user)) {
    // Verify every requested AWB maps to an order owned by this user.
    const { data: ownedOrders } = await supabase
      .from('orders')
      .select('awb_number')
      .eq('user_id', user.id)
      .in('awb_number', awbList);

    const ownedAwbs = new Set((ownedOrders || []).map(o => o.awb_number));
    const allOwned = awbList.every(a => ownedAwbs.has(a));
    if (!allOwned) return { success: false, message: 'Unauthorized' };
  }

  try {
    const res = await fetch(`${BASE_URL}/get-order-label/${awbNumber}`, {
      method: 'GET',
      headers: {
        'public-key': process.env.SHIPMOZO_PUBLIC_KEY || '',
        'private-key': process.env.SHIPMOZO_PRIVATE_KEY || ''
      }
    });

    if (!res.ok) return { success: false, message: 'Failed to fetch label' };
    
    const data = await res.json();
    if (data.result === "1" && data.data?.[0]?.label) {
      return { success: true, labelBase64: data.data[0].label };
    } else {
    return { success: false, message: data.message || 'Label not generated yet' };
    }
  } catch (err) {
    return { success: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export async function syncOrderAwb(dbOrderId: string, shipmozoOrderId: string) {
  const { error, supabase } = await requireAdmin();
  if (error) return { success: false, message: error };

  try {
    const res = await fetch(`${BASE_URL}/get-order-detail/${shipmozoOrderId}`, {
      method: 'GET',
      headers: {
        'public-key': process.env.SHIPMOZO_PUBLIC_KEY || '',
        'private-key': process.env.SHIPMOZO_PRIVATE_KEY || ''
      }
    });

    if (!res.ok) return { success: false, message: 'Failed to connect to Shipmozo' };

    const data = await res.json();
    if (data.result === "1" && data.data) {
      // The API response shape for get-order-detail varies, but AWB is typically at data.awb_number or data[0].awb_number
      const orderData = Array.isArray(data.data) ? data.data[0] : data.data;
      const awbNumber = orderData?.awb_number || orderData?.awb_code || orderData?.tracking_number;
      
      if (awbNumber) {
        // Use the admin (service-role) client from requireAdmin so the
        // update is not silently blocked/altered by RLS.
        await supabase.from('orders').update({
          awb_number: awbNumber,
          status: 'SHIPPED',
          shipped_at: new Date().toISOString()
        }).eq('id', dbOrderId);
        
        return { success: true, awb_number: awbNumber, message: 'AWB Synced Successfully!' };
      } else {
        return { success: false, message: 'Courier not assigned yet or AWB missing in Shipmozo.' };
      }
    } else {
      return { success: false, message: data.message || 'Error fetching order details' };
    }
  } catch (err) {
    return { success: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export async function calculateShippingRate(params: {
  pickupPincode: string;
  deliveryPincode: string;
  paymentType: string;
  weight: number;
  shipmentType?: string;
  orderAmount?: string;
  length?: number;
  width?: number;
  height?: number;
}) {
  try {
    const res = await fetch(`${BASE_URL}/rate-calculator`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'public-key': process.env.SHIPMOZO_PUBLIC_KEY || '',
        'private-key': process.env.SHIPMOZO_PRIVATE_KEY || ''
      },
      body: JSON.stringify({
        pickup_pincode: params.pickupPincode || "122001",
        delivery_pincode: params.deliveryPincode,
        payment_type: params.paymentType || "PREPAID",
        shipment_type: params.shipmentType || "FORWARD",
        order_amount: params.orderAmount || "1000",
        weight: params.weight || 500,
        length: params.length || 20,
        width: params.width || 15,
        height: params.height || 10
      })
    });

    if (!res.ok) return { success: false, message: 'Failed to connect to API' };
    
    const data = await res.json();
    if (data.result === "1" && data.data) {
      return { success: true, rates: data.data };
    } else {
      return { success: false, message: data.message || 'Error calculating rate' };
    }
  } catch (err) {
    return { success: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export async function fetchShipmozoTracking(awb_number: string) {
  try {
    const res = await fetch(`${BASE_URL}/track-order?awb_number=${awb_number}`, {
      method: 'GET',
      headers: {
        'public-key': process.env.SHIPMOZO_PUBLIC_KEY || '',
        'private-key': process.env.SHIPMOZO_PRIVATE_KEY || ''
      },
      cache: 'no-store'
    });
    
    if (!res.ok) {
      return { success: false, message: 'Failed to fetch tracking data' };
    }
    
    const data = await res.json();
    return { success: data.result === "1", data };
  } catch (err) {
    console.error('Shipmozo tracking error:', err);
    return { success: false, message: (err instanceof Error && err.message) || 'An error occurred while fetching tracking data' };
  }
}
