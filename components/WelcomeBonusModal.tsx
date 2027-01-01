'use client'

import { useRouter, useSearchParams } from 'next/navigation'

// Styles: .welcome-* in app/home.css (the homepage, its only user, loads it).
export default function WelcomeBonusModal() {
  const searchParams = useSearchParams()
  const router = useRouter()

  if (searchParams.get('welcome') !== '1') return null

  return (
    <div className="home-v2 welcome-overlay">
      <div className="welcome-card" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/home/credit-coin.webp" alt="" className="welcome-coin" />
        <h2 id="welcome-title">Welcome to Little Book Exchange!</h2>
        <p className="welcome-lead">Earn your first free credit in three quick steps:</p>
        <ol className="welcome-steps">
          <li>Verify email</li>
          <li>Verify phone</li>
          <li>Post 3 books</li>
        </ol>
        <button type="button" className="btn btn-primary" onClick={() => router.replace('/profile?tab=wallet')}>
          Take me to my Wallet →
        </button>
      </div>
    </div>
  )
}
