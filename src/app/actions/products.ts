'use server'

import { createClient } from '@/utils/supabase/server'
import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'

import { requireAdmin } from '@/lib/auth'

// Public, cookie-free read of the catalog, cached for 60s and invalidated on product changes.
// Keeps storefront traffic (home, shop, navbar search, product pages) off the database.
const fetchPublicProducts = unstable_cache(
  async () => {
    const supabase = createSupabaseClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    )
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .order('created_at', { ascending: false })
    if (error) throw new Error(error.message)
    return data
  },
  ['public-products'],
  { revalidate: 60, tags: ['products'] }
)

export async function getPublicProducts() {
  try {
    return { data: await fetchPublicProducts() }
  } catch (e) {
    return { data: [], error: e instanceof Error ? e.message : 'Failed to load products' }
  }
}

export async function getProducts() {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .order('created_at', { ascending: false })
  
  if (error) return { data: [], error: error.message }
  return { data }
}

export async function getProductBySlug(slug: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .eq('slug', slug)
    .single()
  
  if (error) return { data: null, error: error.message }
  return { data }
}

export async function addProduct(product: {
  name: string
  slug: string
  short_description?: string
  description?: string
  price: number
  image_url?: string
  stock_quantity?: number
  is_active?: boolean
}) {
  const { error, supabase } = await requireAdmin()
  if (error) return { error }

  if (!product.name?.trim()) return { error: 'Name is required' }
  if (!product.slug?.trim()) return { error: 'Slug is required' }
  if (!product.price || product.price <= 0) return { error: 'Price must be positive' }

  // Whitelist columns to prevent mass assignment of unexpected fields.
  const insertData = {
    name: product.name,
    slug: product.slug,
    short_description: product.short_description,
    description: product.description,
    price: product.price,
    image_url: product.image_url,
    stock_quantity: product.stock_quantity,
    is_active: product.is_active,
  }

  const { data, error: dbError } = await supabase
    .from('products')
    .insert([insertData])
    .select()
    .single()

  if (dbError) {
    console.error('addProduct failed:', dbError.message)
    return { error: 'Could not create product.' }
  }
  
  revalidatePath('/admin/products')
  revalidatePath('/admin/inventory')
  revalidatePath('/shop')
  revalidatePath('/')
  revalidateTag('products', 'max')
  return { data }
}

export async function updateProduct(id: string, updates: {
  name?: string;
  slug?: string;
  short_description?: string;
  description?: string;
  price?: number;
  image_url?: string;
  stock_quantity?: number;
  is_active?: boolean;
}) {
  const { error, supabase } = await requireAdmin()
  if (error) return { error }

  if (updates.price !== undefined && updates.price <= 0) return { error: 'Price must be positive' }

  // Whitelist updatable columns to prevent mass assignment.
  const allowed = ['name', 'slug', 'short_description', 'description', 'price', 'image_url', 'stock_quantity', 'is_active'] as const
  const updateData: Record<string, unknown> = {}
  for (const key of allowed) {
    if (updates[key] !== undefined) updateData[key] = updates[key]
  }

  const { data, error: dbError } = await supabase
    .from('products')
    .update(updateData)
    .eq('id', id)
    .select()

  if (dbError) {
    console.error('updateProduct failed:', dbError.message)
    return { error: 'Could not update product.' }
  }
  
  revalidatePath('/admin/products')
  revalidatePath('/admin/inventory')
  revalidatePath('/shop')
  revalidatePath('/')
  revalidateTag('products', 'max')
  return { data }
}

export async function deleteStorageImage(imageUrl: string) {
  const { error, supabase } = await requireAdmin()
  if (error) return { error }

  try {
    const parts = imageUrl.split('/product-images/');
    if (parts.length === 2) {
      const fileName = parts[1];
      await supabase.storage.from('product-images').remove([fileName]);
    }
  } catch(e) {
    console.error('Failed to delete image:', e);
  }
  return { data: true }
}

export async function deleteProduct(id: string) {
  const { error, supabase } = await requireAdmin()
  if (error) return { error }

  const { data: product } = await supabase.from('products').select('*').eq('id', id).single();
  
  if (product) {
    let images: string[] = [];
    if (product.image_url) images.push(product.image_url);
    try {
      const meta = JSON.parse(product.description || '{}');
      if (meta.images) {
        images = [...images, ...meta.images];
      }
    } catch(e) {}
    
    const uniqueImages = Array.from(new Set(images));
    for (const img of uniqueImages) {
      await deleteStorageImage(img);
    }
  }

  const { error: dbError } = await supabase.from('products').delete().eq('id', id)
  if (dbError) {
    console.error('deleteProduct failed:', dbError.message)
    return { error: 'Could not delete product.' }
  }
  
  revalidatePath('/admin/products')
  revalidatePath('/admin/inventory')
  revalidatePath('/shop')
  revalidatePath('/')
  revalidateTag('products', 'max')
  return { data: true }
}
