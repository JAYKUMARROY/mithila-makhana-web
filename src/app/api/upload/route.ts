import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { isAdmin } from '@/lib/admin';
import sharp from 'sharp';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_SIZE = 5 * 1024 * 1024; // 5MB

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!isAdmin(user)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const formData = await request.formData();
    const file = formData.get('file') as File;
    
    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json({ error: "Only image files (JPEG, PNG, WebP, GIF) are allowed" }, { status: 400 });
    }

    if (file.size > MAX_SIZE) {
      return NextResponse.json({ error: "File size must be under 5MB" }, { status: 400 });
    }
    
    // Resize and convert to WebP so large phone photos don't burn storage and bandwidth.
    // GIFs are kept as-is to preserve animation.
    let body: Buffer;
    let contentType: string;
    let fileExt: string;
    const input = Buffer.from(await file.arrayBuffer());
    if (file.type === 'image/gif') {
      body = input;
      contentType = 'image/gif';
      fileExt = 'gif';
    } else {
      body = await sharp(input)
        .rotate()
        .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
      contentType = 'image/webp';
      fileExt = 'webp';
    }

    const fileName = `${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;
    const filePath = fileName;

    const { error } = await supabase.storage
      .from('product-images')
      .upload(filePath, body, {
        contentType,
        cacheControl: '31536000',
        upsert: false
      });
    if (error) {
      console.error('Upload Error:', error);
      return NextResponse.json({ error: "Failed to upload image" }, { status: 500 });
    }

    const { data: { publicUrl } } = supabase.storage
      .from('product-images')
      .getPublicUrl(filePath);

    return NextResponse.json({ publicUrl });
  } catch (error) {
    console.error('API Storage Error:', error);
    return NextResponse.json({ error: "Internal Error" }, { status: 500 });
  }
}
