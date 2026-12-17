import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import {
  customFieldKeys,
  getCampaign,
  launchProblems,
  listCampaignLeads,
  listLists,
  listMailboxes,
  previewStep,
  SendryError,
} from '@sendry/core'
import { CampaignEditor } from '@/components/app/campaign-editor'
import { PageBody, PageHeader } from '@/components/app/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { requireContext } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Campaign' }

type Params = Promise<{ id: string }>
const UUID = /^[0-9a-f-]{36}$/i
const BASE_VARIABLES = ['firstName', 'lastName', 'company', 'title', 'website', 'senderFirstName']

export default function Page({ params }: { params: Params }) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Campaign" parent="Campaigns" />
          <PageBody>
            <Skeleton className="h-96 rounded-xl" />
          </PageBody>
        </>
      }
    >
      <Content params={params} />
    </Suspense>
  )
}

async function Content({ params }: { params: Params }) {
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const { ctx } = await requireContext()
  let campaign
  try {
    campaign = await getCampaign(ctx, id)
  } catch (err) {
    if (err instanceof SendryError && err.code === 'not_found') notFound()
    throw err
  }
  const [problems, mailboxes, lists, leads, custom, preview] = await Promise.all([
    launchProblems(ctx, id),
    listMailboxes(ctx),
    listLists(ctx),
    listCampaignLeads(ctx, id, { limit: 200 }),
    customFieldKeys(ctx),
    previewStep(ctx, id, 0).catch(() => null),
  ])
  return (
    <>
      <PageHeader title={campaign.name} parent="Campaigns" />
      <PageBody>
        <CampaignEditor
          key={campaign.id}
          campaign={{
            id: campaign.id,
            name: campaign.name,
            status: campaign.status,
            statusReason: campaign.statusReason,
            timezone: campaign.timezone,
            sendDays: campaign.sendDays,
            windowStartMinute: campaign.windowStartMinute,
            windowEndMinute: campaign.windowEndMinute,
            dailyLimit: campaign.dailyLimit,
            stopOnReply: campaign.stopOnReply,
            unsubscribeFooter: campaign.unsubscribeFooter,
            steps: campaign.steps.map((s) => ({
              waitDays: s.waitDays,
              threadMode: s.threadMode,
              subject: s.subject,
              body: s.body,
            })),
            mailboxIds: campaign.mailboxIds,
            stats: campaign.stats,
          }}
          problems={problems}
          mailboxes={mailboxes.map((m) => ({
            id: m.id,
            email: m.email,
            fromName: m.fromName,
            status: m.status,
            dailyLimit: m.dailyLimit,
          }))}
          lists={lists.map((l) => ({ id: l.id, name: l.name, size: l.size }))}
          leads={leads.map((l) => ({
            id: l.id,
            email: l.email,
            name: [l.firstName, l.lastName].filter(Boolean).join(' '),
            company: l.company,
            state: l.state,
            nextStep: l.nextStep,
            nextSendAt: l.nextSendAt?.toISOString() ?? null,
            mailboxEmail: l.mailboxEmail,
            stoppedReason: l.stoppedReason,
          }))}
          timezones={Intl.supportedValuesOf('timeZone')}
          variables={[...BASE_VARIABLES, ...custom]}
          preview={preview}
        />
      </PageBody>
    </>
  )
}
