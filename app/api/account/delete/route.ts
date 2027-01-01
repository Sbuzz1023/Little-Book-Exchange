import { NextResponse } from 'next/server'
import { userFromBearer } from '@/lib/supabase/fromBearer'
import { deleteAccount, type DeleteResult } from '@/lib/account/deleteAccount'

const HTTP_STATUS: Record<DeleteResult, number> = { ok: 200, wrong_password: 403, open_dispute: 409, admin: 409, error: 500 }

// The iPhone app's "Delete my account". The website uses its own server
// action (app/profile/delete/actions.ts) with the same deleteAccount().
// A 401 on a retry means the first try worked: the app should sign out.
export async function POST(request: Request) {
  const auth = await userFromBearer(request)
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json().catch(() => null)
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!password) return NextResponse.json({ error: 'Enter your password.' }, { status: 400 })

  const status = await deleteAccount(auth.user, password)
  return NextResponse.json({ status }, { status: HTTP_STATUS[status] })
}
