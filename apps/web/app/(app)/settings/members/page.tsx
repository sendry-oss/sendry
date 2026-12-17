import type { Metadata } from 'next'
import { Suspense } from 'react'
import { env } from '@sendry/config'
import { hasRole, listMembers, listPendingInvitations } from '@sendry/core'
import { PageSkeleton } from '@/components/app/page-skeleton'
import { InviteForm, MembersTable, PendingInvitations } from '@/components/app/settings-forms'
import { requireContext } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Members' }

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content />
    </Suspense>
  )
}

async function Content() {
  const { ctx, user } = await requireContext()
  const [members, invites] = await Promise.all([listMembers(ctx), listPendingInvitations(ctx)])
  const canManage = hasRole(ctx, 'admin')
  const isOwner = ctx.role === 'owner'
  return (
    <div className="grid gap-6">
      {canManage && <InviteForm canInviteOwner={isOwner} />}
      <MembersTable
        members={members}
        currentUserId={user.id}
        canManage={canManage}
        isOwner={isOwner}
      />
      <PendingInvitations invites={invites} appUrl={env().APP_URL} canManage={canManage} />
    </div>
  )
}
