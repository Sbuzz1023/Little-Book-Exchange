import type { createClient } from '@/lib/supabase/server'

// Checked before sign-up because the account service hides the database's own
// reason. If the check can't run, sign-up goes ahead and the database decides.
export async function usernameError(supabase: ReturnType<typeof createClient>, username: string): Promise<string | null> {
  const { data } = await supabase.rpc('username_allowed', { p_username: username })
  return data === false ? 'Please remove offensive language and try again.' : null
}
