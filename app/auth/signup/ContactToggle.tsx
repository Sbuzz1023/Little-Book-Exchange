const OPTIONS = [
  { value: 'email', label: '✉️ Email' },
  { value: 'phone', label: '📱 Phone' },
] as const

// Pick one: profiles.contact_preference holds a single value. Starts empty so
// the first click always reads as choosing, never as removing.
export default function ContactToggle() {
  return (
    <div className="pf-choice" role="radiogroup" aria-label="Preferred contact">
      {OPTIONS.map(opt => (
        <label key={opt.value} className="pf-choice-opt">
          <input type="radio" name="contact_preference" value={opt.value} required />
          {opt.label}
        </label>
      ))}
    </div>
  )
}
