import type { Metadata } from 'next'
import { Suspense } from 'react'
import { PageSkeleton } from '@/components/app/page-skeleton'
import { PasswordForm, ProfileForm } from '@/components/app/settings-forms'
import { requireSession } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Account' }

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content />
    </Suspense>
  )
}

async function Content() {
  const { user } = await requireSession()
  return (
    <div className="grid gap-6">
      <ProfileForm name={user.name} email={user.email} />
      <PasswordForm />
    </div>
  )
}
