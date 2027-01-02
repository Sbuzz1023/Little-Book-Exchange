export type ReportKind = 'chat' | 'listing' | 'review' | 'member'
export type ReportReason = 'harassment' | 'offensive' | 'scam' | 'no_show' | 'other'

export const REPORT_REASONS: Record<ReportReason, string> = {
  harassment: 'Harassment or threats',
  offensive: 'Offensive content',
  scam: 'Scam or dishonest',
  no_show: "Didn't show up",
  other: 'Something else',
}

export type ReportStatus = 'open' | 'actioned' | 'dismissed'

// What file_report() saved of the content, by kind. Empty for a member report.
export type ReportSnapshot = {
  messages?: { sender: 'reporter' | 'reported'; body: string; at: string }[]
  title?: string; author?: string; description?: string | null; bundle_name?: string | null; photos?: string[]
  rating?: number; text?: string | null
}

export type AdminReport = {
  id: string
  kind: ReportKind
  targetId: string
  reason: ReportReason
  note: string
  snapshot: ReportSnapshot
  status: ReportStatus
  createdAt: string
  adminReadAt: string | null
  reporterId: string | null
  reporterName: string
  reportedId: string | null
  reportedName: string
  reportedSuspended: boolean
}

export const REPORT_STATUS: Record<ReportStatus, string> = { open: 'Open', actioned: 'Action taken', dismissed: 'Dismissed' }

// One row of admin_member_records(), plus the current suspension's reason.
export type MemberRecord = {
  disputesFiled: number
  disputesAgainst: number
  reportsFiled: number
  reportsAgainst: number
  blockedBy: number
  isRepeat: boolean
  suspendedAt: string | null
  suspendedReason: string | null
}
