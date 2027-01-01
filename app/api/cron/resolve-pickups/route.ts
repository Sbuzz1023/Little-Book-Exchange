import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/serviceRole'
import { purgeMemberPhotos } from '@/lib/account/purgePhotos'

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const supabase = createServiceRoleClient()

  const { data: candidates, error } = await supabase
    .from('conversations')
    .select('id')
    .eq('exchange_status', 'confirmed')
    .or('seller_picked_up_at.not.is.null,buyer_picked_up_at.not.is.null')

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  let resolved = 0
  for (const row of candidates ?? []) {
    const { data: result } = await supabase.rpc('resolve_pickup', { p_conversation_id: row.id })
    if (result === 'completed_auto_timeout') resolved++
  }

  // Photos that couldn't be removed when a member deleted their account.
  let photosPurged = 0
  const { data: leftovers } = await supabase
    .from('profiles').select('id')
    .not('deleted_at', 'is', null).is('photos_purged_at', null).limit(20)
  for (const row of leftovers ?? []) {
    try {
      if (await purgeMemberPhotos(row.id)) photosPurged++
    } catch (err) {
      console.error('cron: photo cleanup failed', err)
    }
  }

  return NextResponse.json({ checked: candidates?.length ?? 0, resolved, photosPurged })
}
