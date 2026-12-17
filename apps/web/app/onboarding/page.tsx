import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { listUserWorkspaces } from '@sendry/core'
import { Logo } from '@/components/app/logo'
import { CreateWorkspaceForm } from '@/components/app/onboarding-forms'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { requireSession } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Set up your workspace' }

export default function OnboardingPage() {
  return (
    <div className="bg-muted/40 flex min-h-svh flex-col items-center justify-center gap-6 p-6">
      <Logo className="text-lg" />
      <div className="grid w-full max-w-sm gap-4">
        <Suspense fallback={<Skeleton className="h-64 w-full" />}>
          <Content />
        </Suspense>
      </div>
    </div>
  )
}

async function Content() {
  const { user } = await requireSession()
  const workspaces = await listUserWorkspaces(user.id)
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Create a workspace</CardTitle>
          <CardDescription>
            Workspaces hold your mailboxes, leads and campaigns. Use one per company or client.
            Joining a team? Open the invitation link from your email instead.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CreateWorkspaceForm />
        </CardContent>
      </Card>
      {workspaces.length > 0 && (
        <Link href="/home" className="text-muted-foreground text-center text-sm hover:underline">
          Back to {workspaces[0]!.name}
        </Link>
      )}
    </>
  )
}
