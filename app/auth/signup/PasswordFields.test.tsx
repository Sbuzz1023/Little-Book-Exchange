import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import PasswordFields from './PasswordFields'

describe('PasswordFields', () => {
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

  it('blocks the form and says so until the two passwords match', () => {
    const { container } = render(<form><PasswordFields /></form>)
    const form = container.querySelector('form')!
    type('Password*', 'secret1')
    expect(screen.queryByRole('alert')).toBeNull() // no nagging before the second box is used
    type('Confirm Password*', 'secret2')
    expect(screen.getByRole('alert').textContent).toBe("Passwords don't match yet.")
    expect(form.checkValidity()).toBe(false)
    type('Confirm Password*', 'secret1')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(form.checkValidity()).toBe(true)
  })

  it('notices when the first password is changed afterwards', () => {
    const { container } = render(<form><PasswordFields /></form>)
    type('Password*', 'secret1')
    type('Confirm Password*', 'secret1')
    type('Password*', 'secret9')
    expect(container.querySelector('form')!.checkValidity()).toBe(false)
  })
})
