import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { getInvitationPreview } from '@sendry/core'
import { AuthHeading, AuthShell } from '@/components/app/auth-shell'
import { AcceptInvitationButton } from '@/components/app/onboarding-forms'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { getSession } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Invitation' }

export default function InvitePage({ params }: PageProps<'/invite/[id]'>) {
  return (
    <AuthShell>
      <Suspense fallback={<Skeleton className="h-48 w-full" />}>
        <Content params={params} />
      </Suspense>
    </AuthShell>
  )
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [invite, session] = await Promise.all([getInvitationPreview(id), getSession()])

  if (!invite || invite.status !== 'pending' || invite.expired) {
    return (
      <>
        <AuthHeading
          title="This invitation is no longer valid"
          description={
            invite?.status === 'accepted'
              ? 'It has already been accepted.'
              : 'It may have expired or been revoked. Ask your teammate to send a new one.'
          }
        />
        <Button asChild variant="outline" className="h-9 w-full">
          <Link href="/">Go to Sendry</Link>
        </Button>
      </>
    )
  }

  const next = encodeURIComponent(`/invite/${id}`)
  const wrongAccount = session && session.user.email.toLowerCase() !== invite.email.toLowerCase()

  return (
    <>
      <AuthHeading
        title={`Join ${invite.workspaceName}`}
        description={
          <>
            {invite.inviterName} invited <span className="text-foreground">{invite.email}</span> to
            join as {invite.role ?? 'member'}.
          </>
        }
      />
      <div className="grid gap-3">
        {!session && (
          <>
            <Button asChild className="h-9">
              <Link href={`/sign-up?next=${next}&email=${encodeURIComponent(invite.email)}`}>
                Create an account
              </Link>
            </Button>
            <Button asChild variant="outline" className="h-9">
              <Link href={`/sign-in?next=${next}`}>I already have an account</Link>
            </Button>
          </>
        )}
        {wrongAccount && (
          <p className="bg-muted text-soft-foreground rounded-lg border px-3 py-2.5 text-sm">
            You are signed in as {session.user.email}. Sign in as {invite.email} to accept this
            invitation.
          </p>
        )}
        {session && !wrongAccount && <AcceptInvitationButton invitationId={invite.id} />}
      </div>
    </>
  )
}
