import type { Metadata } from 'next'
import { Suspense } from 'react'
import { getWorkspace, hasRole, listMembers } from '@sendry/core'
import { SettingsSkeleton } from '@/components/app/page-skeleton'
import { LeaveWorkspace, WorkspaceGeneral } from '@/components/app/settings-forms'
import { requireContext } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Workspace settings' }

export default function Page() {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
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
      ? 'You are the only owner. Make someone else an owner first'
      : undefined
  return (
    <>
      <WorkspaceGeneral name={workspace.name} canEdit={hasRole(ctx, 'admin')} />
      <LeaveWorkspace workspaceName={workspace.name} disabledReason={disabledReason} />
    </>
  )
}
