import { startSupportConversationAndRedirect } from '@/app/profile/actions'

export default function SuspendedBanner() {
  const link: React.CSSProperties = {
    background: 'none', border: 'none', padding: 0, font: 'inherit', color: 'inherit', textDecoration: 'underline', cursor: 'pointer',
  }
  return (
    <form
      action={startSupportConversationAndRedirect}
      style={{ background: '#F8E4E1', color: '#8F321F', padding: '10px 16px', textAlign: 'center', fontSize: 14, fontWeight: 800 }}
    >
      Your account is suspended. <button type="submit" style={link}>Message support</button> if you have questions.
    </form>
  )
}
