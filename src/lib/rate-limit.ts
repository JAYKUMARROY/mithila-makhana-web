import { createClient } from '@/utils/supabase/server'

/**
 * Fixed-window rate limiting.
 *
 * `checkRateLimit` is the primary, production-grade limiter: it delegates to the
 * `check_rate_limit` Postgres RPC so the window state is shared across all
 * serverless instances and survives cold starts. If the RPC call fails for any
 * reason (e.g. migration not yet applied, transient DB error) it falls back to
 * the per-instance in-memory limiter below so requests are still throttled
 * rather than left completely unprotected.
 */

type Bucket = { count: number; resetAt: number }

const buckets = new Map<string, Bucket>()

// Occasionally evict expired buckets so the map doesn't grow unbounded.
function sweep(now: number) {
  if (buckets.size < 5000) return
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key)
  }
}

/**
 * In-memory fixed-window limiter. Per-instance only; used as a fallback.
 */
export function rateLimit(key: string, limit: number, windowMs: number): { allowed: boolean; retryAfter: number } {
  const now = Date.now()
  sweep(now)

  const existing = buckets.get(key)
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return { allowed: true, retryAfter: 0 }
  }

  if (existing.count >= limit) {
    return { allowed: false, retryAfter: Math.ceil((existing.resetAt - now) / 1000) }
  }

  existing.count += 1
  return { allowed: true, retryAfter: 0 }
}

/**
 * Shared, atomic fixed-window limiter backed by the `check_rate_limit` RPC.
 * @param key      Unique throttling key (e.g. `login:<ip>`).
 * @param limit    Max attempts allowed within the window.
 * @param windowMs Window length in milliseconds.
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfter: number }> {
  const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000))
  try {
    const supabase = await createClient()
    const { data, error } = await supabase.rpc('check_rate_limit', {
      p_key: key,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    })

    if (error) throw error

    // The RPC returns a single row { allowed, retry_after }.
    const row = Array.isArray(data) ? data[0] : data
    if (row && typeof row.allowed === 'boolean') {
      return { allowed: row.allowed, retryAfter: row.retry_after ?? 0 }
    }
    // Unexpected shape: fall back.
    return rateLimit(key, limit, windowMs)
  } catch {
    // DB unavailable or RPC missing: degrade to the in-memory limiter so we
    // still apply some throttling instead of none.
    return rateLimit(key, limit, windowMs)
  }
}
