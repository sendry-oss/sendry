import type { Metadata } from 'next'
import { Suspense } from 'react'
import { ForgotPasswordForm } from '@/components/app/auth-forms'

export const metadata: Metadata = { title: 'Forgot password' }

export default function Page() {
  // Suspense: the form reads search params, which are request-time data.
  return (
    <Suspense>
      <ForgotPasswordForm />
    </Suspense>
  )
}
