import type { Metadata } from 'next'
import { Suspense } from 'react'
import { SettingsSkeleton } from '@/components/app/page-skeleton'
import { AppearanceForm, PasswordForm, ProfileForm } from '@/components/app/settings-forms'
import { requireSession } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Account' }

export default function Page() {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <Content />
    </Suspense>
  )
}

async function Content() {
  const { user } = await requireSession()
  return (
    <>
      <ProfileForm name={user.name} email={user.email} />
      <PasswordForm />
      <AppearanceForm />
    </>
  )
}
