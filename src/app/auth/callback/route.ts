import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  // if "next" is in param, use it as the redirect URL
  const rawNext = searchParams.get('next') ?? '/'
  // Validate: must start with / and not contain // (prevents open redirect)
  const next = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/'

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      const forwardedHost = request.headers.get('x-forwarded-host') // original origin before load balancer
      const isLocalEnv = process.env.NODE_ENV === 'development'

      // Build an allowlist of trusted hosts. The request's own origin host is
      // always trusted; additional hosts (e.g. the public domain behind a load
      // balancer) can be supplied via ALLOWED_REDIRECT_HOSTS (comma-separated).
      const originHost = new URL(origin).host
      const allowedHosts = new Set<string>([originHost])
      if (process.env.ALLOWED_REDIRECT_HOSTS) {
        for (const h of process.env.ALLOWED_REDIRECT_HOSTS.split(',')) {
          const trimmed = h.trim().toLowerCase()
          if (trimmed) allowedHosts.add(trimmed)
        }
      }

      if (isLocalEnv) {
        // No load balancer locally, so the X-Forwarded-Host can be ignored.
        return NextResponse.redirect(`${origin}${next}`)
      } else if (forwardedHost && allowedHosts.has(forwardedHost.toLowerCase())) {
        return NextResponse.redirect(`https://${forwardedHost}${next}`)
      } else {
        // Unknown/spoofed forwarded host: fall back to the trusted origin.
        return NextResponse.redirect(`${origin}${next}`)
      }
    }
  }

  // return the user to an error page with instructions
  return NextResponse.redirect(`${origin}/auth/auth-code-error`)
}
