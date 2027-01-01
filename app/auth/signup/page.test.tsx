import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import SignUpPage from './page'

vi.mock('@/components/AddressAutofillField', () => ({ default: () => null }))

describe('sign-up page', () => {
  it('does not ask for a preferred contact, which nothing uses', () => {
    const { container } = render(<SignUpPage searchParams={{}} />)
    expect(container.textContent).not.toMatch(/preferred contact/i)
    expect(container.querySelector('[name=contact_preference]')).toBeNull()
  })

  it('needs an email but not a phone number, and says what each is for', () => {
    const { container } = render(<SignUpPage searchParams={{}} />)
    expect(container.querySelector('[name=email]')).toBeRequired()
    expect(container.querySelector('[name=phone]')).not.toBeRequired()
    expect(screen.getByText(/For signing in and account emails\. We never share it with other members\./)).toBeInTheDocument()
    expect(screen.getByText(/Only needed to earn your free credit\. We never share it with other members\./)).toBeInTheDocument()
  })
})
