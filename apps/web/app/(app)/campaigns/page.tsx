import type { Metadata } from 'next'
import { Suspense } from 'react'
import { listCampaigns } from '@sendry/core'
import { CampaignList, CampaignsEmpty, NewCampaign } from '@/components/app/campaigns'
import { PageBody, PageHeader, PageTitle } from '@/components/app/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { requireContext } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Campaigns' }

export default function Page() {
  return (
    <>
      <PageHeader title="Campaigns" />
      <PageBody>
        <Suspense fallback={<Skeleton className="h-64 rounded-xl" />}>
          <Content />
        </Suspense>
      </PageBody>
    </>
  )
}

async function Content() {
  const { ctx } = await requireContext()
  const campaigns = await listCampaigns(ctx)
  // New campaigns default to the browser-independent server zone; people change it in Schedule.
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const sending = campaigns.filter((c) => c.status === 'active').length
  return (
    <>
      <PageTitle
        title="Campaigns"
        description={
          campaigns.length === 0
            ? 'Sequences of emails with follow-ups'
            : `${campaigns.length} ${campaigns.length === 1 ? 'campaign' : 'campaigns'} · ${sending} sending`
        }
        actions={campaigns.length > 0 && <NewCampaign timezone={timezone} />}
      />
      {campaigns.length === 0 ? (
        <CampaignsEmpty timezone={timezone} />
      ) : (
        <CampaignList
          rows={campaigns.map((c) => ({
            id: c.id,
            name: c.name,
            status: c.status,
            statusReason: c.statusReason,
            steps: c.stepCount,
            createdAt: c.createdAt.toISOString(),
            stats: c.stats,
          }))}
        />
      )}
    </>
  )
}
