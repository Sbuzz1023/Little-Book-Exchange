'use server'

import { createClient } from '@/lib/supabase/server'
import { requireAdmin } from './libraryLocations'
import type { Fault } from '@/lib/faults'

type Result = { ok: boolean; error?: string }

const ERRORS: Record<string, string> = {
  not_allowed: 'Not authorized.',
  not_found: 'Not found. Refresh and try again.',
  already_settled: 'This dispute was already settled. Refresh to see the result.',
  already_closed: 'This report was already closed. Refresh to see the result.',
  cannot_continue: "They can't finish this exchange, because one of them is blocked or suspended. Choose Complete or Cancel.",
  confirmed_exchange: 'This book is in a confirmed exchange. Settle that first.',
  sold: 'This book has already been exchanged.',
  is_admin: "Admins can't be suspended. Remove their admin access first.",
  fault_required: 'Choose who was at fault first.',
  reason_required: 'Please give a reason.',
  wrong_status: "That isn't possible right now. Refresh and try again.",
}

// Each database function checks admin access itself; requireAdmin is the
// quick, friendly failure.
async function run(fn: string, args: Record<string, unknown>): Promise<Result> {
  const supabase = createClient()
  const admin = await requireAdmin(supabase)
  if (!admin.ok) return { ok: false, error: admin.error }

  const { data, error } = await supabase.rpc(fn, args)
  if (!error && data === 'ok') return { ok: true }
  if (error) console.error(`${fn} failed`, error)
  return { ok: false, error: ERRORS[data as string] ?? 'Something went wrong. Please try again.' }
}

export async function settleDispute(
  id: string, outcome: 'completed' | 'cancelled' | 'dismissed' | 'closed', fault: Fault, note: string
): Promise<Result> {
  return run('admin_settle_with_fault', { p_dispute_id: id, p_outcome: outcome, p_fault: fault, p_note: note })
}

export async function setDisputeFault(id: string, fault: Fault, note: string): Promise<Result> {
  return run('admin_set_dispute_fault', { p_dispute_id: id, p_fault: fault, p_note: note })
}

export async function setDisputeCounts(id: string, counts: boolean): Promise<Result> {
  return run('admin_set_dispute_counts', { p_dispute_id: id, p_counts: counts })
}

export async function setSuspended(userId: string, suspended: boolean, reason?: string): Promise<Result> {
  return run('admin_set_suspended', { p_user: userId, p_suspended: suspended, p_reason: reason ?? null })
}

export async function closeReport(id: string, status: 'actioned' | 'dismissed'): Promise<Result> {
  return run('admin_close_report', { p_report_id: id, p_status: status })
}

export async function changeReportResult(id: string, status: 'actioned' | 'dismissed'): Promise<Result> {
  return run('admin_change_report_result', { p_report_id: id, p_status: status })
}

export async function takeDownListing(id: string): Promise<Result> {
  return run('admin_take_down_listing', { p_listing_id: id })
}

export async function markReportsRead(ids: string[]): Promise<Result> {
  if (ids.length === 0) return { ok: true }
  const supabase = createClient()
  const admin = await requireAdmin(supabase)
  if (!admin.ok) return { ok: false, error: admin.error }
  const { error } = await supabase.from('reports').update({ admin_read_at: new Date().toISOString() }).in('id', ids)
  return error ? { ok: false, error: error.message } : { ok: true }
}

export type ChatMessage = { sender_id: string | null; body: string; kind: string; created_at: string }
export type MemberHistoryData = {
  credits: { id: string; amount: number; reason: string; title: string | null; created_at: string }[]
  exchanges: { id: string; role: 'buyer' | 'seller'; other: string | null; title: string | null; status: string; at: string }[]
}

async function read<T>(fn: string, args: Record<string, unknown>): Promise<{ data: T | null; error?: string }> {
  const supabase = createClient()
  const admin = await requireAdmin(supabase)
  if (!admin.ok) return { data: null, error: admin.error }
  const { data, error } = await supabase.rpc(fn, args)
  if (error) console.error(`${fn} failed`, error)
  return error || !data ? { data: null, error: 'Something went wrong. Please try again.' } : { data: data as T }
}

// Only works for a chat with a dispute or a report; the database checks.
export async function readChat(conversationId: string): Promise<Result & { messages?: ChatMessage[] }> {
  const { data, error } = await read<ChatMessage[]>('admin_read_chat', { p_conversation_id: conversationId })
  return data ? { ok: true, messages: data } : { ok: false, error }
}

export async function getMemberHistory(userId: string): Promise<Result & { history?: MemberHistoryData }> {
  const { data, error } = await read<MemberHistoryData>('admin_member_history', { p_user: userId })
  return data ? { ok: true, history: data } : { ok: false, error }
}
