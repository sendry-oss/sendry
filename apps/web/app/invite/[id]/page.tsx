import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { getInvitationPreview } from '@sendry/core'
import { Logo } from '@/components/app/logo'
import { AcceptInvitationButton } from '@/components/app/onboarding-forms'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { getSession } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Invitation' }

export default function InvitePage({ params }: PageProps<'/invite/[id]'>) {
  return (
    <div className="bg-muted/40 flex min-h-svh flex-col items-center justify-center gap-6 p-6">
      <Logo className="text-lg" />
      <div className="w-full max-w-sm">
        <Suspense fallback={<Skeleton className="h-48 w-full" />}>
          <Content params={params} />
        </Suspense>
      </div>
    </div>
  )
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [invite, session] = await Promise.all([getInvitationPreview(id), getSession()])

  if (!invite || invite.status !== 'pending' || invite.expired) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>This invitation is no longer valid</CardTitle>
          <CardDescription>
            {invite?.status === 'accepted'
              ? 'It has already been accepted.'
              : 'It may have expired or been revoked. Ask your teammate to send a new one.'}
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Button asChild variant="outline" className="w-full">
            <Link href="/">Go to Sendry</Link>
          </Button>
        </CardFooter>
      </Card>
    )
  }

  const next = encodeURIComponent(`/invite/${id}`)
  const wrongAccount = session && session.user.email.toLowerCase() !== invite.email.toLowerCase()

  return (
    <Card>
      <CardHeader>
        <CardTitle>Join {invite.workspaceName}</CardTitle>
        <CardDescription>
          {invite.inviterName} invited <span className="text-foreground">{invite.email}</span> to
          join as {invite.role ?? 'member'}.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {!session && (
          <>
            <Button asChild>
              <Link href={`/sign-up?next=${next}&email=${encodeURIComponent(invite.email)}`}>
                Create an account
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/sign-in?next=${next}`}>I already have an account</Link>
            </Button>
          </>
        )}
        {wrongAccount && (
          <p className="text-muted-foreground text-sm">
            You are signed in as {session.user.email}. Sign in as {invite.email} to accept this
            invitation.
          </p>
        )}
        {session && !wrongAccount && <AcceptInvitationButton invitationId={invite.id} />}
      </CardContent>
    </Card>
  )
}
