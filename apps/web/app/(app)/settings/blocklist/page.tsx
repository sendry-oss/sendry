import type { Metadata } from 'next'
import { Suspense } from 'react'
import { listBlocklist } from '@sendry/core'
import { Blocklist } from '@/components/app/blocklist'
import { SettingsSkeleton } from '@/components/app/page-skeleton'
import { requireContext } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Blocklist' }

export default function Page() {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <Content />
    </Suspense>
  )
}

async function Content() {
  const { ctx } = await requireContext()
  const entries = await listBlocklist(ctx)
  return (
    <Blocklist
      entries={entries.map((e) => ({ id: e.id, value: e.value, kind: e.kind, reason: e.reason }))}
    />
  )
}
