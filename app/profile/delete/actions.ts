'use server'

import { createClient } from '@/lib/supabase/server'
import { deleteAccount, type DeleteResult } from '@/lib/account/deleteAccount'

const MESSAGES: Record<Exclude<DeleteResult, 'ok'>, string> = {
  wrong_password: "That password isn't right.",
  open_dispute: 'You have an open dispute. We need to settle it before your account can be deleted.',
  admin: "Admin accounts can't be deleted here.",
  error: 'Something went wrong and your account was not deleted. Please try again.',
}

// Doesn't sign out here: the form then loads /auth/signout in full, so nothing
// from the old session is left on screen.
export async function deleteMyAccount(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const { data: { user } } = await createClient().auth.getUser()
  if (!user) return { ok: false, error: 'Please sign in.' }
  const password = (formData.get('password') as string) || ''
  if (!password) return { ok: false, error: 'Enter your password.' }

  const result = await deleteAccount(user, password)
  return result === 'ok' ? { ok: true } : { ok: false, error: MESSAGES[result] }
}
