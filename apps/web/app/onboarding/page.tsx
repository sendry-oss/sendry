import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { listUserWorkspaces } from '@sendry/core'
import { AuthHeading, AuthShell } from '@/components/app/auth-shell'
import { CreateWorkspaceForm } from '@/components/app/onboarding-forms'
import { Skeleton } from '@/components/ui/skeleton'
import { requireSession } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Create a workspace' }

export default function OnboardingPage() {
  return (
    <AuthShell>
      <AuthHeading
        title="Create a workspace"
        description="A workspace holds your mailboxes, leads and campaigns. Use one per company or client."
      />
      <CreateWorkspaceForm />
      <Suspense fallback={<Skeleton className="mt-6 h-5 w-40" />}>
        <BackLink />
      </Suspense>
      <p className="text-muted-foreground mt-8 border-t pt-6 text-[13px]">
        Joining a team? Open the invitation link from your email instead.
      </p>
    </AuthShell>
  )
}

async function BackLink() {
  const { user } = await requireSession()
  const workspaces = await listUserWorkspaces(user.id)
  if (workspaces.length === 0) return null
  return (
    <Link
      href="/home"
      className="text-soft-foreground hover:text-foreground mt-6 block text-center text-sm transition-colors"
    >
      Back to {workspaces[0]!.name}
    </Link>
  )
}
