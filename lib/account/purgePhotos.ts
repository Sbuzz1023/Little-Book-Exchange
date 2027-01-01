import 'server-only'
import { createServiceRoleClient } from '@/lib/supabase/serviceRole'

const PAGE = 1000
const MAX_PAGES = 20

// Deletes every photo a deleted member uploaded. Storage can't be part of the
// delete_account transaction, so this runs afterwards; when it returns false
// the daily cron tries again (profiles.photos_purged_at stays empty).
export async function purgeMemberPhotos(userId: string): Promise<boolean> {
  if (!userId) return false
  const admin = createServiceRoleClient()
  const bucket = admin.storage.from('book-photos')

  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await bucket.list(userId, { limit: PAGE })
    if (error || !data) {
      console.error('purgeMemberPhotos: list failed', error)
      return false
    }
    if (data.length === 0) {
      const { error: markError } = await admin
        .from('profiles').update({ photos_purged_at: new Date().toISOString() }).eq('id', userId)
      if (markError) console.error('purgeMemberPhotos: could not mark as done', markError)
      return !markError
    }
    const { error: removeError } = await bucket.remove(data.map(f => `${userId}/${f.name}`))
    if (removeError) {
      console.error('purgeMemberPhotos: remove failed', removeError)
      return false
    }
  }
  return false
}
