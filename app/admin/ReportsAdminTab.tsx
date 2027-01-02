'use client'
import { useEffect, useRef, useState } from 'react'
import { markReportsRead } from '@/lib/actions/adminSafety'
import { isReportUnread } from '@/lib/adminUnread'
import type { AdminReport } from '@/lib/reports/types'
import ReportRow from './ReportRow'

export default function ReportsAdminTab({ reports, loaded, onChanged, onOpenChat }: {
  reports: AdminReport[]
  loaded: boolean
  onChanged: () => void
  onOpenChat: (userId: string) => void
}) {
  const [filter, setFilter] = useState<'active' | 'history'>('active')
  const alreadyMarked = useRef<Set<string>>(new Set())

  // Reports are shown in full, so being on screen is the read event (same as disputes).
  useEffect(() => {
    if (!loaded) return
    const unread = reports.filter(r => isReportUnread(r.status, r.adminReadAt) && !alreadyMarked.current.has(r.id)).map(r => r.id)
    if (unread.length === 0) return
    for (const id of unread) alreadyMarked.current.add(id)
    markReportsRead(unread).then(() => onChanged())
  }, [reports, loaded, onChanged])

  const shown = reports.filter(r => (r.status === 'open') === (filter === 'active'))

  return (
    <div>
      <div className="flex gap-2 mb-3">
        {(['active', 'history'] as const).map(f => (
          <button key={f} type="button" onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-full font-extrabold text-[12px] border-2 transition-colors ${filter === f ? 'bg-bk-orange border-bk-orange text-white' : 'bg-white border-[#e2e8f0] text-[#64748b]'}`}>
            {f === 'active' ? 'Active' : 'History'}
          </button>
        ))}
      </div>
      {!loaded ? (
        <p className="font-bold text-[13px]" style={{ color: '#64748b' }}>Loading reports...</p>
      ) : shown.length === 0 ? (
        <p className="font-bold text-[13px]" style={{ color: '#64748b' }}>{filter === 'active' ? 'No active reports.' : 'No history yet.'}</p>
      ) : (
        <div className="flex flex-col" style={{ gap: 12 }}>
          {shown.map(r => <ReportRow key={r.id} report={r} onChanged={onChanged} onOpenChat={onOpenChat} />)}
        </div>
      )}
    </div>
  )
}
