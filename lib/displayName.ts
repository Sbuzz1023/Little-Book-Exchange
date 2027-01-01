type Named = { username?: string | null; name?: string | null; deleted_at?: string | null }

export const DELETED_USER = 'Deleted user'

// The name to show for another member. Any query feeding this must also select
// `deleted_at`, or a deleted member shows up as the fallback.
export function displayName(profile: Named | null | undefined, fallback: string): string {
  if (profile?.deleted_at) return DELETED_USER
  return profile?.name || profile?.username || fallback
}
