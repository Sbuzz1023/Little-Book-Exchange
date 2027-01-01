import { NextRequest, NextResponse } from 'next/server'

export async function GET(request: NextRequest) {
  try {
    const { createClient } = await import('@/lib/supabase/server')
    const supabase = createClient()
    await supabase.auth.signOut()
  } catch {}

  // Sent here by the delete account page. The account no longer exists, so the
  // sign-out above can fail and leave its cookies behind: drop them directly.
  const deleted = request.nextUrl.searchParams.get('account_deleted') === '1'
  const url = new URL(deleted ? '/?account_deleted=1' : '/', request.url)
  const response = NextResponse.redirect(url)
  response.cookies.delete('lbe_demo_user')
  if (deleted) {
    for (const { name } of request.cookies.getAll()) {
      if (name.startsWith('sb-')) response.cookies.delete(name)
    }
  }
  return response
}
