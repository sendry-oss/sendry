'use client'

import { useTransition } from 'react'
import { toast } from 'sonner'
import type { ActionResult } from '@/lib/server/actions'

/** Runs a server action in a transition and toasts its error or success message. */
export function useAction() {
  const [pending, start] = useTransition()
  const exec = <T>(
    fn: () => Promise<ActionResult<T>>,
    success?: string,
    after?: (r: ActionResult<T>) => void,
    opts: { quietErrors?: boolean } = {},
  ) =>
    start(async () => {
      const res = await fn()
      if (!res.ok && !opts.quietErrors) toast.error(res.error)
      else if (success) toast.success(success)
      after?.(res)
    })
  return [pending, exec] as const
}
