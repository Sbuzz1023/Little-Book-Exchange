'use server'

import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { friendlyDbError } from '@/lib/friendlyDbError'
import { notifyAdminsOfDispute } from '@/lib/disputes/notifyAdmins'
import { notifyAdminsOfReport } from '@/lib/reports/notifyAdmins'
import type { ReportKind, ReportReason } from '@/lib/reports/types'

type Result = { ok: boolean; error?: string }

const SIGN_IN: Result = { ok: false, error: 'Please sign in.' }

function isDemo(): boolean {
  return !process.env.NEXT_PUBLIC_SUPABASE_URL?.startsWith('http') || !!cookies().get('lbe_demo_user')
}

async function signedInClient() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return user ? supabase : null
}

const REPORT_FAILED = 'Could not send your report. Please try again.'
const REPORT_ERRORS: Record<string, string> = {
  not_found: "That isn't there any more.",
  not_allowed: "You can't report this.",
  note_required: 'Please tell us what happened.',
  already_open: "You've already reported this. We're looking into it.",
  too_many: "You've sent a lot of reports today. Please message support instead.",
}

export async function reportContent(
  input: { kind: ReportKind; targetId: string; reason: ReportReason; note: string }
): Promise<Result> {
  if (isDemo()) return { ok: true }
  const supabase = await signedInClient()
  if (!supabase) return SIGN_IN

  const { data, error } = await supabase.rpc('file_report', {
    p_kind: input.kind, p_target_id: input.targetId, p_reason: input.reason, p_note: input.note,
  })
  const result = data as { status: string; id?: string } | null
  if (error || !result) return { ok: false, error: friendlyDbError(error?.message, REPORT_FAILED) }
  if (result.status !== 'ok' || !result.id) return { ok: false, error: REPORT_ERRORS[result.status] ?? REPORT_FAILED }

  // Best-effort: the report is saved and shows in the admin panel either way.
  try { await notifyAdminsOfReport(result.id) } catch {}
  return { ok: true }
}

// Null when it couldn't be checked.
export async function getBlockPreview(memberId: string): Promise<{ requested: number; confirmed: number } | null> {
  if (isDemo()) return { requested: 0, confirmed: 0 }
  const supabase = await signedInClient()
  if (!supabase) return null
  const { data } = await supabase.rpc('block_preview', { p_member: memberId })
  return data as { requested: number; confirmed: number } | null
}

export async function blockMember(memberId: string): Promise<Result> {
  if (isDemo()) return { ok: true }
  const supabase = await signedInClient()
  if (!supabase) return SIGN_IN

  const { data, error } = await supabase.rpc('block_member', { p_member: memberId })
  const result = data as { status: string; dispute_ids?: string[] } | null
  if (error || !result) return { ok: false, error: friendlyDbError(error?.message, 'Could not block this member. Please try again.') }
  if (result.status !== 'ok') return { ok: false, error: "You can't block this member." }

  for (const id of result.dispute_ids ?? []) {
    try { await notifyAdminsOfDispute(id) } catch {}
  }
  // No revalidatePath: it would re-render a listing page, now hidden, as "not
  // found" under the open dialog. The screens refresh when it closes.
  return { ok: true }
}

export async function unblockMember(memberId: string): Promise<Result> {
  if (isDemo()) return { ok: true }
  const supabase = await signedInClient()
  if (!supabase) return SIGN_IN

  const { error } = await supabase.rpc('unblock_member', { p_member: memberId })
  if (error) return { ok: false, error: friendlyDbError(error.message, 'Could not unblock this member. Please try again.') }
  return { ok: true }
}
