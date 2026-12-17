import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { ArrowRight, CheckCircle2, Circle } from 'lucide-react'
import { getWorkspace, listMembers } from '@sendry/core'
import { PageBody, PageHeader } from '@/components/app/page-header'
import { PageSkeleton } from '@/components/app/page-skeleton'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { requireContext } from '@/lib/server/auth'

export const metadata: Metadata = { title: 'Home' }

export default function HomePage() {
  return (
    <>
      <PageHeader title="Home" />
      <PageBody>
        <Suspense fallback={<PageSkeleton />}>
          <HomeContent />
        </Suspense>
      </PageBody>
    </>
  )
}

async function HomeContent() {
  const { ctx, user } = await requireContext()
  const [workspace, members] = await Promise.all([getWorkspace(ctx), listMembers(ctx)])

  const steps = [
    { title: 'Create your workspace', done: true },
    { title: 'Invite your team', done: members.length > 1, href: '/settings/members' },
    { title: 'Connect a mailbox', phase: 1 },
    { title: 'Import leads from CSV', phase: 1 },
    { title: 'Launch your first campaign', phase: 1 },
  ]

  return (
    <div className="grid gap-8">
      <div className="grid gap-1">
        <h2 className="text-2xl font-semibold tracking-tight">
          Welcome, {user.name.split(' ')[0]}
        </h2>
        <p className="text-muted-foreground text-sm">
          {workspace.name} · {members.length} {members.length === 1 ? 'member' : 'members'}
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Get started</CardTitle>
          <CardDescription>Everything you need to send your first campaign.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-1">
          {steps.map((s) => {
            const content = (
              <>
                {s.done ? (
                  <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-500" />
                ) : (
                  <Circle className="text-muted-foreground size-4" />
                )}
                <span className={s.done ? 'text-muted-foreground line-through' : ''}>
                  {s.title}
                </span>
                {s.phase && (
                  <Badge variant="secondary" className="ml-auto font-normal">
                    Coming soon
                  </Badge>
                )}
                {s.href && !s.done && (
                  <ArrowRight className="text-muted-foreground ml-auto size-4" />
                )}
              </>
            )
            return s.href && !s.done ? (
              <Link
                key={s.title}
                href={s.href}
                className="hover:bg-muted flex items-center gap-3 rounded-md px-2 py-2 text-sm"
              >
                {content}
              </Link>
            ) : (
              <div key={s.title} className="flex items-center gap-3 px-2 py-2 text-sm">
                {content}
              </div>
            )
          })}
        </CardContent>
      </Card>
    </div>
  )
}
