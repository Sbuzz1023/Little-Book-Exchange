import type { EnrichedDispute } from './disputeEnrichment'
import { REPORT_REASONS, type AdminReport } from './reports/types'

export type Fault = 'buyer' | 'seller' | 'both' | 'none'
export type FaultEntry = { key: string; at: string; text: string; note: string }

export const REPEAT_OFFENDER_AT = 2

// Every time an admin decided a member was in the wrong: disputes where they
// were marked at fault, and reports about them that were acted on. Newest first.
export function buildFaults(disputes: EnrichedDispute[], reports: AdminReport[]): Record<string, FaultEntry[]> {
  const faults: Record<string, FaultEntry[]> = {}
  const add = (userId: string | null, entry: FaultEntry) => { if (userId) (faults[userId] ??= []).push(entry) }

  for (const d of disputes) {
    const entry = { key: d.id, at: d.resolvedAt ?? d.createdAt, note: d.faultNote }
    if (d.fault === 'buyer' || d.fault === 'both') add(d.buyerId, { ...entry, text: `${d.bookTitle} · with ${d.sellerName}` })
    if (d.fault === 'seller' || d.fault === 'both') add(d.sellerId, { ...entry, text: `${d.bookTitle} · with ${d.buyerName}` })
  }
  for (const r of reports) {
    if (r.status === 'actioned') {
      add(r.reportedId, { key: r.id, at: r.createdAt, note: '', text: `Report: ${REPORT_REASONS[r.reason]} · from ${r.reporterName}` })
    }
  }
  for (const list of Object.values(faults)) list.sort((a, b) => b.at.localeCompare(a.at))
  return faults
}
