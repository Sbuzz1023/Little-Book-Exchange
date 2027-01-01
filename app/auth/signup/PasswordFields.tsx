'use client'

import { useEffect, useRef, useState } from 'react'

const MISMATCH = "Passwords don't match yet."

export default function PasswordFields() {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const confirmRef = useRef<HTMLInputElement>(null)
  const mismatch = confirm !== '' && confirm !== password

  // Lets the browser block the form, so nothing else they typed is lost.
  useEffect(() => { confirmRef.current?.setCustomValidity(mismatch ? MISMATCH : '') }, [mismatch])

  return (
    <>
      <div className="pf-f-group">
        <label htmlFor="signup-password" className="pf-f-label">Password<span className="pf-required">*</span></label>
        <input id="signup-password" name="password" type="password" placeholder="At least 6 characters" required minLength={6}
          autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} className="pf-input" />
      </div>
      <div className="pf-f-group">
        <label htmlFor="signup-password-confirm" className="pf-f-label">Confirm Password<span className="pf-required">*</span></label>
        <input ref={confirmRef} id="signup-password-confirm" name="password_confirm" type="password" placeholder="Type it again" required
          autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} className="pf-input" />
        {mismatch && <p role="alert" className="pf-hint pf-hint-error">{MISMATCH}</p>}
      </div>
    </>
  )
}
