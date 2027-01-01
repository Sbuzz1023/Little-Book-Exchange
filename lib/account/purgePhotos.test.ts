// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { purgeMemberPhotos } from './purgePhotos'

vi.mock('server-only', () => ({}))

// A tiny stand-in for the storage bucket: list() returns what's really left.
let files: string[]
let removeFails: boolean
let listFails: boolean
let marked: { id: string; photos_purged_at: unknown }[]
vi.mock('@/lib/supabase/serviceRole', () => ({
  createServiceRoleClient: () => ({
    storage: {
      from: (bucket: string) => ({
        list: async (folder: string, { limit }: { limit: number }) => listFails
          ? { data: null, error: { message: 'down' } }
          : { data: files.filter(f => f.startsWith(`${bucket}:${folder}/`)).slice(0, limit).map(f => ({ name: f.split('/')[1] })), error: null },
        remove: async (paths: string[]) => {
          if (removeFails) return { data: null, error: { message: 'down' } }
          files = files.filter(f => !paths.includes(f.replace(`${bucket}:`, '')))
          return { data: [], error: null }
        },
      }),
    },
    from: () => ({ update: (v: { photos_purged_at: unknown }) => ({ eq: async (_: string, id: string) => { marked.push({ id, ...v }); return { error: null } } }) }),
  }),
}))

describe('purgeMemberPhotos', () => {
  beforeEach(() => {
    files = ['book-photos:someone-else/keep.jpg']
    removeFails = false
    listFails = false
    marked = []
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it("removes every page of the member's files, and nobody else's", async () => {
    for (let i = 0; i < 1003; i++) files.push(`book-photos:me/${i}.jpg`)
    expect(await purgeMemberPhotos('me')).toBe(true)
    expect(files).toEqual(['book-photos:someone-else/keep.jpg'])
    expect(marked).toEqual([{ id: 'me', photos_purged_at: expect.any(String) }])
  })

  it('marks an empty folder as done', async () => {
    expect(await purgeMemberPhotos('me')).toBe(true)
    expect(marked).toHaveLength(1)
  })

  it('gives up without marking when removal or listing fails', async () => {
    files.push('book-photos:me/a.jpg')
    removeFails = true
    expect(await purgeMemberPhotos('me')).toBe(false)
    removeFails = false
    listFails = true
    expect(await purgeMemberPhotos('me')).toBe(false)
    expect(marked).toEqual([])
  })

  it('refuses an empty id, which would list the whole bucket', async () => {
    expect(await purgeMemberPhotos('')).toBe(false)
    expect(files).toHaveLength(1)
  })
})
