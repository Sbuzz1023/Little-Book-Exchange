'use client'
import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import { adminUpdateReview, adminDeleteReview } from '@/lib/actions/reviews'
import { adminUpdateUserCredits } from '@/lib/actions/admin'
import { openAdminChat } from '@/lib/actions/emailAdmin'
import LocationsAdminTab from './LocationsAdminTab'
import EmailsAdminTab from './EmailsAdminTab'
import DisputesAdminTab from './DisputesAdminTab'
import DisputeRow from './DisputeRow'
import ReportsAdminTab from './ReportsAdminTab'
import { reportHeadline } from './ReportRow'
import { buildFaults, REPEAT_OFFENDER_AT } from '@/lib/faults'
import MemberHistory from './MemberHistory'
import SuspendButton from './SuspendButton'
import { REPORT_REASONS, REPORT_STATUS, type AdminReport, type MemberRecord } from '@/lib/reports/types'
import { enrichDisputes, buildDisputeTally, type EnrichedDispute, type RawDispute, type ConversationParticipants } from '@/lib/disputeEnrichment'
import { hasUnreadMessage, isDisputeUnread, isReportUnread } from '@/lib/adminUnread'
import { computeUserBookStats } from '@/lib/userBookStats'
import { normalizeCity } from '@/lib/normalizeCity'
import { bucketActivity, type ActivityPeriod, type ActivityBucket } from '@/lib/activityBuckets'
import { displayName, DELETED_USER } from '@/lib/displayName'
import { buildRecentActivity, type RecentActivityEvent, type RecentActivityItem } from '@/lib/recentActivity'

// ─── Types ───────────────────────────────────────────────────────────────────

// Row shape returned by the admin_list_users RPC.
type AdminUserRow = {
  id: string; username: string | null; email: string | null; city: string | null; state: string | null
  zip: string | null; created_at: string | null; is_admin: boolean | null; credits: number | null
}

// Row shape returned by the admin_member_records RPC.
type MemberRecordRow = {
  user_id: string; disputes_filed: number; disputes_against: number; reports_filed: number
  reports_against: number; blocked_by: number; is_repeat: boolean; suspended_at: string | null
}

type Tab = 'dashboard' | 'users' | 'locations' | 'reviews' | 'emails' | 'disputes' | 'reports'
type User = {
  id: string
  username: string
  email: string
  joined: string
  booksPosted: number
  booksSold: number
  booksBought: number
  credits: number
  status: string
  city: string
  state: string
  zip: string
  bio: string
  reviews: number
  is_admin: boolean
  createdAt: string // full ISO timestamp — `joined` above is date-only, for display; this is for the Recent Activity feed's time-ago math
}
type Review = {
  id: string
  reviewer: string
  book: string
  rating: number
  text: string
  date: string
  createdAt: string // full ISO timestamp, same reason as User.createdAt above
  flagged: boolean
}

// ─── Simple SVG bar chart ────────────────────────────────────────────────────

function ActivityChart({ data }: { data: ActivityBucket[] }) {
  const max = Math.max(...data.flatMap(d => [d.posts, d.signups, d.trades])) || 1
  const W = 560, H = 140, pad = 32
  const step = (W - pad * 2) / (data.length - 1)
  const bw = 10

  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H + 44}`} className="w-full min-w-[340px]" style={{ fontFamily: 'Nunito, sans-serif' }}>
        {/* Grid lines */}
        {[0.25, 0.5, 0.75, 1].map(r => (
          <line key={r} x1={pad} x2={W - pad} y1={H - H * r} y2={H - H * r}
            stroke="#f1f5f9" strokeWidth="1" />
        ))}
        {/* Bars */}
        {data.map((d, i) => {
          const x = pad + i * step
          const ph = (d.posts   / max) * H
          const sh = (d.signups / max) * H
          const th = (d.trades  / max) * H
          return (
            <g key={`${d.label}-${i}`}>
              <rect x={x - bw * 1.5 - 1} y={H - ph} width={bw} height={ph} fill="#f97316" rx="2" opacity="0.9" />
              <rect x={x - bw * 0.5}      y={H - sh} width={bw} height={sh} fill="#0d9488" rx="2" opacity="0.9" />
              <rect x={x + bw * 0.5 + 1}  y={H - th} width={bw} height={th} fill="#8b5cf6" rx="2" opacity="0.9" />
              <text x={x} y={H + 16} textAnchor="middle" fontSize="9" fill="#94a3b8">{d.label}</text>
            </g>
          )
        })}
        {/* Legend */}
        {[['#f97316','Posts'],['#0d9488','Sign-ups'],['#8b5cf6','Trades']].map(([c,l],i) => (
          <g key={l} transform={`translate(${pad + i * 110}, ${H + 30})`}>
            <rect width="10" height="10" fill={c} rx="2" y="-1" />
            <text x="14" fontSize="10" fill="#64748b" dominantBaseline="middle" dy="4">{l}</text>
          </g>
        ))}
      </svg>
    </div>
  )
}

// ─── Stat card ───────────────────────────────────────────────────────────────

function StatCard({ icon, label, value, sub, color }: { icon: string; label: string; value: string | number; sub?: string; color: string }) {
  return (
    <div className="bg-white rounded-2xl p-5 border border-[#f1f5f9] shadow-sm flex items-start gap-4">
      <div className={`w-11 h-11 rounded-xl flex items-center justify-center text-xl shrink-0`} style={{ background: color + '18' }}>
        {icon}
      </div>
      <div>
        <div className="text-[11px] font-bold text-[#94a3b8] uppercase tracking-wider mb-0.5">{label}</div>
        <div className="text-[26px] font-black text-[#1e293b] leading-none">{value}</div>
        {sub && <div className="text-[11px] font-semibold text-[#94a3b8] mt-1">{sub}</div>}
      </div>
    </div>
  )
}

// ─── User Locations Chart ────────────────────────────────────────────────────

type LocationView = 'city' | 'state' | 'zip'

function UserLocationsChart({ users }: { users: User[] }) {
  const [view, setView] = useState<LocationView>('city')

  const data = useMemo(() => {
    const counts: Record<string, number> = {}
    users.forEach(u => {
      let key = ''
      if (view === 'city') {
        // Normalized so e.g. "Arroyo Grande" and "Arroyo grande" (a stray
        // mistyped/legacy profile) count as the same city instead of
        // splitting into two bars.
        key = normalizeCity(u.city)
      } else if (view === 'state') {
        key = u.state || '(no state)'
      } else {
        key = u.zip || '(no zip)'
      }
      counts[key] = (counts[key] ?? 0) + 1
    })
    return Object.entries(counts)
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count)
  }, [users, view])

  const max = Math.max(...data.map(d => d.count), 1)
  const BAR_COLORS = ['#f97316','#0d9488','#8b5cf6','#3b82f6','#ec4899','#eab308','#14b8a6']

  return (
    <div className="bg-white rounded-2xl p-5 border border-[#f1f5f9] shadow-sm">
      <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
        <h3 className="font-black text-[15px] text-[#1e293b]">User Locations</h3>
        <div className="flex gap-1.5">
          {(['city','state','zip'] as LocationView[]).map(v => (
            <button key={v} onClick={() => setView(v)}
              className={`px-3 py-1 rounded-full text-[11px] font-extrabold border-2 capitalize transition-colors ${view === v ? 'bg-bk-orange border-bk-orange text-white' : 'bg-white border-[#e2e8f0] text-[#64748b] hover:border-bk-orange'}`}>
              {v === 'zip' ? 'Zip Code' : v === 'city' ? 'City' : 'State'}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2.5">
        {data.map(({ label, count }, i) => (
          <div key={label} className="flex items-center gap-3">
            <div className="w-[130px] text-[12px] font-bold text-[#334155] truncate shrink-0 text-right">{label}</div>
            <div className="flex-1 h-7 bg-[#f1f5f9] rounded-full overflow-hidden relative">
              <div
                className="h-full rounded-full transition-all duration-500 flex items-center"
                style={{ width: `${(count / max) * 100}%`, background: BAR_COLORS[i % BAR_COLORS.length] }}
              />
            </div>
            <div className="w-8 text-[13px] font-extrabold shrink-0" style={{ color: BAR_COLORS[i % BAR_COLORS.length] }}>
              {count}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 pt-3 border-t border-[#f1f5f9] flex items-center justify-between text-[11px] font-bold text-[#94a3b8]">
        <span>{users.length} total users</span>
        <span>{data.length} unique {view === 'state' ? 'states' : view === 'city' ? 'cities' : 'zip codes'}</span>
      </div>
    </div>
  )
}

// ─── Activity card (real data, with a daily/weekly/monthly/yearly toggle) ────

const ACTIVITY_PERIODS: ActivityPeriod[] = ['daily', 'weekly', 'monthly', 'yearly']

function ActivityCard({ rawActivity }: { rawActivity: { posts: string[]; signups: string[]; trades: string[] } }) {
  const [period, setPeriod] = useState<ActivityPeriod>('weekly')
  const data = useMemo(() => bucketActivity(period, rawActivity), [period, rawActivity])

  return (
    <div className="bg-white rounded-2xl p-5 border border-[#f1f5f9] shadow-sm">
      <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
        <h3 className="font-black text-[15px] text-[#1e293b]">Activity</h3>
        <div className="flex gap-1.5">
          {ACTIVITY_PERIODS.map(p => (
            <button key={p} onClick={() => setPeriod(p)}
              className={`px-3 py-1 rounded-full text-[11px] font-extrabold border-2 capitalize transition-colors ${period === p ? 'bg-bk-orange border-bk-orange text-white' : 'bg-white border-[#e2e8f0] text-[#64748b] hover:border-bk-orange'}`}>
              {p}
            </button>
          ))}
        </div>
      </div>
      <ActivityChart data={data} />
    </div>
  )
}

// ─── Dashboard tab ───────────────────────────────────────────────────────────

function Dashboard({ users, pendingLocationReports, reviews, activeListingsCount, rawActivity, recentActivity }: { users: User[]; pendingLocationReports: number; reviews: Review[]; activeListingsCount: number; rawActivity: { posts: string[]; signups: string[]; trades: string[] }; recentActivity: RecentActivityItem[] }) {
  const totalCredits = users.reduce((s, u) => s + u.credits, 0)
  const totalTrades  = users.reduce((s, u) => s + u.booksSold, 0)
  const pendingReports = pendingLocationReports
  const flaggedReviews = reviews.filter(r => r.flagged).length

  const activityIcon: Record<string, string> = { signup:'👤', post:'📚', trade:'🔄', report:'📍', review:'⭐' }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-[22px] text-[#1e293b] mb-4">Overview</h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard icon="👥" label="Total Users"         value={users.length}   sub={`${users.filter(u=>u.status==='active').length} active`}      color="#0d9488" />
          <StatCard icon="📚" label="Active Listings"     value={activeListingsCount} sub={`${totalTrades} traded`}                                   color="#f97316" />
          <StatCard icon="🪙" label="Credits in Circ."   value={totalCredits}    sub="across all users"                                              color="#8b5cf6" />
          <StatCard icon="⚠️" label="Needs Attention"    value={pendingReports + flaggedReviews} sub={`${pendingReports} reports · ${flaggedReviews} reviews`} color="#ef4444" />
        </div>
      </div>

      <ActivityCard rawActivity={rawActivity} />

      <UserLocationsChart users={users} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recent activity */}
        <div className="bg-white rounded-2xl p-5 border border-[#f1f5f9] shadow-sm">
          <h3 className="font-black text-[15px] text-[#1e293b] mb-3">Recent Activity</h3>
          <div className="space-y-2">
            {recentActivity.length === 0 ? (
              <p className="font-semibold text-[13px]" style={{ color: '#ccc' }}>No activity yet.</p>
            ) : (
              recentActivity.map((a, i) => (
                <div key={i} className="flex items-center gap-3 py-1.5">
                  <span className="text-[17px] w-7 text-center shrink-0">{activityIcon[a.type]}</span>
                  <span className="font-semibold text-[13px] text-[#334155] flex-1">{a.text}</span>
                  <span className="text-[11px] font-bold text-[#94a3b8] shrink-0">{a.timeAgo}</span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Top users */}
        <div className="bg-white rounded-2xl p-5 border border-[#f1f5f9] shadow-sm">
          <h3 className="font-black text-[15px] text-[#1e293b] mb-3">Top Users by Credits</h3>
          <div className="space-y-2">
            {[...users].sort((a,b) => b.credits - a.credits).slice(0,6).map((u,i) => (
              <div key={u.id} className="flex items-center gap-3">
                <span className="w-6 text-[11px] font-extrabold text-[#94a3b8] text-right">{i+1}</span>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-[13px] text-[#334155] truncate">{u.username}</div>
                  <div className="h-1.5 bg-[#f1f5f9] rounded-full mt-1 overflow-hidden">
                    {/* `|| 1` keeps this from rendering NaN% when every user is at 0 credits — the state right after the credit-ledger migration first runs. */}
                    <div className="h-full bg-bk-orange rounded-full" style={{ width: `${(u.credits / (users[0].credits || 1) * 100).toFixed(0)}%` }} />
                  </div>
                </div>
                <span className="font-extrabold text-[13px] text-bk-orange shrink-0">{u.credits} cr</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Users tab ───────────────────────────────────────────────────────────────

export function formatDisputeCounts(t: { filed: number; against: number }): string {
  return `${t.filed} filed · ${t.against} against`
}

export function formatDisputeTally(t?: { filed: number; against: number }): string {
  if (!t || (t.filed === 0 && t.against === 0)) return '—'
  return formatDisputeCounts(t)
}

export function UsersTab({
  users,
  setUsers,
  toggleAdmin,
  disputeTally,
  enrichedDisputes,
  disputesLoaded,
  onDisputesChanged,
  records = {},
  reports = [],
}: {
  users: User[]
  setUsers: React.Dispatch<React.SetStateAction<User[]>>
  toggleAdmin: (id: string, current: boolean) => void
  disputeTally: Record<string, { filed: number; against: number }>
  enrichedDisputes: EnrichedDispute[]
  disputesLoaded: boolean
  onDisputesChanged: () => void
  records?: Record<string, MemberRecord>
  reports?: AdminReport[]
}) {
  const [search, setSearch] = useState('')
  const [editTarget, setEditTarget] = useState<User | null>(null)
  const [form, setForm] = useState<User | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  const [worstFirst, setWorstFirst] = useState(false)
  const faults = useMemo(() => buildFaults(enrichedDisputes, reports), [enrichedDisputes, reports])
  const faultCount = (id: string) => faults[id]?.length ?? 0

  const filtered = useMemo(() =>
    users.filter(u =>
      u.username.toLowerCase().includes(search.toLowerCase()) ||
      u.email.toLowerCase().includes(search.toLowerCase()) ||
      u.city.toLowerCase().includes(search.toLowerCase())
    ), [users, search])
  const shown = worstFirst ? [...filtered].sort((a, b) => faultCount(b.id) - faultCount(a.id)) : filtered

  function openEdit(u: User) { setEditTarget(u); setForm({ ...u }); setSaveError(null) }

  async function saveEdit() {
    if (!form) return
    // Credits are the one field that actually persists (everything else in this
    // modal is local-state-only by design). If the write fails, say so instead
    // of showing the new balance as if it saved.
    if (editTarget && form.credits !== editTarget.credits) {
      const result = await adminUpdateUserCredits(form.id, form.credits)
      if (!result.ok) {
        setSaveError(result.error ?? 'Failed to update credits.')
        return
      }
    }
    setSaveError(null)
    setUsers(prev => prev.map(u => u.id === form.id ? form : u))
    setEditTarget(null)
  }

  const userDisputes = form
    ? enrichedDisputes.filter(d => d.reporterId === form.id || d.otherPartyId === form.id)
    : []
  const userReports = form ? reports.filter(r => r.reporterId === form.id || r.reportedId === form.id) : []
  const cardRecord = form ? records[form.id] : undefined
  const cardTally = form ? (disputeTally[form.id] ?? { filed: 0, against: 0 }) : { filed: 0, against: 0 }

  return (
    <div>
      <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
        <h2 className="font-display text-[22px] text-[#1e293b]">Users <span className="text-[#94a3b8] font-bold text-[16px] ml-1">({users.length})</span></h2>
        <input
          value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Search users…"
          className="border-2 border-[#e2e8f0] rounded-xl px-3 py-2 font-bold text-[13px] focus:outline-none focus:border-bk-orange w-[220px]"
        />
      </div>

      <div className="bg-white rounded-2xl border border-[#f1f5f9] shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-[#f1f5f9] bg-[#f8fafc]">
                {['User','City','State','Books','Sold','Bought','Credits','Reviews','Disputes','At fault','Status','Admin'].map(h => (
                  <th key={h} aria-sort={h === 'At fault' && worstFirst ? 'descending' : undefined}
                    className="px-4 py-3 text-left text-[11px] font-extrabold text-[#94a3b8] uppercase tracking-wider whitespace-nowrap">
                    {h !== 'At fault' ? h : (
                      <button type="button" onClick={() => setWorstFirst(w => !w)} title="Sort by most faults"
                        className="uppercase tracking-wider font-extrabold underline" style={{ color: worstFirst ? '#dc2626' : '#64748b' }}>
                        At fault {worstFirst ? '▼' : '↕'}
                      </button>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map(u => (
                <tr key={u.id} onClick={() => openEdit(u)} style={{ cursor: 'pointer' }}
                  className="border-b border-[#f8fafc] hover:bg-[#fafafa] transition-colors">
                  <td className="px-4 py-3">
                    <div className="font-black text-[13px] text-[#1e293b]">{u.username}
                      {records[u.id]?.isRepeat && <span className="ml-2 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#fef3c7] text-[#b45309] whitespace-nowrap inline-block">Several complaints</span>}
                      {faultCount(u.id) >= REPEAT_OFFENDER_AT && <span className="ml-2 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#dc2626] text-white whitespace-nowrap inline-block">Repeat offender</span>}
                    </div>
                    <div className="text-[11px] text-[#94a3b8] font-semibold">{u.email}</div>
                    <div className="text-[10px] text-[#cbd5e1] font-semibold">Joined {u.joined}</div>
                  </td>
                  <td className="px-4 py-3 text-[12px] font-semibold text-[#64748b] whitespace-nowrap">{u.city}</td>
                  <td className="px-4 py-3 text-[12px] font-semibold text-[#64748b] whitespace-nowrap">{u.state}</td>
                  <td className="px-4 py-3 text-[13px] font-extrabold text-[#f97316] text-center">{u.booksPosted}</td>
                  <td className="px-4 py-3 text-[13px] font-extrabold text-[#0d9488] text-center">{u.booksSold}</td>
                  <td className="px-4 py-3 text-[13px] font-extrabold text-[#8b5cf6] text-center">{u.booksBought}</td>
                  <td className="px-4 py-3 text-[13px] font-extrabold text-[#f59e0b] text-center">{u.credits}</td>
                  <td className="px-4 py-3 text-[13px] font-semibold text-[#64748b] text-center">{u.reviews}</td>
                  <td className="px-4 py-3 text-[12px] font-semibold text-[#64748b] text-center whitespace-nowrap">{formatDisputeTally(disputeTally[u.id])}</td>
                  <td className="px-4 py-3 text-[13px] font-extrabold text-center" style={{ color: faultCount(u.id) >= REPEAT_OFFENDER_AT ? '#dc2626' : '#64748b' }}>{faultCount(u.id) || '—'}</td>
                  <td className="px-4 py-3">
                    <span className={`text-[11px] font-extrabold px-2.5 py-1 rounded-full whitespace-nowrap ${records[u.id]?.suspendedAt ? 'bg-[#fef2f2] text-[#dc2626]' : 'bg-[#ecfdf5] text-[#059669]'}`}>
                      {records[u.id]?.suspendedAt ? '● Suspended' : '● Active'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <button onClick={(e) => { e.stopPropagation(); toggleAdmin(u.id, u.is_admin) }}
                      className={`text-[11px] font-extrabold px-2.5 py-1 rounded-full transition-colors ${u.is_admin ? 'bg-[#f97316] text-white' : 'bg-[#f1f5f9] text-[#94a3b8] hover:bg-[#fed7aa] hover:text-[#c2410c]'}`}>
                      {u.is_admin ? '★ Admin' : '○ User'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <div className="py-12 text-center text-[#94a3b8] font-bold text-[14px]">No users match your search</div>
          )}
        </div>
      </div>

      {/* Edit modal */}
      {editTarget && form && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 px-4">
          <div className="bg-white rounded-3xl w-full max-w-[480px] p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display text-[20px] text-[#1e293b]">Edit User</h2>
              <button onClick={() => setEditTarget(null)} className="text-[#94a3b8] hover:text-[#475569] text-[22px] font-black leading-none">×</button>
            </div>

            <div className="space-y-4 mb-5">
              <div>
                <label className="block text-[12px] font-extrabold text-[#475569] mb-1 uppercase tracking-wide">Username</label>
                <input value={form.username} onChange={e => setForm(f => f && ({ ...f, username: e.target.value }))}
                  className="w-full border-2 border-[#e2e8f0] rounded-xl px-3 py-2.5 font-bold text-[14px] focus:outline-none focus:border-bk-orange" />
              </div>
              <div>
                <label className="block text-[12px] font-extrabold text-[#475569] mb-1 uppercase tracking-wide">Email</label>
                <input value={form.email} onChange={e => setForm(f => f && ({ ...f, email: e.target.value }))}
                  className="w-full border-2 border-[#e2e8f0] rounded-xl px-3 py-2.5 font-bold text-[14px] focus:outline-none focus:border-bk-orange" />
              </div>
              <div>
                <label className="block text-[12px] font-extrabold text-[#475569] mb-1 uppercase tracking-wide">City</label>
                <input value={form.city} onChange={e => setForm(f => f && ({ ...f, city: e.target.value }))}
                  className="w-full border-2 border-[#e2e8f0] rounded-xl px-3 py-2.5 font-bold text-[14px] focus:outline-none focus:border-bk-orange" />
              </div>
              <div>
                <label className="block text-[12px] font-extrabold text-[#475569] mb-1 uppercase tracking-wide">Bio</label>
                <textarea value={form.bio} onChange={e => setForm(f => f && ({ ...f, bio: e.target.value }))}
                  rows={2} className="w-full border-2 border-[#e2e8f0] rounded-xl px-3 py-2.5 font-semibold text-[14px] focus:outline-none focus:border-bk-orange resize-none" />
              </div>

              <div>
                <div>
                  <label className="block text-[12px] font-extrabold text-[#475569] mb-1 uppercase tracking-wide">Credits 🪙</label>
                  <input type="number" value={form.credits} min={0} onChange={e => setForm(f => f && ({ ...f, credits: parseInt(e.target.value)||0 }))}
                    className="w-full border-2 border-[#e2e8f0] rounded-xl px-3 py-2.5 font-black text-[15px] focus:outline-none focus:border-bk-orange text-[#8b5cf6]" />
                </div>
              </div>
            </div>

            {/* User stats */}
            <div className="bg-[#f8fafc] rounded-xl p-4 mb-5 grid grid-cols-4 gap-3 text-center">
              <div>
                <div className="text-[20px] font-black text-bk-orange">{form.booksPosted}</div>
                <div className="text-[10px] font-bold text-[#94a3b8] uppercase">Posted</div>
              </div>
              <div>
                <div className="text-[20px] font-black text-[#0d9488]">{form.booksSold}</div>
                <div className="text-[10px] font-bold text-[#94a3b8] uppercase">Sold</div>
              </div>
              <div>
                <div className="text-[20px] font-black text-[#8b5cf6]">{form.booksBought}</div>
                <div className="text-[10px] font-bold text-[#94a3b8] uppercase">Bought</div>
              </div>
              <div>
                <div className="text-[20px] font-black text-[#64748b]">{form.reviews}</div>
                <div className="text-[10px] font-bold text-[#94a3b8] uppercase">Reviews</div>
              </div>
            </div>

            <MemberHistory key={form.id} userId={form.id} refreshOn={enrichedDisputes} />

            {/* Disputes */}
            <div className="mb-5">
              {!disputesLoaded ? (
                <>
                  <h3 className="font-black text-[14px] text-[#1e293b] mb-2">🚩 Disputes</h3>
                  <p className="font-bold text-[13px]" style={{ color: '#aaa' }}>Loading disputes...</p>
                </>
              ) : (
                <>
                  <h3 className="font-black text-[14px] text-[#1e293b] mb-2">
                    🚩 Disputes <span className="text-[#94a3b8] font-bold text-[12px] ml-1">({formatDisputeCounts(cardTally)})</span>
                  </h3>
                  {userDisputes.length === 0 ? (
                    <p className="font-bold text-[13px]" style={{ color: '#aaa' }}>No disputes.</p>
                  ) : (
                    <div className="flex flex-col" style={{ gap: 12 }}>
                      {userDisputes.map(d => (
                        <DisputeRow key={d.id} dispute={d} context="user-card" cardUserId={form.id} onChanged={onDisputesChanged} />
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Reports, blocks and suspension */}
            <div className="mb-5">
              {!cardRecord ? (
                <>
                  <h3 className="font-black text-[14px] text-[#1e293b] mb-2">🚨 Reports</h3>
                  <p className="font-bold text-[13px]" style={{ color: '#64748b' }}>Loading reports...</p>
                </>
              ) : (
                <>
                  <h3 className="font-black text-[14px] text-[#1e293b] mb-2">
                    🚨 Reports <span className="text-[#94a3b8] font-bold text-[12px] ml-1">({formatDisputeCounts({ filed: cardRecord.reportsFiled, against: cardRecord.reportsAgainst })})</span>
                  </h3>
                  {userReports.length === 0 ? (
                    <p className="font-bold text-[13px]" style={{ color: '#64748b' }}>No reports.</p>
                  ) : userReports.map(r => (
                    <p key={r.id} className="font-semibold text-[12px] text-[#475569] py-1">
                      {reportHeadline(r)}: {REPORT_REASONS[r.reason]} · {new Date(r.createdAt).toLocaleDateString()} · {REPORT_STATUS[r.status]}
                    </p>
                  ))}
                  <p className="font-bold text-[13px] text-[#475569] mt-2">🚫 Blocked by {cardRecord.blockedBy}</p>
                  {disputesLoaded && (
                    <div data-testid="fault-record" className="mt-3 rounded-xl px-3 py-2" style={{ background: faultCount(form.id) ? '#fef2f2' : '#f8fafc' }}>
                      <p className="font-black text-[13px]" style={{ color: faultCount(form.id) ? '#dc2626' : '#64748b' }}>⚠️ At fault: {faultCount(form.id)}</p>
                      {faults[form.id]?.map(f => (
                        <p key={f.key} className="font-semibold text-[12px] text-[#475569] py-1" style={{ overflowWrap: 'anywhere' }}>
                          {`${new Date(f.at).toLocaleDateString()} · ${f.text}${f.note ? ` · “${f.note}”` : ''}`}
                        </p>
                      ))}
                    </div>
                  )}
                  {cardRecord.suspendedAt && (
                    <p className="font-bold text-[13px] mt-2" style={{ color: '#dc2626' }}>
                      Suspended {new Date(cardRecord.suspendedAt).toLocaleDateString()}{cardRecord.suspendedReason && `: ${cardRecord.suspendedReason}`}
                    </p>
                  )}
                  {(cardRecord.suspendedAt || !form.is_admin) && (
                    <div className="flex flex-wrap gap-2 mt-3">
                      <SuspendButton userId={form.id} name={form.username} suspended={!!cardRecord.suspendedAt} onChanged={onDisputesChanged} />
                    </div>
                  )}
                </>
              )}
            </div>

            {saveError && (
              <p data-testid="user-save-error" className="font-bold text-[12px] mb-3" style={{ color: '#e11d48' }}>{saveError}</p>
            )}

            <div className="flex gap-3">
              <button onClick={() => setEditTarget(null)}
                className="flex-1 border-2 border-[#e2e8f0] rounded-xl py-3 font-extrabold text-[14px] text-[#64748b]">Cancel</button>
              <button onClick={saveEdit}
                className="flex-1 bg-bk-orange text-white rounded-xl py-3 font-extrabold text-[14px] shadow-[0_3px_0_#c2410c]">Save Changes</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Reviews tab ─────────────────────────────────────────────────────────────

function ReviewsTab({ reviews, setReviews }: { reviews: Review[]; setReviews: React.Dispatch<React.SetStateAction<Review[]>> }) {
  const [editTarget, setEditTarget] = useState<Review | null>(null)
  const [editText, setEditText] = useState('')
  const [filter, setFilter] = useState<'all' | 'flagged'>('all')

  function openEdit(r: Review) { setEditTarget(r); setEditText(r.text) }

  async function saveEdit() {
    if (!editTarget) return
    const result = await adminUpdateReview(editTarget.id, editText)
    if (result.ok) {
      setReviews(prev => prev.map(r => r.id === editTarget.id ? { ...r, text: editText, flagged: false } : r))
      setEditTarget(null)
    }
  }

  async function deleteReview(id: string) {
    const result = await adminDeleteReview(id)
    if (result.ok) setReviews(prev => prev.filter(r => r.id !== id))
  }

  async function unflag(id: string) {
    const result = await adminUpdateReview(id, reviews.find(r => r.id === id)?.text ?? '')
    if (result.ok) setReviews(prev => prev.map(r => r.id === id ? { ...r, flagged: false } : r))
  }

  const shown = filter === 'flagged' ? reviews.filter(r => r.flagged) : reviews
  const flaggedCount = reviews.filter(r => r.flagged).length

  return (
    <div>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <h2 className="font-display text-[22px] text-[#1e293b]">Reviews <span className="text-[#94a3b8] font-bold text-[16px] ml-1">({reviews.length})</span></h2>
        <div className="flex gap-2">
          {(['all','flagged'] as const).map(f => (
            <button key={f} onClick={() => setFilter(f)}
              className={`px-3 py-1.5 rounded-full font-extrabold text-[12px] border-2 transition-colors ${filter === f ? 'bg-bk-orange border-bk-orange text-white' : 'bg-white border-[#e2e8f0] text-[#64748b]'}`}>
              {f === 'all' ? 'All' : `⚠️ Flagged (${flaggedCount})`}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {shown.map(r => (
          <div key={r.id} className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${r.flagged ? 'border-[#fecaca]' : 'border-[#f1f5f9]'}`}>
            <div className={`px-5 py-3 flex items-center gap-3 border-b ${r.flagged ? 'bg-[#fef2f2] border-[#fecaca]' : 'bg-[#f8fafc] border-[#f1f5f9]'}`}>
              <div className="flex gap-0.5">
                {[1,2,3,4,5].map(s => (
                  <span key={s} className={s <= r.rating ? 'text-yellow-400' : 'text-[#e2e8f0]'} style={{ fontSize: 14 }}>★</span>
                ))}
              </div>
              <div className="flex-1 min-w-0">
                <span className="font-black text-[13px] text-[#1e293b]">{r.reviewer}</span>
                <span className="text-[12px] text-[#94a3b8] font-semibold ml-2">on <span className="font-bold text-[#334155]">{r.book}</span></span>
              </div>
              {r.flagged && <span className="text-[11px] font-extrabold bg-[#fecaca] text-[#dc2626] px-2 py-0.5 rounded-full shrink-0">⚠️ Flagged</span>}
              <span className="text-[11px] text-[#94a3b8] font-semibold shrink-0">{r.date}</span>
            </div>
            <div className="px-5 py-3 flex items-start gap-4">
              <p className="flex-1 font-semibold text-[13px] text-[#334155] leading-relaxed">"{r.text}"</p>
              <div className="flex gap-2 shrink-0">
                {r.flagged && (
                  <button onClick={() => unflag(r.id)}
                    className="text-[11px] font-bold text-[#059669] bg-[#f0fdf4] border border-[#bbf7d0] px-2.5 py-1.5 rounded-lg hover:bg-green-100 transition-colors">
                    ✓ Unflag
                  </button>
                )}
                <button onClick={() => openEdit(r)}
                  className="text-[11px] font-bold text-[#64748b] bg-[#f8fafc] border border-[#e2e8f0] px-2.5 py-1.5 rounded-lg hover:bg-[#f1f5f9] transition-colors">
                  ✏️ Edit
                </button>
                <button onClick={() => deleteReview(r.id)}
                  className="text-[11px] font-bold text-[#dc2626] bg-[#fef2f2] border border-[#fecaca] px-2.5 py-1.5 rounded-lg hover:bg-red-100 transition-colors">
                  🗑️
                </button>
              </div>
            </div>
          </div>
        ))}
        {shown.length === 0 && (
          <div className="bg-white rounded-2xl border border-[#f1f5f9] p-12 text-center">
            <div className="text-4xl mb-3">✅</div>
            <p className="font-black text-[16px] text-[#1e293b]">No flagged reviews</p>
          </div>
        )}
      </div>

      {/* Edit modal */}
      {editTarget && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 px-4">
          <div className="bg-white rounded-3xl w-full max-w-[460px] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-[20px] text-[#1e293b]">Edit Review</h2>
              <button onClick={() => setEditTarget(null)} className="text-[#94a3b8] text-[22px] font-black leading-none">×</button>
            </div>
            <div className="bg-[#f8fafc] rounded-xl p-3 mb-4 text-[12px] font-semibold text-[#64748b]">
              <span className="font-black text-[#334155]">{editTarget.reviewer}</span> · {editTarget.book}
            </div>
            <textarea
              value={editText}
              onChange={e => setEditText(e.target.value)}
              rows={4}
              className="w-full border-2 border-[#e2e8f0] rounded-xl px-3 py-2.5 font-semibold text-[14px] focus:outline-none focus:border-bk-orange resize-none mb-4"
            />
            <div className="flex gap-3">
              <button onClick={() => setEditTarget(null)}
                className="flex-1 border-2 border-[#e2e8f0] rounded-xl py-3 font-extrabold text-[14px] text-[#64748b]">Cancel</button>
              <button onClick={saveEdit}
                className="flex-1 bg-bk-orange text-white rounded-xl py-3 font-extrabold text-[14px] shadow-[0_3px_0_#c2410c]">Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Main AdminClient ────────────────────────────────────────────────────────

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id:'dashboard', label:'Dashboard',       icon:'📊' },
  { id:'users',     label:'Users',           icon:'👥' },
  { id:'locations', label:'Locations',       icon:'📍' },
  { id:'reviews',   label:'Reviews',         icon:'⭐' },
  { id:'emails',    label:'Email / Message', icon:'✉️' },
  { id:'disputes',  label:'Disputes',        icon:'🚩' },
  { id:'reports',   label:'Reports',         icon:'🚨' },
]

export default function AdminClient() {
  const [tab, setTab] = useState<Tab>('dashboard')
  const [users, setUsers] = useState<User[]>([])
  const [pendingLocationReports, setPendingLocationReports] = useState(0)
  const [reviews, setReviews] = useState<Review[]>([])
  const [reviewSellerIds, setReviewSellerIds] = useState<string[]>([])
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [openChatConversationId, setOpenChatConversationId] = useState<string | null>(null)
  const [chatError, setChatError] = useState<string | null>(null)
  const hasTabCount = useRef(false)
  const [enrichedDisputes, setEnrichedDisputes] = useState<EnrichedDispute[]>([])
  const [disputesLoaded, setDisputesLoaded] = useState(false)
  const [reports, setReports] = useState<AdminReport[]>([])
  const [reportsLoaded, setReportsLoaded] = useState(false)
  const [records, setRecords] = useState<Record<string, MemberRecord>>({})
  // Settling, suspending and closing reports all affect each other's lists,
  // so disputes, reports and member records reload together.
  const [safetyVersion, setSafetyVersion] = useState(0)
  const [inboxUnreadCount, setInboxUnreadCount] = useState(0)
  const hasInboxTabCount = useRef(false)
  const openChatInFlight = useRef(false)

  useEffect(() => {
    const supabase = createClient()
    supabase
      .rpc('admin_list_users')
      .then(({ data }) => {
        if (!data) return
        setUsers((data as AdminUserRow[]).map(p => ({
          id: p.id,
          username: p.username || p.email || 'Unknown',
          email: p.email || '',
          joined: p.created_at ? p.created_at.slice(0, 10) : '',
          createdAt: p.created_at || '',
          booksPosted: 0,
          booksSold: 0,
          booksBought: 0,
          credits: p.credits ?? 0,
          status: 'active',
          city: p.city || '',
          state: p.state || '',
          zip: p.zip || '',
          bio: '',
          reviews: 0,
          is_admin: p.is_admin || false,
        })))
      })
  }, [])

  // Real lifetime posted/sold/bought counts — previously hardcoded to 0 above.
  // Kept in its own state (not merged directly into `users`) because this
  // fetch and the profiles fetch above are independent and race — merging
  // eagerly here could land before `users` itself has loaded and be
  // silently dropped. usersWithStats below merges the two safely regardless
  // of which resolves first.
  const [userBookStats, setUserBookStats] = useState<Record<string, ReturnType<typeof computeUserBookStats>[string]>>({})
  // The Overview stat card's own number — "currently available to trade" is
  // a different question from any one user's lifetime posted count, so this
  // isn't derived from userBookStats above.
  const [activeListingsCount, setActiveListingsCount] = useState(0)
  // Raw timestamps for the Activity chart — bucketed client-side by
  // ActivityCard so switching daily/weekly/monthly/yearly doesn't need a
  // fresh fetch, just a different grouping of the same data.
  const [listingTimestamps, setListingTimestamps] = useState<string[]>([])
  const [tradeTimestamps, setTradeTimestamps] = useState<string[]>([])
  // Raw rows (not just timestamps) for the Recent Activity feed, which needs
  // to build real sentences ("Alex posted 'Dune'") — kept separate from
  // usersWithStats/rawActivity above since those only ever needed counts.
  const [recentListings, setRecentListings] = useState<{ user_id: string; title: string; created_at: string }[]>([])
  const [recentTrades, setRecentTrades] = useState<{ buyer_id: string; seller_id: string; completed_at: string }[]>([])

  useEffect(() => {
    const supabase = createClient()
    Promise.all([
      supabase.from('listings').select('user_id, status, title, created_at'),
      supabase.from('conversations').select('seller_id, buyer_id, exchange_status, completed_at'),
    ]).then(([{ data: listings }, { data: conversations }]) => {
      if (!listings && !conversations) return
      setUserBookStats(computeUserBookStats(listings ?? [], (conversations ?? []) as any))
      setActiveListingsCount((listings ?? []).filter(l => l.status === 'active').length)
      setListingTimestamps((listings ?? []).map(l => l.created_at).filter((t): t is string => !!t))
      // completed_at is also set when an exchange is declined or cancelled.
      const trades = (conversations ?? []).filter(c => c.exchange_status === 'completed')
      setTradeTimestamps(trades.map(c => c.completed_at).filter((t): t is string => !!t))

      setRecentListings((listings ?? []).filter(l => l.created_at) as any)
      setRecentTrades(trades.filter(c => c.completed_at) as any)
    })
  }, [])

  // admin_list_users leaves deleted members out, but the activity feed still
  // mentions what they posted and traded.
  const [deletedIds, setDeletedIds] = useState<string[]>([])
  useEffect(() => {
    createClient().from('profiles').select('id, deleted_at').not('deleted_at', 'is', null)
      .then(({ data }) => setDeletedIds((data ?? []).filter(p => p.deleted_at).map(p => p.id)))
  }, [])

  const usersWithStats = useMemo(
    () => users.map(u => ({ ...u, ...userBookStats[u.id], status: records[u.id]?.suspendedAt ? 'suspended' : 'active' })),
    [users, userBookStats, records]
  )

  const rawActivity = useMemo(
    () => ({ posts: listingTimestamps, signups: users.map(u => u.joined).filter(Boolean), trades: tradeTimestamps }),
    [listingTimestamps, users, tradeTimestamps]
  )

  useEffect(() => {
    const supabase = createClient()
    supabase
      .from('location_reports')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
      .then(({ count }) => {
        if (count !== null && !hasTabCount.current) setPendingLocationReports(count)
      })
  }, [])

  // Recent reports for the Recent Activity feed — separate from the
  // pending-count-only query above, which only ever needed a number.
  const [recentReports, setRecentReports] = useState<{ locationName: string; created_at: string }[]>([])

  useEffect(() => {
    const supabase = createClient()
    supabase
      .from('location_reports')
      .select('created_at, library_locations(name)')
      .order('created_at', { ascending: false })
      .limit(20)
      .then(({ data }) => {
        if (!data) return
        setRecentReports(data.map((r: any) => ({
          locationName: r.library_locations?.name ?? 'a location',
          created_at: r.created_at,
        })))
      })
  }, [])

  // Builds real sentences for each event type, then hands them to
  // buildRecentActivity to sort/limit/format — this is the only place that
  // knows how to phrase each type; sorting and "time ago" formatting is
  // handled generically once assembled.
  const recentActivity: RecentActivityItem[] = useMemo(() => {
    const usernameById: Record<string, string> = Object.fromEntries([
      ...deletedIds.map(id => [id, DELETED_USER]),
      ...users.map(u => [u.id, u.username]),
    ])

    const events: RecentActivityEvent[] = [
      ...users.filter(u => u.createdAt).map(u => ({
        type: 'signup' as const, text: `${u.username} joined`, timestamp: u.createdAt,
      })),
      ...recentListings.map(l => ({
        type: 'post' as const, text: `${usernameById[l.user_id] ?? 'Someone'} posted "${l.title}"`, timestamp: l.created_at,
      })),
      ...recentTrades.map(t => ({
        type: 'trade' as const,
        text: `${usernameById[t.seller_id] ?? 'Someone'} & ${usernameById[t.buyer_id] ?? 'someone'} completed a trade`,
        timestamp: t.completed_at,
      })),
      ...recentReports.map(r => ({
        type: 'report' as const, text: `Location report: ${r.locationName}`, timestamp: r.created_at,
      })),
      ...reviews.filter(r => r.flagged && r.createdAt).map(r => ({
        type: 'review' as const, text: `${r.reviewer} left a flagged review`, timestamp: r.createdAt,
      })),
    ]

    return buildRecentActivity(events, 8)
  }, [deletedIds, users, recentListings, recentTrades, recentReports, reviews])

  // Badges the sidebar's "Email / Message" tab even before the admin ever
  // opens Inbox — same standalone-count-then-defer-to-the-tab's-own-live-count
  // pattern as pendingLocationReports/hasTabCount above. AdminInboxTab's own
  // richer fetch (with names, full threads) takes over via
  // handleInboxUnreadCountChange the moment it mounts.
  useEffect(() => {
    const supabase = createClient()
    async function loadInboxCount() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const { data } = await supabase
        .from('conversations')
        .select('id, admin_last_read_at, messages(sender_id, created_at)')
        .eq('type', 'admin')
        .eq('repliable', true)
      if (!data || hasInboxTabCount.current) return
      const count = (data as any[]).filter(c => hasUnreadMessage(c.messages ?? [], user.id, c.admin_last_read_at)).length
      if (!hasInboxTabCount.current) setInboxUnreadCount(count)
    }
    loadInboxCount()
  }, [])

  useEffect(() => {
    const supabase = createClient()
    supabase
      .from('reviews')
      .select('id, rating, text, flagged, created_at, seller_id, reviewer_id, conversation_id')
      .order('created_at', { ascending: false })
      .then(async ({ data }) => {
        if (!data || data.length === 0) return

        const profileIds = [...new Set(data.flatMap(r => [r.seller_id, r.reviewer_id]))]
        const { data: profileRows } = await supabase.from('profiles').select('id, username, deleted_at').in('id', profileIds)
        const pm: Record<string, string> = {}
        for (const p of profileRows ?? []) pm[p.id] = displayName(p as any, 'Unknown')

        const convoIds = [...new Set(data.map(r => r.conversation_id))]
        const { data: convoRows } = await supabase.from('conversations').select('id, listing_id').in('id', convoIds)
        const listingIdByConvo: Record<string, string> = {}
        for (const c of convoRows ?? []) listingIdByConvo[c.id] = c.listing_id

        const listingIds = [...new Set(Object.values(listingIdByConvo))]
        const { data: listingRows } = listingIds.length > 0
          ? await supabase.from('listings').select('id, title').in('id', listingIds)
          : { data: [] as any[] }
        const titleByListing: Record<string, string> = {}
        for (const l of listingRows ?? []) titleByListing[l.id] = l.title

        setReviewSellerIds(data.map(r => r.seller_id))

        setReviews(data.map(r => ({
          id: r.id,
          reviewer: pm[r.reviewer_id] ?? 'Unknown',
          book: titleByListing[listingIdByConvo[r.conversation_id]] ?? 'Unknown',
          rating: r.rating,
          text: r.text ?? '',
          date: r.created_at ? r.created_at.slice(0, 10) : '',
          createdAt: r.created_at || '',
          flagged: r.flagged,
        })))
      })
  }, [])

  useEffect(() => {
    const supabase = createClient()
    let cancelled = false

    async function loadDisputes() {
      const { data: rows } = await supabase
        .from('disputes')
        .select('id, conversation_id, reporter_id, against_id, message, status, source, outcome, counts, created_at, resolved_at, admin_read_at')
        .order('created_at', { ascending: false })

      if (!rows || rows.length === 0) {
        if (!cancelled) {
          setEnrichedDisputes([])
          setDisputesLoaded(true)
        }
        return
      }

      const convoIds = Array.from(new Set(rows.map(r => r.conversation_id)))
      const { data: convos } = await supabase
        .from('conversations').select('id, listing_id, buyer_id, seller_id, exchange_status, buyer_picked_up_at, seller_picked_up_at').in('id', convoIds)

      const listingIds = Array.from(new Set((convos ?? []).map(c => c.listing_id).filter(Boolean)))
      const { data: listings } = listingIds.length > 0
        ? await supabase.from('listings').select('id, title, book_count').in('id', listingIds)
        : { data: [] as { id: string; title: string; book_count: number | null }[] }
      const listingTitles: Record<string, string> = {}
      const bookCounts: Record<string, number> = {}
      for (const l of listings ?? []) {
        listingTitles[l.id] = l.title
        bookCounts[l.id] = l.book_count ?? 1
      }

      const userIds = Array.from(new Set([
        ...rows.flatMap(r => [r.reporter_id, r.against_id]),
        ...(convos ?? []).flatMap(c => [c.buyer_id, c.seller_id]),
      ].filter(Boolean)))
      const { data: profileRows } = await supabase.from('profiles').select('id, username, deleted_at').in('id', userIds)
      const [{ data: blocks }, { data: recordRows }, { data: faultRows }] = await Promise.all([
        supabase.from('member_blocks').select('blocker_id, blocked_id'),
        supabase.rpc('admin_member_records'),
        supabase.from('dispute_faults').select('dispute_id, fault, note'),
      ])
      const userNames: Record<string, string> = {}
      for (const p of profileRows ?? []) userNames[p.id] = displayName(p, 'Unknown')

      if (!cancelled) {
        setEnrichedDisputes(enrichDisputes(rows as RawDispute[], (convos ?? []) as ConversationParticipants[], listingTitles, userNames, {
          bookCounts,
          blocks: blocks ?? [],
          faults: faultRows ?? [],
          suspendedIds: ((recordRows ?? []) as MemberRecordRow[]).filter(r => r.suspended_at).map(r => r.user_id),
        }))
        setDisputesLoaded(true)
      }
    }

    async function loadReportsAndRecords() {
      const [{ data: reportRows }, { data: recordRows }, { data: suspensionRows }] = await Promise.all([
        supabase.from('reports')
          .select('id, kind, target_id, reporter_id, reported_id, reason, note, snapshot, status, created_at, admin_read_at')
          .order('created_at', { ascending: false }),
        supabase.rpc('admin_member_records'),
        supabase.from('suspensions').select('user_id, reason').is('lifted_at', null),
      ])

      const next: Record<string, MemberRecord> = {}
      for (const r of (recordRows ?? []) as MemberRecordRow[]) next[r.user_id] = {
        disputesFiled: r.disputes_filed, disputesAgainst: r.disputes_against,
        reportsFiled: r.reports_filed, reportsAgainst: r.reports_against,
        blockedBy: r.blocked_by, isRepeat: r.is_repeat, suspendedAt: r.suspended_at,
        suspendedReason: suspensionRows?.find(s => s.user_id === r.user_id)?.reason ?? null,
      }

      const ids = Array.from(new Set((reportRows ?? []).flatMap(r => [r.reporter_id, r.reported_id]).filter(Boolean)))
      const { data: people } = ids.length > 0
        ? await supabase.from('profiles').select('id, username, deleted_at').in('id', ids)
        : { data: [] as { id: string; username: string | null; deleted_at: string | null }[] }
      // No id, or no row, means the account is gone.
      const nameOf = (id: string | null) => {
        const person = people?.find(p => p.id === id)
        return person ? displayName(person, 'Unknown') : DELETED_USER
      }

      if (cancelled) return
      setRecords(next)
      setReports((reportRows ?? []).map(r => ({
        id: r.id, kind: r.kind, targetId: r.target_id, reason: r.reason, note: r.note, snapshot: r.snapshot ?? {},
        status: r.status, createdAt: r.created_at, adminReadAt: r.admin_read_at,
        reporterId: r.reporter_id, reporterName: nameOf(r.reporter_id),
        reportedId: r.reported_id, reportedName: nameOf(r.reported_id),
        reportedSuspended: !!next[r.reported_id]?.suspendedAt,
      })))
      setReportsLoaded(true)
    }

    loadDisputes()
    loadReportsAndRecords()
    return () => { cancelled = true }
  }, [safetyVersion])

  const refetchSafety = useCallback(() => setSafetyVersion(v => v + 1), [])

  function handleTabPendingCountChange(count: number) {
    hasTabCount.current = true
    setPendingLocationReports(count)
  }

  function handleInboxUnreadCountChange(count: number) {
    hasInboxTabCount.current = true
    setInboxUnreadCount(count)
  }

  async function handleOpenChat(userId: string) {
    // Ignore clicks while one is running so a double click can't race two
    // find-or-create calls into two threads.
    if (openChatInFlight.current) return
    openChatInFlight.current = true
    setChatError(null)
    try {
      const res = await openAdminChat(userId)
      if (!res.ok || !res.conversationId) {
        setChatError(res.error ?? 'Could not open the chat.')
        return
      }
      setOpenChatConversationId(res.conversationId)
      setTab('emails')
    } finally {
      openChatInFlight.current = false
    }
  }

  function selectTab(id: Tab) {
    setChatError(null)
    setTab(id)
  }

  async function toggleAdmin(userId: string, current: boolean) {
    const supabase = createClient()
    const { error } = await supabase
      .from('profiles')
      .update({ is_admin: !current })
      .eq('id', userId)
    if (!error) {
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, is_admin: !current } : u))
    }
  }

  const flaggedReviews = reviews.filter(r => r.flagged).length

  const reviewCountBySeller = reviewSellerIds.reduce<Record<string, number>>((acc, id) => {
    acc[id] = (acc[id] ?? 0) + 1
    return acc
  }, {})

  const disputeTally = useMemo(() => buildDisputeTally(enrichedDisputes), [enrichedDisputes])

  const unreadDisputeCount = enrichedDisputes.filter(d => isDisputeUnread(d.status, d.adminReadAt)).length

  function badge(id: Tab) {
    if (id === 'locations') return pendingLocationReports
    if (id === 'reviews') return flaggedReviews
    if (id === 'emails') return inboxUnreadCount
    if (id === 'disputes') return unreadDisputeCount
    if (id === 'reports') return reports.filter(r => isReportUnread(r.status, r.adminReadAt)).length
    return 0
  }

  return (
    <div className="flex min-h-[calc(100vh-68px)]">

      {/* Sidebar — desktop */}
      <aside className="hidden md:flex flex-col w-[220px] bg-[#1e293b] shrink-0">
        <div className="px-5 py-5 border-b border-white/10">
          <div className="font-display text-[17px] text-white">🔐 Admin Panel</div>
          <div className="text-[11px] text-white/40 font-semibold mt-0.5">LittleBookExchange</div>
        </div>
        <nav className="flex-1 py-3">
          {TABS.map(t => {
            const b = badge(t.id)
            return (
              <button key={t.id} onClick={() => selectTab(t.id)}
                className={`w-full flex items-center gap-3 px-5 py-3 text-left transition-colors ${tab === t.id ? 'bg-white/10 text-white' : 'text-white/50 hover:text-white/80 hover:bg-white/5'}`}>
                <span className="text-[17px]">{t.icon}</span>
                <span className="font-bold text-[14px] flex-1">{t.label}</span>
                {b > 0 && <span className="bg-red-500 text-white text-[10px] font-extrabold w-5 h-5 rounded-full flex items-center justify-center">{b}</span>}
              </button>
            )
          })}
        </nav>
        <div className="px-5 py-4 border-t border-white/10">
          <a href="/auth/signout" className="text-[12px] font-bold text-white/40 hover:text-white/70 transition-colors">
            🚪 Sign Out
          </a>
        </div>
      </aside>

      {/* Mobile tab bar */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-[#1e293b] flex overflow-x-auto border-t border-white/10" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {TABS.map(t => {
          const b = badge(t.id)
          return (
            <button key={t.id} onClick={() => selectTab(t.id)}
              className={`flex-1 min-w-[72px] flex flex-col items-center py-2 gap-0.5 relative transition-colors ${tab === t.id ? 'text-white' : 'text-white/40'}`}>
              <span className="text-[18px]">{t.icon}</span>
              <span className="text-[9px] font-extrabold uppercase">{t.label}</span>
              {b > 0 && <span className="absolute top-1 right-[20%] bg-red-500 text-white text-[9px] font-extrabold w-4 h-4 rounded-full flex items-center justify-center">{b}</span>}
            </button>
          )
        })}
      </div>

      {/* Main content */}
      <div className="flex-1 bg-[#f8fafc] overflow-auto">
        <div className="max-w-[1100px] mx-auto px-4 md:px-6 py-6 pb-24 md:pb-6">
          {chatError && (
            <div className="mb-4 bg-red-50 border-2 border-red-200 rounded-xl px-4 py-3 text-red-700 font-bold text-sm">{chatError}</div>
          )}
          {tab === 'dashboard' && <Dashboard users={usersWithStats} pendingLocationReports={pendingLocationReports} reviews={reviews} activeListingsCount={activeListingsCount} rawActivity={rawActivity} recentActivity={recentActivity} />}
          {tab === 'users'     && (
            <UsersTab
              users={usersWithStats.map(u => ({ ...u, reviews: reviewCountBySeller[u.id] ?? 0 }))}
              setUsers={setUsers}
              toggleAdmin={toggleAdmin}
              disputeTally={disputeTally}
              enrichedDisputes={enrichedDisputes}
              disputesLoaded={disputesLoaded}
              onDisputesChanged={refetchSafety}
              records={records}
              reports={reports}
            />
          )}
          {tab === 'locations' && <LocationsAdminTab onPendingCountChange={handleTabPendingCountChange} />}
          {tab === 'reviews'   && <ReviewsTab reviews={reviews} setReviews={setReviews} />}
          {tab === 'emails'    && (
            <EmailsAdminTab
              users={users}
              openConversationId={openChatConversationId}
              onOpenConsumed={() => setOpenChatConversationId(null)}
              onOpenChat={handleOpenChat}
              onInboxUnreadCountChange={handleInboxUnreadCountChange}
              inboxUnreadCount={inboxUnreadCount}
            />
          )}
          {tab === 'disputes'  && (
            <DisputesAdminTab
              disputes={enrichedDisputes}
              disputesLoaded={disputesLoaded}
              onChanged={refetchSafety}
              onOpenChat={handleOpenChat}
            />
          )}
          {tab === 'reports'   && (
            <ReportsAdminTab reports={reports} loaded={reportsLoaded} onChanged={refetchSafety} onOpenChat={handleOpenChat} />
          )}
        </div>
      </div>
    </div>
  )
}
