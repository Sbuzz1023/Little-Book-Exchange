import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { startSupportConversationAndRedirect } from '../actions'
import { deleteMyAccount } from './actions'
import DeleteAccountForm, { type DeletionSummary } from './DeleteAccountForm'
import '../../home.css'
import './delete.css'

const DEMO_SUMMARY: DeletionSummary = { blocker: null, dispute_title: null, credits: 4, cancelling: 2, completing: 1, books: 3 }

async function loadSummary(): Promise<DeletionSummary | null> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/signin?redirect=/profile/delete')
  const { data, error } = await supabase.rpc('account_deletion_summary')
  if (error) console.error('account_deletion_summary failed', error)
  return (data as DeletionSummary | null) ?? null
}

export default async function DeleteAccountPage() {
  const isDemo = !process.env.NEXT_PUBLIC_SUPABASE_URL?.startsWith('http') || !!cookies().get('lbe_demo_user')
  const summary = isDemo ? DEMO_SUMMARY : await loadSummary()

  return (
    <div className="home-v2">
      <div className="wrap da-page">
        <div className="da-card">
          <h1>Delete your account</h1>
          {summary ? (
            <DeleteAccountForm summary={summary} isDemo={isDemo} deleteAction={deleteMyAccount} supportAction={startSupportConversationAndRedirect} />
          ) : (
            <p role="alert" className="da-error">Something went wrong and your account was not deleted. Please try again.</p>
          )}
        </div>
      </div>
    </div>
  )
}
