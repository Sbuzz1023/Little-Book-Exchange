import { it, expect } from 'vitest'
import { buildFaults } from './faults'
import { makeDispute } from '@/app/admin/disputeFixture'
import type { AdminReport } from './reports/types'

const report = (over: Partial<AdminReport>): AdminReport => ({
  id: 'r1', kind: 'chat', targetId: 't', reason: 'scam', note: '', snapshot: {}, status: 'actioned', createdAt: '2026-12-20T12:00:00Z',
  adminReadAt: null, reporterId: 'u1', reporterName: 'Alex', reportedId: 'u2', reportedName: 'Sam', reportedSuspended: false, ...over,
})
const settled = { status: 'resolved' as const, resolvedAt: '2027-01-02T12:00:00Z' }

it('marks the one at fault, or both, and not the other', () => {
  const only = buildFaults([makeDispute({ ...settled, fault: 'seller', faultNote: 'No book' })], [])
  expect(only).toEqual({ u2: [{ key: 'd1', at: '2027-01-02T12:00:00Z', text: 'Dune · with Alex', note: 'No book' }] })
  expect(Object.keys(buildFaults([makeDispute({ ...settled, fault: 'both' })], [])).sort()).toEqual(['u1', 'u2'])
})

it('counts nobody when no one was at fault or it is not decided', () => {
  expect(buildFaults([makeDispute({ ...settled, fault: 'none' }), makeDispute({ ...settled, fault: null })], [])).toEqual({})
})

it('counts reports you acted on, newest first, and no others', () => {
  const faults = buildFaults([makeDispute({ ...settled, fault: 'seller' })],
    [report({}), report({ id: 'r2', status: 'dismissed' }), report({ id: 'r3', status: 'open' }), report({ id: 'r4', reportedId: null })])
  expect(Object.keys(faults)).toEqual(['u2'])
  expect(faults.u2.map(f => f.text)).toEqual(['Dune · with Alex', 'Report: Scam or dishonest · from Alex'])
})
