import { act, renderHook } from '@testing-library/react'
import { it, expect, vi } from 'vitest'
import { useRefusal } from './useRefusal'

it('holds the reason a listing was refused, and clears it on the next try', async () => {
  const action = vi.fn<(f: FormData) => Promise<{ error: string } | void>>().mockResolvedValueOnce({ error: 'Please remove offensive language and try again.' })
  const { result } = renderHook(() => useRefusal(action))
  const data = new FormData()
  await act(() => result.current.submit(data))
  expect(action).toHaveBeenCalledWith(data)
  expect(result.current.refusal).toBe('Please remove offensive language and try again.')
  await act(() => result.current.submit(data))
  expect(result.current.refusal).toBeNull()
})
