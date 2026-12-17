import type { Metadata } from 'next'
import { Suspense } from 'react'
import { Users } from 'lucide-react'
import { countLeads, listLeads, listLists } from '@sendry/core'
import { ImportLeads } from '@/components/app/lead-import'
import { AddLead, LeadFilters, LeadsTable, type LeadRow } from '@/components/app/leads'
import { PageBody, PageHeader, PageTitle } from '@/components/app/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { requireContext } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Leads' }

type Search = Promise<{ q?: string; list?: string; status?: string }>

export default function Page({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader title="Leads" />
      <PageBody>
        <Suspense fallback={<LeadsSkeleton />}>
          <Content searchParams={searchParams} />
        </Suspense>
      </PageBody>
    </>
  )
}

const STATUSES = ['active', 'bounced', 'unsubscribed', 'do_not_contact'] as const
const UUID = /^[0-9a-f-]{36}$/i

async function Content({ searchParams }: { searchParams: Search }) {
  const { ctx } = await requireContext()
  const sp = await searchParams
  const query = {
    search: sp.q?.slice(0, 200) || undefined,
    listId: sp.list && UUID.test(sp.list) ? sp.list : undefined,
    status: STATUSES.find((s) => s === sp.status),
  }
  const [total, lists, page] = await Promise.all([
    countLeads(ctx),
    listLists(ctx),
    listLeads(ctx, { ...query, limit: 50 }),
  ])
  const listOptions = lists.map((l) => ({ id: l.id, name: l.name, size: l.size }))

  return (
    <>
      <PageTitle
        title="Leads"
        description={
          total === 0
            ? 'People your campaigns email'
            : `${total.toLocaleString()} ${total === 1 ? 'lead' : 'leads'} · ${lists.length} ${lists.length === 1 ? 'list' : 'lists'}`
        }
        actions={
          <>
            <AddLead lists={listOptions} />
            <ImportLeads lists={listOptions} />
          </>
        }
      />
      {total === 0 ? (
        <div className="grid justify-items-start gap-4 rounded-xl border border-dashed p-8">
          <span className="bg-secondary text-soft-foreground flex size-9 items-center justify-center rounded-lg">
            <Users className="size-4" />
          </span>
          <div className="grid gap-1">
            <p className="text-sm font-medium">No leads yet</p>
            <p className="text-muted-foreground max-w-md text-[13px]">
              Import a CSV from a spreadsheet, Apollo, or an Instantly or Smartlead export. Columns
              map to lead fields automatically, and anything extra becomes a custom field you can
              use in emails.
            </p>
          </div>
        </div>
      ) : (
        <div className="grid gap-4">
          <LeadFilters lists={listOptions} />
          <LeadsTable
            initial={page.leads.map(
              (l) => ({ ...l, createdAt: l.createdAt.toISOString() }) as LeadRow,
            )}
            nextCursor={page.nextCursor}
            query={query}
            lists={listOptions}
          />
        </div>
      )}
    </>
  )
}

function LeadsSkeleton() {
  return (
    <div className="grid gap-8">
      <div className="grid gap-2">
        <Skeleton className="h-7 w-32" />
        <Skeleton className="h-4 w-48" />
      </div>
      <div className="grid gap-4">
        <Skeleton className="h-8 w-96 max-w-full" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    </div>
  )
}
