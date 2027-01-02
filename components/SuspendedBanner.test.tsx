import { render, screen } from '@testing-library/react'
import { it, expect, vi } from 'vitest'
import SuspendedBanner from './SuspendedBanner'

vi.mock('@/app/profile/actions', () => ({ startSupportConversationAndRedirect: vi.fn() }))

it('says so, with the way to support', () => {
  const { container } = render(<SuspendedBanner />)
  expect(container.textContent).toBe('Your account is suspended. Message support if you have questions.')
  expect(screen.getByRole('button', { name: 'Message support' }).closest('form')).not.toBeNull()
})
