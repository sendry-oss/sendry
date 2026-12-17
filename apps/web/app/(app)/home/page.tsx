import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { ArrowRight, Check } from 'lucide-react'
import { env } from '@sendry/config'
import {
  countLeads,
  getWorkspace,
  hasRole,
  listCampaigns,
  listMailboxes,
  listMembers,
} from '@sendry/core'
import { getWorkerStatus, type WorkerStatus } from '@sendry/queue'
import { initials } from '@/components/app/initials'
import { Stagger, StaggerItem } from '@/components/app/motion'
import { PageBody, PageHeader, PageTitle } from '@/components/app/page-header'
import { SequenceDiagram } from '@/components/app/sequence-diagram'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { requireContext } from '@/lib/server/auth'
import { cn } from '@/lib/utils'

export const metadata: Metadata = { title: 'Home' }

export default function HomePage() {
  return (
    <>
      <PageHeader title="Home" />
      <PageBody>
        <Suspense fallback={<HomeSkeleton />}>
          <HomeContent />
        </Suspense>
      </PageBody>
    </>
  )
}

const ROLE: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' }

async function HomeContent() {
  const { ctx } = await requireContext()
  const [workspace, members, worker, mailboxes, leadCount, campaigns] = await Promise.all([
    getWorkspace(ctx),
    listMembers(ctx),
    getWorkerStatus(),
    listMailboxes(ctx),
    countLeads(ctx),
    listCampaigns(ctx),
  ])
  const canInvite = hasRole(ctx, 'admin')

  const steps: { title: string; detail: string; done: boolean; href?: string; cta?: string }[] = [
    {
      title: 'Create a workspace',
      detail: 'Holds your mailboxes, leads and campaigns',
      done: true,
    },
    {
      title: 'Invite your team',
      detail: 'Teammates share the inbox and campaigns',
      done: members.length > 1,
      href: canInvite ? '/settings/members' : undefined,
      cta: 'Invite',
    },
    {
      title: 'Connect a mailbox',
      detail: 'Gmail, Outlook or any SMTP and IMAP account',
      done: mailboxes.length > 0,
      href: '/mailboxes',
      cta: 'Connect',
    },
    {
      title: 'Import leads',
      detail: 'Upload a CSV and map its columns',
      done: leadCount > 0,
      href: '/leads',
      cta: 'Import',
    },
    {
      title: 'Launch a campaign',
      detail: 'Write the steps and choose who gets them',
      done: campaigns.some((c) => c.startedAt),
      href: campaigns[0] ? `/campaigns/${campaigns[0].id}` : '/campaigns',
      cta: campaigns[0] ? 'Open' : 'Create',
    },
  ]
  const doneCount = steps.filter((s) => s.done).length

  return (
    <Stagger data-page="home">
      <StaggerItem>
        <PageTitle
          title={workspace.name}
          description={`${members.length} ${members.length === 1 ? 'member' : 'members'} · You are ${ROLE[ctx.role]?.toLowerCase()}`}
        />
      </StaggerItem>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid min-w-0 content-start gap-6">
          <StaggerItem>
            <SequenceDiagram />
          </StaggerItem>

          <StaggerItem>
            <section className="bg-card rounded-xl border">
              <div className="flex items-baseline justify-between px-5 pt-5 pb-3">
                <h2 className="text-[15px] font-medium">Get ready to send</h2>
                <span className="meta">
                  {doneCount} of {steps.length} done
                </span>
              </div>
              <ol>
                {steps.map((step, i) => (
                  <li
                    key={step.title}
                    className="hover:bg-muted/40 grid min-h-14 grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 border-t px-5 py-3 transition-colors"
                  >
                    <span className="meta">{String(i + 1).padStart(2, '0')}</span>
                    <div className="min-w-0">
                      <p
                        className={cn(
                          'text-sm',
                          step.done ? 'text-muted-foreground' : 'font-medium',
                        )}
                      >
                        {step.title}
                      </p>
                      {!step.done && (
                        <p className="text-muted-foreground text-[13px] sm:truncate">
                          {step.detail}
                        </p>
                      )}
                    </div>
                    {step.done ? (
                      <span className="text-muted-foreground flex items-center gap-1.5 text-[13px]">
                        <Check className="text-success size-4" /> Done
                      </span>
                    ) : step.href ? (
                      <Button asChild variant="outline" size="sm">
                        <Link href={step.href}>
                          {step.cta} <ArrowRight />
                        </Link>
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ol>
            </section>
          </StaggerItem>
        </div>

        <aside className="grid content-start gap-6">
          <StaggerItem>
            <section className="bg-card rounded-xl border">
              <div className="flex items-baseline justify-between px-4 pt-4 pb-2">
                <h2 className="text-sm font-medium">Team</h2>
                <span className="meta">{members.length}</span>
              </div>
              <ul className="px-2 pb-2">
                {members.slice(0, 6).map((m) => (
                  <li
                    key={m.id}
                    className="hover:bg-muted/50 flex h-10 items-center gap-3 rounded-md px-2 transition-colors"
                  >
                    <span className="bg-secondary flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-medium">
                      {initials(m.name)}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm">{m.name}</span>
                    <span className="meta">{ROLE[m.role] ?? m.role}</span>
                  </li>
                ))}
              </ul>
              <div className="border-t px-4 py-3">
                <Link
                  href="/settings/members"
                  className="text-soft-foreground hover:text-foreground inline-flex items-center gap-1 text-[13px] transition-colors"
                >
                  {canInvite ? 'Invite or manage members' : 'View members'}
                  <ArrowRight className="size-3.5" />
                </Link>
              </div>
            </section>
          </StaggerItem>

          <StaggerItem>
            <section className="bg-card rounded-xl border">
              <h2 className="px-4 pt-4 pb-2 text-sm font-medium">This instance</h2>
              <dl className="grid gap-0 px-4 pb-3 text-[13px]">
                <InstanceRow label="Worker">
                  <WorkerState status={worker} />
                </InstanceRow>
                <InstanceRow label="Sign-up">
                  {env().ALLOW_SIGNUP ? 'Open' : 'Invite only'}
                </InstanceRow>
                <InstanceRow label="Version">
                  <span className="font-mono text-xs">0.1.0</span>
                </InstanceRow>
              </dl>
            </section>
          </StaggerItem>
        </aside>
      </div>
    </Stagger>
  )
}

function InstanceRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex h-9 items-center justify-between gap-3 border-b last:border-b-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  )
}

function WorkerState({ status }: { status: WorkerStatus }) {
  const label =
    status.state === 'running'
      ? 'Running'
      : status.state === 'stopped'
        ? 'Not running'
        : 'Redis unreachable'
  return (
    <span className="inline-flex items-center gap-2" title={lastBeatTitle(status)}>
      <span className="relative flex size-2 items-center justify-center">
        {status.state === 'running' && (
          <span className="bg-success/50 absolute size-2 animate-ping rounded-full [animation-duration:2s]" />
        )}
        <span
          className={cn(
            'relative size-1.5 rounded-full',
            status.state === 'running' ? 'bg-success' : 'bg-destructive',
          )}
        />
      </span>
      {label}
    </span>
  )
}

function lastBeatTitle(status: WorkerStatus) {
  if (status.state !== 'running') return undefined
  return `Last heartbeat ${status.lastBeat.toLocaleTimeString()}`
}

function HomeSkeleton() {
  return (
    <div>
      <div className="mb-8 grid gap-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-40" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid gap-6">
          <Skeleton className="h-56 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
        <div className="grid content-start gap-6">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
        </div>
      </div>
    </div>
  )
}
