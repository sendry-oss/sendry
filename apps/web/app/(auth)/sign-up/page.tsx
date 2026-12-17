import type { Metadata } from 'next'
import { Suspense } from 'react'
import { SignUpForm } from '@/components/app/auth-forms'

export const metadata: Metadata = { title: 'Create account' }

export default function Page() {
  // Suspense: the form reads search params, which are request-time data.
  return (
    <Suspense>
      <SignUpForm />
    </Suspense>
  )
}
