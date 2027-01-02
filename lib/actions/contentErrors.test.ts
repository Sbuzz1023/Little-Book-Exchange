import { it, expect, vi } from 'vitest'
import { submitReview } from './reviews'
import { addLibraryLocation } from './libraryLocations'

let message = ''
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'me' } } }) },
    from: () => ({
      insert: () => {
        const r = { data: null, error: { message } }
        return Object.assign(Promise.resolve(r), { select: () => ({ single: async () => r }) })
      },
    }),
  }),
}))
vi.mock('./validateLocationInput', () => ({ validateLocationInput: () => null }))

const review = () => submitReview(new FormData())
const location = () => addLibraryLocation({ name: 'a', type: 'lfl', lat: 1, lng: 1, street: 's', city: 'c', description: 'd' } as any)

it.each(['Please remove offensive language and try again.'])('passes on %s', async m => {
  message = m
  expect(await review()).toEqual({ ok: false, error: m })
  expect(await location()).toEqual({ ok: false, error: m })
})
it('hides raw database errors', async () => {
  message = 'new row violates row-level security policy'
  expect(await review()).toEqual({ ok: false, error: 'Could not submit your review. Please try again.' })
  expect(await location()).toEqual({ ok: false, error: 'Could not save this location. Please try again.' })
})
