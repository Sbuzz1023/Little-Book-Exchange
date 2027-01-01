import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { createServiceRoleClient } from '@/lib/supabase/serviceRole'
import { purgeMemberPhotos } from './purgePhotos'

export type DeleteResult = 'ok' | 'wrong_password' | 'open_dispute' | 'admin' | 'error'

const DEADLOCK = '40P01'

// Was the account already deleted? A double tap's second request fails its
// password check, and a lost reply looks like a failure, yet in both cases
// "your account was not deleted" would be wrong.
async function alreadyDeleted(userId: string): Promise<boolean> {
  try {
    const { data } = await createServiceRoleClient().from('profiles').select('deleted_at').eq('id', userId).maybeSingle()
    return !!data?.deleted_at
  } catch {
    return false
  }
}

// Permanently deletes a member's account. Shared by the website's delete page
// and the iPhone app's endpoint. `user` must come from the verified session,
// never from anything the caller typed.
export async function deleteAccount(user: { id: string; email?: string | null }, password: string): Promise<DeleteResult> {
  const result = await attemptDelete(user, password)
  if ((result === 'wrong_password' || result === 'error') && await alreadyDeleted(user.id)) return 'ok'
  return result
}

async function attemptDelete(user: { id: string; email?: string | null }, password: string): Promise<DeleteResult> {
  if (!user.email) return 'error'
  try {
    // A throwaway client, so checking the password can't disturb the member's
    // own session.
    const checker = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: signedIn, error: signInError } = await checker.auth.signInWithPassword({ email: user.email, password })
    if (signInError?.code === 'invalid_credentials') return 'wrong_password'
    if (signInError || signedIn.user?.id !== user.id) {
      console.error('deleteAccount: password check failed', signInError?.code)
      return 'error'
    }

    const admin = createServiceRoleClient()
    const run = () => admin.rpc('delete_account', { p_user_id: user.id })
    let { data: status, error } = await run()
    // Someone was acting on one of this member's exchanges at the same moment.
    if (error?.code === DEADLOCK) ({ data: status, error } = await run())
    if (error) {
      console.error('deleteAccount: delete_account failed', error)
      return 'error'
    }
    if (status === 'open_dispute' || status === 'admin') return status
    if (status !== 'ok') return 'error'
  } catch (err) {
    console.error('deleteAccount failed', err)
    return 'error'
  }

  // The account is gone by now, so nothing below may report a failure.
  await purgeMemberPhotos(user.id).catch(err => console.error('deleteAccount: photo cleanup failed', err))
  return 'ok'
}
