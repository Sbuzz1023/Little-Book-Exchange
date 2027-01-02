export type ReportKind = 'chat' | 'listing' | 'review' | 'member'
export type ReportReason = 'harassment' | 'offensive' | 'scam' | 'no_show' | 'other'

export const REPORT_REASONS: Record<ReportReason, string> = {
  harassment: 'Harassment or threats',
  offensive: 'Offensive content',
  scam: 'Scam or dishonest',
  no_show: "Didn't show up",
  other: 'Something else',
}
