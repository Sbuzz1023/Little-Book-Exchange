import 'server-only'
import { createServiceRoleClient } from '@/lib/supabase/serviceRole'
import { sendEmail } from '@/lib/email/resend'
import { REPORT_REASONS, type ReportKind, type ReportReason } from './types'

// Emails every admin about a new report, at most once: admin_notified_at is
// claimed before sending, so a retry can't send it again. Best-effort, since
// the report is in Admin > Reports either way. Never names the reporter.
export async function notifyAdminsOfReport(reportId: string): Promise<boolean> {
  const admin = createServiceRoleClient()
  const { data: claimed } = await admin
    .from('reports')
    .update({ admin_notified_at: new Date().toISOString() })
    .eq('id', reportId)
    .is('admin_notified_at', null)
    .select('id, kind, reason, note')
    .maybeSingle<{ id: string; kind: ReportKind; reason: ReportReason; note: string }>()
  if (!claimed) return false

  const reason = REPORT_REASONS[claimed.reason]
  const { data: admins } = await admin.from('profiles').select('email').eq('is_admin', true)
  for (const a of admins ?? []) {
    if (!a.email) continue
    try {
      await sendEmail({
        to: a.email,
        subject: `New report: ${reason}`,
        text: `A member reported a ${claimed.kind}.\n\nReason: ${reason}\n${claimed.note ? `Note: ${claimed.note}\n` : ''}\nOpen Admin > Reports to see it.`,
      })
    } catch (err) {
      console.error('notifyAdminsOfReport: email failed for an admin', err)
    }
  }
  return true
}
