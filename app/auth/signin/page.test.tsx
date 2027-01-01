import { render } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import SignInPage from './page'

describe('sign-in page', () => {
  it('tabs from username straight to password, with Forgot password after it', () => {
    const { container } = render(<SignInPage searchParams={{}} />)
    const stops = Array.from(container.querySelectorAll('form input, form a, form button')).map(e => e.getAttribute('name') ?? e.textContent)
    expect(stops).toEqual(['identifier', 'password', 'Forgot password?', 'Sign In →'])
  })
})
