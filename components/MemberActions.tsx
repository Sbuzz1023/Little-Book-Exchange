'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ReportKind } from '@/lib/reports/types'
import ReportDialog from './ReportDialog'
import BlockDialog from './BlockDialog'
import './safety.css'

// The quiet "Report" and "Block" links beside another member's content. Only
// render it for signed-in viewers, and never on their own content.
export default function MemberActions({ kind, targetId, memberId, memberName, canBlock = true, disputeHref }: {
  kind: ReportKind
  targetId: string
  memberId: string
  memberName: string
  canBlock?: boolean
  // Set while an exchange between them is unfinished.
  disputeHref?: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState<'report' | 'block' | null>(null)
  const close = () => setOpen(null)

  function afterBlock() {
    close()
    // A blocked member's book is hidden, so its page no longer exists for them.
    if (kind === 'listing') router.push('/listings')
    router.refresh()
  }

  return (
    <span className="safety-links">
      <button type="button" className="safety-link" onClick={() => setOpen('report')}>Report</button>
      {canBlock && kind !== 'review' && (
        <button type="button" className="safety-link" onClick={() => setOpen('block')}>Block</button>
      )}
      {open === 'report' && (
        <ReportDialog kind={kind} targetId={targetId} memberId={memberId} memberName={memberName}
          canBlock={canBlock} disputeHref={disputeHref} onClose={close} onBlocked={afterBlock} />
      )}
      {open === 'block' && <BlockDialog memberId={memberId} memberName={memberName} onClose={close} onBlocked={afterBlock} />}
    </span>
  )
}
