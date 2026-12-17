'use client'

import { Megaphone, MoreHorizontal, Pause, Play, Plus } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  archiveCampaignAction,
  createCampaignAction,
  launchCampaignAction,
  pauseCampaignAction,
} from '@/lib/server/actions'
import { cn } from '@/lib/utils'
import { ConfirmDialog } from './confirm-dialog'
import { useAction } from './use-action'

export type CampaignStatus = 'draft' | 'active' | 'paused' | 'completed' | 'archived'

export type CampaignStatsView = {
  leads: number
  active: number
  completed: number
  sent: number
  replied: number
  bounced: number
  unsubscribed: number
}

export type CampaignRow = {
  id: string
  name: string
  status: CampaignStatus
  statusReason: string | null
  steps: number
  createdAt: string
  stats: CampaignStatsView
}

export const STATUS: Record<CampaignStatus, { label: string; dot: string; live?: boolean }> = {
  draft: { label: 'Draft', dot: 'bg-muted-foreground/40' },
  active: { label: 'Sending', dot: 'bg-success', live: true },
  paused: { label: 'Paused', dot: 'bg-warning' },
  completed: { label: 'Completed', dot: 'bg-foreground/60' },
  archived: { label: 'Archived', dot: 'bg-muted-foreground/30' },
}

export function StatusDot({ status }: { status: CampaignStatus }) {
  const s = STATUS[status]
  return (
    <span className="relative flex size-2 shrink-0">
      {s.live && (
        <span className="bg-success absolute inset-0 animate-ping rounded-full opacity-40 [animation-duration:2.4s]" />
      )}
      <span className={cn('relative size-2 rounded-full', s.dot)} />
    </span>
  )
}

export const pct = (n: number, of: number) =>
  of === 0 ? '–' : `${((n / of) * 100).toFixed(n / of < 0.1 && n > 0 ? 1 : 0)}%`

export function NewCampaign({ timezone, variant }: { timezone: string; variant?: 'primary' }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [pending, exec] = useAction()
  return (
    <>
      <Button
        size="sm"
        variant={variant === 'primary' ? 'default' : 'outline'}
        onClick={() => setOpen(true)}
      >
        <Plus />
        New campaign
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>New campaign</DialogTitle>
            <DialogDescription>
              Starts with three emails: a first touch and two follow-ups. You can change that next.
            </DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              exec(() => createCampaignAction(name.trim() || 'Untitled campaign', timezone))
            }}
          >
            <Label htmlFor="campaign-name">Name</Label>
            <Input
              id="campaign-name"
              autoFocus
              placeholder="Q1 freight leads"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
            />
            <DialogFooter className="mt-4">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                Create
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function CampaignList({ rows }: { rows: CampaignRow[] }) {
  return (
    <div className="divide-y rounded-xl border">
      <div className="text-muted-foreground hidden grid-cols-[minmax(0,1fr)_96px_80px_80px_96px_40px] items-center gap-4 px-4 py-2 text-xs md:grid">
        <span>Campaign</span>
        <span>Status</span>
        <span className="text-right">Leads</span>
        <span className="text-right">Sent</span>
        <span className="text-right">Replied</span>
        <span />
      </div>
      {rows.map((c) => (
        <CampaignListRow key={c.id} c={c} />
      ))}
    </div>
  )
}

function CampaignListRow({ c }: { c: CampaignRow }) {
  const [pending, exec] = useAction()
  const [confirm, setConfirm] = useState(false)
  return (
    <div className="hover:bg-accent/30 relative grid grid-cols-[minmax(0,1fr)_40px] items-center gap-x-4 gap-y-1 px-4 py-3 transition-colors md:grid-cols-[minmax(0,1fr)_96px_80px_80px_96px_40px]">
      <div className="min-w-0">
        <Link
          href={`/campaigns/${c.id}`}
          className="truncate text-sm font-medium after:absolute after:inset-0"
        >
          {c.name}
        </Link>
        <p className="meta truncate">
          {c.steps} {c.steps === 1 ? 'email' : 'emails'} · created{' '}
          {new Date(c.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
        </p>
      </div>
      <span className="order-3 flex items-center gap-2 text-[13px] md:order-none">
        <StatusDot status={c.status} />
        {STATUS[c.status].label}
      </span>
      <span className="meta md:text-foreground order-4 text-right tabular-nums md:order-none md:text-[13px]">
        {c.stats.leads.toLocaleString()}
      </span>
      <span className="meta md:text-foreground order-5 text-right tabular-nums md:order-none md:text-[13px]">
        {c.stats.sent.toLocaleString()}
      </span>
      <span className="order-6 text-right text-[13px] tabular-nums md:order-none">
        {c.stats.replied.toLocaleString()}
        <span className="text-muted-foreground ml-1.5 text-xs">
          {c.stats.sent === 0
            ? ''
            : pct(c.stats.replied, c.stats.leads - c.stats.active || c.stats.leads)}
        </span>
      </span>
      <div className="relative z-10 justify-self-end">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Campaign actions" disabled={pending}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {c.status === 'active' ? (
              <DropdownMenuItem onSelect={() => exec(() => pauseCampaignAction(c.id), 'Paused')}>
                <Pause />
                Pause
              </DropdownMenuItem>
            ) : c.status === 'paused' ? (
              <DropdownMenuItem onSelect={() => exec(() => launchCampaignAction(c.id), 'Resumed')}>
                <Play />
                Resume
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => setConfirm(true)}>Archive</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Archive ${c.name}?`}
        description="It stops sending and leaves this list. Replies still arrive in the mailboxes."
        confirmLabel="Archive"
        onConfirm={() => exec(() => archiveCampaignAction(c.id), 'Archived')}
      />
    </div>
  )
}

export function CampaignsEmpty({ timezone }: { timezone: string }) {
  return (
    <div className="grid justify-items-start gap-4 rounded-xl border border-dashed p-8">
      <span className="bg-secondary text-soft-foreground flex size-9 items-center justify-center rounded-lg">
        <Megaphone className="size-4" />
      </span>
      <div className="grid gap-1">
        <p className="text-sm font-medium">No campaigns yet</p>
        <p className="text-muted-foreground max-w-md text-[13px]">
          A campaign is a short sequence of emails sent to a list of leads from your mailboxes, a
          few days apart. Anyone who replies stops getting the rest.
        </p>
      </div>
      <NewCampaign timezone={timezone} variant="primary" />
    </div>
  )
}
