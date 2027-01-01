import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import ContactToggle from './ContactToggle'
import PasswordFields from './PasswordFields'

const saved = (form: HTMLElement) => new FormData(form as HTMLFormElement).getAll('contact_preference')

describe('ContactToggle', () => {
  it('starts with nothing chosen, and requires a choice', () => {
    const { container } = render(<form><ContactToggle /></form>)
    const form = container.querySelector('form')!
    expect(saved(form)).toEqual([])
    expect(form.checkValidity()).toBe(false)
  })

  it('clicking an option picks it, and picking the other one switches', () => {
    const { container } = render(<form><ContactToggle /></form>)
    const form = container.querySelector('form')!
    fireEvent.click(screen.getByRole('radio', { name: /Phone/ }))
    expect(saved(form)).toEqual(['phone'])
    fireEvent.click(screen.getByRole('radio', { name: /Email/ }))
    expect(saved(form)).toEqual(['email'])
    expect(form.checkValidity()).toBe(true)
  })
})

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
