import type { Metadata } from 'next'
import { Suspense } from 'react'
import { getWorkspace, hasRole, listMembers } from '@sendry/core'
import { PageSkeleton } from '@/components/app/page-skeleton'
import { LeaveWorkspaceCard, WorkspaceNameForm } from '@/components/app/settings-forms'
import { requireContext } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Workspace settings' }

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content />
    </Suspense>
  )
}

async function Content() {
  const { ctx } = await requireContext()
  const [workspace, members] = await Promise.all([getWorkspace(ctx), listMembers(ctx)])
  const owners = members.filter((m) => m.role === 'owner').length
  const disabledReason =
    ctx.role === 'owner' && owners === 1
      ? 'You are the only owner. Make someone else an owner before leaving.'
      : undefined
  return (
    <div className="grid gap-6">
      <WorkspaceNameForm name={workspace.name} canEdit={hasRole(ctx, 'admin')} />
      <LeaveWorkspaceCard disabledReason={disabledReason} />
    </div>
  )
}
