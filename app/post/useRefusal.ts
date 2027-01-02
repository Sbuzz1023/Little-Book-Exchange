'use client'

import { useState } from 'react'

// Runs a listing action that either redirects or hands back why it was
// refused. Staying on the page keeps everything typed, photos included.
export function useRefusal(action: (formData: FormData) => Promise<{ error: string } | void>) {
  const [refusal, setRefusal] = useState<string | null>(null)
  async function submit(formData: FormData) {
    setRefusal(null)
    const result = await action(formData)
    if (result?.error) setRefusal(result.error)
  }
  return { refusal, submit }
}
