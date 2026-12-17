import type { Metadata } from 'next'
import { Suspense } from 'react'
import { SignInForm } from '@/components/app/auth-forms'

export const metadata: Metadata = { title: 'Sign in' }

export default function Page() {
  // Suspense: the form reads search params, which are request-time data.
  return (
    <Suspense>
      <SignInForm />
    </Suspense>
  )
}
