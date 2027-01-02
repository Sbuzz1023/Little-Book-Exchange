import { useId } from 'react'
import type { Fault } from '@/lib/faults'

export default function FaultPicker({ buyerName, sellerName, fault, note, disabled, onFault, onNote }: {
  buyerName: string
  sellerName: string
  fault: Fault | null
  note: string
  disabled: boolean
  onFault: (fault: Fault) => void
  onNote: (note: string) => void
}) {
  const id = useId()
  const options: [Fault, string][] = [
    ['buyer', `${buyerName} (buyer)`], ['seller', `${sellerName} (seller)`], ['both', 'Both'], ['none', 'No one'],
  ]
  return (
    <fieldset className="mt-3 rounded-xl p-3" style={{ background: '#f8fafc', border: '1px solid #e2e8f0' }} disabled={disabled}>
      <legend className="font-extrabold text-[12px] px-1" style={{ color: '#475569' }}>Who was at fault?</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {options.map(([value, label]) => (
          <label key={value} className="flex items-center gap-1.5 font-bold text-[13px]" style={{ color: '#334155', cursor: 'pointer' }}>
            <input type="radio" name={id} checked={fault === value} onChange={() => onFault(value)} />
            {label}
          </label>
        ))}
      </div>
      <input value={note} onChange={e => onNote(e.target.value)} maxLength={500} aria-label="Private note"
        placeholder="Private note (optional, only admins see it)"
        className="w-full mt-2 border-2 border-[#e2e8f0] rounded-xl px-3 py-2 font-semibold text-[13px] bg-white focus:outline-none focus:border-bk-orange" />
    </fieldset>
  )
}
