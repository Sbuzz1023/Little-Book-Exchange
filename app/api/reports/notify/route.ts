import { NextResponse } from 'next/server'
import { userFromBearer } from '@/lib/supabase/fromBearer'
import { createServiceRoleClient } from '@/lib/supabase/serviceRole'
import { notifyAdminsOfReport } from '@/lib/reports/notifyAdmins'

// Called by the iPhone app right after file_report succeeds. The website calls
// notifyAdminsOfReport from its server action instead. Members can't read
// reports, so the service role checks who filed it.
export async function POST(request: Request) {
  const auth = await userFromBearer(request)
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json().catch(() => ({}))
  const reportId = typeof body?.report_id === 'string' ? body.report_id : ''
  const { data: own } = await createServiceRoleClient()
    .from('reports').select('id').eq('id', reportId).eq('reporter_id', auth.user.id).maybeSingle()
  if (!own) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  return NextResponse.json({ sent: await notifyAdminsOfReport(reportId) })
}
