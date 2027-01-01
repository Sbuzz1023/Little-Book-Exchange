import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import DeleteAccountForm from './DeleteAccountForm'

const summary = { blocker: null, dispute_title: null, credits: 4, cancelling: 2, completing: 1, books: 3 } as const
const deleteAction = vi.fn()
const support = vi.fn()
const onDeleted = vi.fn()
const show = (over = {}, isDemo = false) => render(
  <DeleteAccountForm summary={{ ...summary, ...over }} isDemo={isDemo} deleteAction={deleteAction} supportAction={support} onDeleted={onDeleted} />
)
const submit = (password = 'pw') => {
  fireEvent.change(screen.getByLabelText('Enter your password to confirm'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
}
const lines = () => screen.getAllByRole('listitem').map(li => li.textContent)

describe('DeleteAccountForm', () => {
  beforeEach(() => { vi.clearAllMocks(); deleteAction.mockResolvedValue({ ok: true }) })

  it('says what will happen, with real numbers', () => {
    show()
    expect(lines()).toEqual([
      "You'll lose your 4 credits. Credits can't be refunded.",
      '2 unfinished exchanges will be cancelled, and the other members told.',
      '1 exchange will be completed, because the book has already been picked up.',
      '3 books will be taken down.',
      "Your name, contact details and photos will be erased. Messages you've sent stay with the people you sent them to, under \"Deleted user\".",
      "This can't be undone.",
    ])
    expect(screen.getByRole('link', { name: 'Keep my account' })).toHaveAttribute('href', '/profile?tab=account')
  })

  it('reads properly for one of each and two completed', () => {
    show({ credits: 1, cancelling: 1, completing: 2, books: 1 })
    expect(lines().slice(0, 4)).toEqual([
      "You'll lose your 1 credit. Credits can't be refunded.",
      '1 unfinished exchange will be cancelled, and the other member told.',
      '2 exchanges will be completed, because the books have already been picked up.',
      '1 book will be taken down.',
    ])
  })

  it('leaves out lines that are zero', () => {
    show({ credits: 0, cancelling: 0, completing: 0, books: 0 })
    expect(lines()).toHaveLength(2)
  })

  it('with an open dispute, names the book and offers support instead of the form', () => {
    show({ blocker: 'open_dispute', dispute_title: 'Emma' })
    expect(screen.getByText(/You have an open dispute about/).textContent)
      .toBe('You have an open dispute about Emma. We need to settle it before your account can be deleted.')
    expect(screen.getByRole('button', { name: 'Message support' })).toBeInTheDocument()
    expect(screen.queryByLabelText(/password/)).toBeNull()
  })

  it("tells an admin they can't", () => {
    show({ blocker: 'admin' })
    expect(screen.getByText("Admin accounts can't be deleted here.")).toBeInTheDocument()
    expect(screen.queryByLabelText(/password/)).toBeNull()
  })

  it('sends the password once, and leaves only after success', async () => {
    let finish!: (v: unknown) => void
    deleteAction.mockReturnValue(new Promise(r => { finish = r }))
    show()
    submit('hunter2')
    const button = await screen.findByRole('button', { name: 'Deleting…' })
    expect(button).toBeDisabled()
    fireEvent.submit(button.closest('form')!)
    expect(deleteAction).toHaveBeenCalledTimes(1)
    expect(deleteAction.mock.calls[0][0].get('password')).toBe('hunter2')
    expect(onDeleted).not.toHaveBeenCalled()
    finish({ ok: true })
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
  })

  it('shows the error and stays put', async () => {
    deleteAction.mockResolvedValue({ ok: false, error: "That password isn't right." })
    show()
    submit()
    expect((await screen.findByRole('alert')).textContent).toBe("That password isn't right.")
    expect(onDeleted).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Delete my account' })).toBeEnabled()
  })

  it('makes no promise about the outcome when the connection drops', async () => {
    deleteAction.mockRejectedValue(new Error('network'))
    show()
    submit()
    expect((await screen.findByRole('alert')).textContent).toBe("We lost the connection, so we can't tell if your account was deleted. Refresh this page to check.")
  })

  it('does nothing in demo mode', () => {
    show({}, true)
    submit()
    expect(deleteAction).not.toHaveBeenCalled()
    expect(onDeleted).not.toHaveBeenCalled()
  })
})
