import type { Metadata } from 'next'
import { Suspense } from 'react'
import { env } from '@sendry/config'
import { hasRole, listMembers, listPendingInvitations } from '@sendry/core'
import { SettingsSkeleton } from '@/components/app/page-skeleton'
import { InviteForm, MembersTable, PendingInvitations } from '@/components/app/settings-forms'
import { requireContext } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Members' }

export default function Page() {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <Content />
    </Suspense>
  )
}

async function Content() {
  const { ctx, user } = await requireContext()
  const [members, invites] = await Promise.all([listMembers(ctx), listPendingInvitations(ctx)])
  const pending = invites.map((inv) => ({
    id: inv.id,
    email: inv.email,
    role: inv.role,
    expiresInDays: daysUntil(new Date(inv.expiresAt)),
  }))
  const canManage = hasRole(ctx, 'admin')
  const isOwner = ctx.role === 'owner'
  return (
    <>
      {canManage && <InviteForm canInviteOwner={isOwner} />}
      <MembersTable
        members={members}
        currentUserId={user.id}
        canManage={canManage}
        isOwner={isOwner}
      />
      <PendingInvitations invites={pending} appUrl={env().APP_URL} canManage={canManage} />
    </>
  )
}

/** Whole days from now until `date`; computed per request on the server. */
function daysUntil(date: Date) {
  return Math.round((date.getTime() - Date.now()) / 86_400_000)
}
