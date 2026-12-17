import type { Metadata } from 'next'
import { Suspense } from 'react'
import { Mail } from 'lucide-react'
import { hasRole, listMailboxes, MAILBOX_PRESETS } from '@sendry/core'
import { ConnectMailbox, MailboxList, type Preset } from '@/components/app/mailboxes'
import { PageBody, PageHeader, PageTitle } from '@/components/app/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { requireContext } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Mailboxes' }

const presets: Preset[] = Object.entries(MAILBOX_PRESETS).map(([id, p]) => ({
  id,
  label: p.label,
  help: p.help,
  smtp: { ...p.smtp },
  imap: { ...p.imap },
}))

export default function Page() {
  return (
    <>
      <PageHeader title="Mailboxes" />
      <PageBody>
        <Suspense fallback={<ListSkeleton />}>
          <Content />
        </Suspense>
      </PageBody>
    </>
  )
}

async function Content() {
  const { ctx } = await requireContext()
  const mailboxes = await listMailboxes(ctx)
  const canManage = hasRole(ctx, 'admin')
  const capacity = mailboxes
    .filter((m) => m.status === 'active')
    .reduce((n, m) => n + m.dailyLimit, 0)
  return (
    <>
      <PageTitle
        title="Mailboxes"
        description={
          mailboxes.length === 0
            ? 'The addresses your campaigns send from'
            : `${mailboxes.length} connected · up to ${capacity} emails a day`
        }
        actions={canManage && mailboxes.length > 0 && <ConnectMailbox presets={presets} />}
      />
      {mailboxes.length === 0 ? (
        <div className="grid justify-items-start gap-4 rounded-xl border border-dashed p-8">
          <span className="bg-secondary text-soft-foreground flex size-9 items-center justify-center rounded-lg">
            <Mail className="size-4" />
          </span>
          <div className="grid gap-1">
            <p className="text-sm font-medium">No mailboxes yet</p>
            <p className="text-muted-foreground max-w-md text-[13px]">
              Connect any account that supports SMTP and IMAP: Google Workspace, Microsoft 365,
              Zoho, Fastmail or your own server. Spread sending across several mailboxes to keep
              each one under 30 to 50 emails a day.
            </p>
          </div>
          {canManage ? (
            <ConnectMailbox presets={presets} />
          ) : (
            <p className="text-muted-foreground text-[13px]">Ask an admin to connect one.</p>
          )}
        </div>
      ) : (
        <MailboxList
          mailboxes={mailboxes.map((m) => ({
            id: m.id,
            email: m.email,
            fromName: m.fromName,
            status: m.status,
            statusReason: m.statusReason,
            dailyLimit: m.dailyLimit,
            minGapSeconds: m.minGapSeconds,
            maxGapSeconds: m.maxGapSeconds,
            timezone: m.timezone,
            sentToday: m.sentToday,
            smtpHost: m.smtpHost,
          }))}
          canManage={canManage}
        />
      )}
    </>
  )
}

function ListSkeleton() {
  return (
    <div className="grid gap-8">
      <div className="grid gap-2">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-56" />
      </div>
      <Skeleton className="h-40 w-full rounded-xl" />
    </div>
  )
}
