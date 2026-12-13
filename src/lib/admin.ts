/**
 * Pure, dependency-free admin helpers.
 * Kept free of `next/headers`/server imports so it is safe to use from
 * the edge middleware runtime as well as server components and actions.
 */

export function getAdminEmails(): string[] {
  return process.env.ADMIN_EMAILS
    ? process.env.ADMIN_EMAILS.split(',').map(e => e.trim().toLowerCase()).filter(Boolean)
    : []
}

export function isAdmin(user: { email?: string | null } | null | undefined): boolean {
  if (!user?.email) return false
  return getAdminEmails().includes(user.email.trim().toLowerCase())
}
