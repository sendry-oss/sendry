'use client'

import { AlertCircle, Check, Pause, Play, Plus, Send, Trash2 } from 'lucide-react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  addListToCampaignAction,
  launchCampaignAction,
  pauseCampaignAction,
  previewStepAction,
  saveSequenceAction,
  sendTestEmailAction,
  setCampaignMailboxesAction,
  updateCampaignAction,
} from '@/lib/server/actions'
import { cn } from '@/lib/utils'
import { STATUS, StatusDot, pct, type CampaignStatsView, type CampaignStatus } from './campaigns'
import { EASE } from './motion'
import { useAction } from './use-action'

export type StepDraft = {
  waitDays: number
  threadMode: 'same' | 'new'
  subject: string
  body: string
}

export type CampaignView = {
  id: string
  name: string
  status: CampaignStatus
  statusReason: string | null
  timezone: string
  sendDays: number[]
  windowStartMinute: number
  windowEndMinute: number
  dailyLimit: number | null
  stopOnReply: boolean
  unsubscribeFooter: boolean
  steps: StepDraft[]
  mailboxIds: string[]
  stats: CampaignStatsView
}

export type MailboxOption = {
  id: string
  email: string
  fromName: string
  status: 'active' | 'paused' | 'error'
  dailyLimit: number
}
export type ListOption = { id: string; name: string; size: number }
export type CampaignLeadRow = {
  id: string
  email: string
  name: string
  company: string | null
  state: string
  nextStep: number
  nextSendAt: string | null
  mailboxEmail: string | null
  stoppedReason: string | null
}

const TABS = ['Sequence', 'Leads', 'Schedule'] as const
type Tab = (typeof TABS)[number]

export function CampaignEditor({
  campaign,
  mailboxes,
  lists,
  leads,
  timezones,
  variables,
  preview,
}: {
  preview: Preview | null
  campaign: CampaignView
  mailboxes: MailboxOption[]
  lists: ListOption[]
  leads: CampaignLeadRow[]
  timezones: string[]
  variables: string[]
}) {
  const [tab, setTab] = useState<Tab>('Sequence')
  const draft = useSequenceDraft(campaign.id, campaign.steps, preview)
  return (
    <div className="grid gap-8">
      <Overview campaign={campaign} flush={draft.flush} />
      <div className="grid gap-6">
        <LayoutGroup id="campaign-tabs">
          <div role="tablist" className="flex gap-1 border-b">
            {TABS.map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn(
                  'relative -mb-px px-3 pb-2.5 text-sm transition-colors',
                  tab === t ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t}
                {t === 'Leads' && (
                  <span className="text-muted-foreground ml-1.5 text-xs tabular-nums">
                    {campaign.stats.leads}
                  </span>
                )}
                {tab === t && (
                  <motion.span
                    layoutId="tab-underline"
                    className="bg-foreground absolute inset-x-2 -bottom-px h-px"
                    transition={{ duration: 0.25, ease: EASE }}
                  />
                )}
              </button>
            ))}
          </div>
        </LayoutGroup>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE }}
          >
            {tab === 'Sequence' && (
              <SequenceEditor
                campaign={campaign}
                mailboxes={mailboxes}
                variables={variables}
                draft={draft}
              />
            )}
            {tab === 'Leads' && <LeadsTab campaign={campaign} lists={lists} leads={leads} />}
            {tab === 'Schedule' && (
              <ScheduleTab campaign={campaign} mailboxes={mailboxes} timezones={timezones} />
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------
// Overview and launch

function Overview({
  campaign: c,
  flush,
}: {
  campaign: CampaignView
  flush: () => Promise<boolean>
}) {
  const s = c.stats
  const finished = s.leads - s.active
  const figures = [
    {
      label: 'Leads',
      value: s.leads.toLocaleString(),
      note: `${s.active.toLocaleString()} in sequence`,
    },
    {
      label: 'Sent',
      value: s.sent.toLocaleString(),
      note: `${s.completed.toLocaleString()} finished`,
    },
    {
      label: 'Replied',
      value: s.replied.toLocaleString(),
      note: s.sent === 0 ? '–' : pct(s.replied, finished || s.leads),
      accent: true,
    },
    { label: 'Bounced', value: s.bounced.toLocaleString(), note: pct(s.bounced, s.sent) },
    {
      label: 'Unsubscribed',
      value: s.unsubscribed.toLocaleString(),
      note: pct(s.unsubscribed, s.sent),
    },
  ]
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-1.5">
          <h1 className="text-2xl font-medium tracking-[-0.01em]">{c.name}</h1>
          <p className="flex items-center gap-2 text-sm">
            <StatusDot status={c.status} />
            <span>{STATUS[c.status].label}</span>
            {c.statusReason && c.status === 'paused' && (
              <span className="text-muted-foreground">· {c.statusReason}</span>
            )}
          </p>
        </div>
        <LaunchControl campaign={c} flush={flush} />
      </div>
      <dl className="bg-border grid grid-cols-2 gap-px overflow-hidden rounded-xl border sm:grid-cols-5">
        {figures.map((f) => (
          <div key={f.label} className="bg-background grid gap-1 px-4 py-3">
            <dt className="text-muted-foreground text-xs">{f.label}</dt>
            <dd className={cn('text-xl tabular-nums', f.accent && s.replied > 0 && 'text-primary')}>
              {f.value}
            </dd>
            <dd className="meta">{f.note}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function LaunchControl({
  campaign: c,
  flush,
}: {
  campaign: CampaignView
  flush: () => Promise<boolean>
}) {
  const [pending, exec] = useAction()
  const [problems, setProblems] = useState<string[]>([])
  if (c.status === 'completed' || c.status === 'archived') return null
  if (c.status === 'active') {
    return (
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() => exec(() => pauseCampaignAction(c.id), 'Paused')}
      >
        <Pause />
        Pause
      </Button>
    )
  }
  const label = c.status === 'paused' ? 'Resume' : 'Launch'
  return (
    <>
      <Button
        size="sm"
        disabled={pending}
        onClick={() =>
          exec(
            async () => {
              // Launch what is on screen: save any edit still waiting first.
              if (!(await flush()))
                return { ok: false as const, error: 'Could not save the sequence' }
              return launchCampaignAction(c.id)
            },
            undefined,
            (r) => {
              if (!r.ok) return
              const found = (r.data as { problems: string[] } | undefined)?.problems ?? []
              if (found.length) setProblems(found)
              else toast.success(c.status === 'paused' ? 'Resumed' : 'Launched')
            },
          )
        }
      >
        <Play />
        {label}
      </Button>
      <Dialog open={problems.length > 0} onOpenChange={(o) => !o && setProblems([])}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Not ready to {label.toLowerCase()}</DialogTitle>
            <DialogDescription>Fix these first:</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-2">
            {problems.map((p) => (
              <li key={p} className="flex items-start gap-2 text-sm">
                <AlertCircle className="text-warning mt-0.5 size-4 shrink-0" />
                {p}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button onClick={() => setProblems([])}>Got it</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

// ---------------------------------------------------------------------------------------------
// Sequence

export type Preview = {
  subject: string
  text: string
  missing: string[]
  lead: { email: string; example: boolean }
}

function dayOf(steps: StepDraft[], i: number) {
  return steps.slice(1, i + 1).reduce((d, s) => d + s.waitDays, 0)
}

/**
 * The sequence being edited. Lives above the tabs so switching tabs keeps unsaved text, saves
 * run one at a time in the order they were made, and `flush` saves anything pending (used
 * before launch and when leaving the page).
 */
function useSequenceDraft(
  campaignId: string,
  initialSteps: StepDraft[],
  initialPreview: Preview | null,
) {
  const [steps, setSteps] = useState<StepDraft[]>(initialSteps)
  const [active, setActive] = useState(0)
  const [saved, setSaved] = useState<'saved' | 'dirty' | 'saving'>('saved')
  const [preview, setPreview] = useState<Preview | null>(initialPreview)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const latest = useRef(initialSteps)
  const dirty = useRef(false)
  const chain = useRef<Promise<boolean>>(Promise.resolve(true))
  const seq = useRef(0)

  const refreshPreview = async (position: number) => {
    const res = await previewStepAction(campaignId, position)
    if (res.ok) setPreview(res.data)
  }

  const save = (next: StepDraft[], position: number) => {
    const n = ++seq.current
    dirty.current = false
    setSaved('saving')
    chain.current = chain.current.then(async () => {
      const res = await saveSequenceAction(campaignId, next)
      // A newer save is queued behind this one: let it report.
      if (n !== seq.current) return res.ok
      if (!res.ok) {
        toast.error(res.error)
        dirty.current = true
        setSaved('dirty')
        return false
      }
      setSaved('saved')
      await refreshPreview(Math.min(position, next.length - 1))
      return true
    })
    return chain.current
  }

  const update = (i: number, patch: Partial<StepDraft>) => {
    const next = latest.current.map((s, j) => (j === i ? { ...s, ...patch } : s))
    latest.current = next
    setSteps(next)
    dirty.current = true
    setSaved('dirty')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void save(next, i), 700)
  }

  const flush = () => {
    clearTimeout(timer.current)
    return dirty.current ? save(latest.current, active) : chain.current
  }

  const structural = async (next: StepDraft[], nextActive: number) => {
    clearTimeout(timer.current)
    const prev = latest.current
    latest.current = next
    setSteps(next)
    setActive(nextActive)
    if (!(await save(next, nextActive))) {
      latest.current = prev
      setSteps(prev)
      setActive(Math.min(nextActive, prev.length - 1))
    }
  }

  const select = (i: number) => {
    setActive(i)
    void refreshPreview(i)
  }

  // Leaving the page with an edit still waiting: save it anyway.
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      if (dirty.current) void saveSequenceAction(campaignId, latest.current)
    },
    [campaignId],
  )

  return { steps, active, saved, preview, update, flush, structural, select }
}

type SequenceDraft = ReturnType<typeof useSequenceDraft>

function SequenceEditor({
  campaign: c,
  mailboxes,
  variables,
  draft,
}: {
  campaign: CampaignView
  mailboxes: MailboxOption[]
  variables: string[]
  draft: SequenceDraft
}) {
  const { steps, active, saved, preview, update, structural, select } = draft
  const fields = useRef<Record<string, HTMLInputElement | HTMLTextAreaElement | null>>({})
  const focused = useRef<string>('body-0')
  const live = c.status === 'active'

  const insertVariable = (name: string) => {
    const key = focused.current
    const el = fields.current[key]
    const [kind, idx] = key.split('-') as ['subject' | 'body', string]
    const i = Number(idx)
    const token = `{{${name}}}`
    const value = steps[i]?.[kind] ?? ''
    const start = el?.selectionStart ?? value.length
    const end = el?.selectionEnd ?? value.length
    update(i, { [kind]: value.slice(0, start) + token + value.slice(end) })
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + token.length, start + token.length)
    })
  }

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="grid gap-0">
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground mr-1 text-xs">Insert</span>
          {variables.map((v) => (
            <button
              key={v}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertVariable(v)}
              className="bg-secondary text-soft-foreground hover:text-foreground rounded-md px-1.5 py-0.5 font-mono text-[11px] transition-colors"
            >
              {v}
            </button>
          ))}
          <span className="meta ml-auto">
            {saved === 'saving' ? 'Saving' : saved === 'dirty' ? 'Unsaved' : 'Saved'}
          </span>
        </div>
        <ol className="grid">
          {steps.map((s, i) => (
            <li key={i} className="grid grid-cols-[48px_minmax(0,1fr)] gap-x-3">
              <div className="flex flex-col items-center">
                <span
                  className={cn(
                    'mt-3 rounded-md border px-1.5 py-0.5 font-mono text-[11px] tabular-nums transition-colors',
                    active === i ? 'border-foreground/30 text-foreground' : 'text-muted-foreground',
                  )}
                >
                  {i === 0 ? 'D0' : `D+${dayOf(steps, i)}`}
                </span>
                {i < steps.length - 1 && <span className="bg-border my-1 w-px flex-1" />}
              </div>
              <div className="pb-6">
                {i > 0 && (
                  <div className="text-muted-foreground mb-2 flex flex-wrap items-center gap-2 text-xs">
                    <span>Wait</span>
                    <Input
                      type="number"
                      min={0}
                      max={60}
                      aria-label={`Days to wait before email ${i + 1}`}
                      value={s.waitDays}
                      onChange={(e) =>
                        update(i, {
                          waitDays: Math.max(0, Math.min(60, Number(e.target.value) || 0)),
                        })
                      }
                      className="h-7 w-14 px-2 text-xs tabular-nums"
                    />
                    <span>{s.waitDays === 1 ? 'day' : 'days'}, then</span>
                    <button
                      type="button"
                      onClick={() =>
                        update(i, { threadMode: s.threadMode === 'same' ? 'new' : 'same' })
                      }
                      className="hover:text-foreground underline decoration-dotted underline-offset-4 transition-colors"
                    >
                      {s.threadMode === 'same' ? 'reply in the same thread' : 'start a new thread'}
                    </button>
                  </div>
                )}
                <div
                  onFocus={() => active !== i && select(i)}
                  className={cn(
                    'grid rounded-xl border transition-colors',
                    active === i ? 'border-foreground/20 bg-card' : 'hover:border-foreground/15',
                  )}
                >
                  <div className="flex items-center gap-2 border-b px-3">
                    <span className="text-muted-foreground w-14 shrink-0 text-xs">Subject</span>
                    <input
                      ref={(el) => {
                        fields.current[`subject-${i}`] = el
                      }}
                      onFocus={() => (focused.current = `subject-${i}`)}
                      value={s.subject}
                      maxLength={300}
                      onChange={(e) => update(i, { subject: e.target.value })}
                      placeholder={
                        i > 0 && s.threadMode === 'same'
                          ? `Re: ${steps[0]?.subject || 'first subject'}`
                          : 'Quick question about {{company}}'
                      }
                      className="placeholder:text-muted-foreground/70 h-10 min-w-0 flex-1 bg-transparent text-sm outline-none"
                    />
                    {steps.length > 1 && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove email ${i + 1}`}
                        disabled={live}
                        title={live ? 'Pause the campaign to remove emails' : undefined}
                        onClick={() => {
                          const next = steps.filter((_, j) => j !== i)
                          if (next[0]) next[0] = { ...next[0], waitDays: 0 }
                          void structural(next, Math.max(0, i - 1))
                        }}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                  <Textarea
                    ref={(el) => {
                      fields.current[`body-${i}`] = el
                    }}
                    onFocus={() => (focused.current = `body-${i}`)}
                    value={s.body}
                    maxLength={20000}
                    onChange={(e) => update(i, { body: e.target.value })}
                    placeholder={
                      i === 0
                        ? 'Hi {{firstName | there}},\n\nWrite it like a note to one person.'
                        : 'A short nudge. Add something new rather than “just following up”.'
                    }
                    className="min-h-36 resize-y rounded-none border-0 bg-transparent px-3 py-3 text-sm leading-relaxed shadow-none focus-visible:ring-0 dark:bg-transparent"
                  />
                </div>
              </div>
            </li>
          ))}
        </ol>
        <div className="grid grid-cols-[48px_minmax(0,1fr)] gap-x-3">
          <span />
          <div>
            <Button
              variant="outline"
              size="sm"
              disabled={steps.length >= 10 || live}
              title={live ? 'Pause the campaign to add emails' : undefined}
              onClick={() =>
                void structural(
                  [...steps, { waitDays: 3, threadMode: 'same', subject: '', body: '' }],
                  steps.length,
                )
              }
            >
              <Plus />
              Add follow-up
            </Button>
            {live && (
              <p className="meta mt-2">
                While sending you can edit wording and waits. Pause to add or remove emails.
              </p>
            )}
          </div>
        </div>
      </div>
      <PreviewPane
        campaignId={c.id}
        position={active}
        preview={preview}
        mailboxes={mailboxes.filter((m) => c.mailboxIds.includes(m.id))}
        flush={draft.flush}
      />
    </div>
  )
}

function PreviewPane({
  campaignId,
  position,
  preview,
  mailboxes,
  flush,
}: {
  campaignId: string
  position: number
  preview: Preview | null
  mailboxes: MailboxOption[]
  flush: () => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  const [to, setTo] = useState('')
  const [from, setFrom] = useState(mailboxes[0]?.id ?? '')
  const [pending, exec] = useAction()
  const sender = mailboxes.find((m) => m.id === from) ?? mailboxes[0]
  return (
    <aside className="grid gap-3 lg:sticky lg:top-20">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">Preview · email {position + 1}</p>
        <Button
          variant="ghost"
          size="sm"
          disabled={!mailboxes.length}
          onClick={() => setOpen(true)}
          title={mailboxes.length ? undefined : 'Choose a mailbox in Schedule first'}
        >
          <Send />
          Send test
        </Button>
      </div>
      <div className="bg-card overflow-hidden rounded-xl border">
        <dl className="grid grid-cols-[48px_minmax(0,1fr)] gap-x-3 gap-y-1.5 border-b px-4 py-3 text-[13px]">
          <dt className="text-muted-foreground">From</dt>
          <dd className="truncate">
            {sender ? `${sender.fromName} <${sender.email}>` : 'Your mailbox'}
          </dd>
          <dt className="text-muted-foreground">To</dt>
          <dd className="truncate">
            {preview?.lead.email ?? '…'}
            {preview?.lead.example && (
              <span className="text-muted-foreground"> · example lead</span>
            )}
          </dd>
          <dt className="text-muted-foreground">Subject</dt>
          <dd className="truncate font-medium">
            {preview?.subject || (
              <span className="text-muted-foreground font-normal">No subject</span>
            )}
          </dd>
        </dl>
        <AnimatePresence mode="wait" initial={false}>
          <motion.pre
            key={`${position}:${preview?.text.length ?? 0}`}
            initial={{ opacity: 0.4 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.2, ease: EASE }}
            className="max-h-[420px] overflow-auto px-4 py-4 font-sans text-sm leading-relaxed whitespace-pre-wrap"
          >
            {preview?.text || <span className="text-muted-foreground">Nothing written yet</span>}
          </motion.pre>
        </AnimatePresence>
        {preview && preview.missing.length > 0 && (
          <p className="text-warning border-t px-4 py-2.5 text-xs">
            This lead has no {preview.missing.join(', ')}. Add a fallback like{' '}
            <code className="font-mono">{`{{${preview.missing[0]} | there}}`}</code>
          </p>
        )}
      </div>
      <p className="meta">Spintax like {'{Hi|Hello}'} picks one option per lead.</p>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Send a test of email {position + 1}</DialogTitle>
            <DialogDescription>
              Rendered for the preview lead. Not counted in stats.
            </DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              exec(
                async () => {
                  if (!(await flush()))
                    return { ok: false as const, error: 'Could not save the sequence' }
                  return sendTestEmailAction(campaignId, { position, to, mailboxId: from })
                },
                `Test sent to ${to}`,
                (r) => r.ok && setOpen(false),
              )
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="test-to">Send to</Label>
              <Input
                id="test-to"
                type="email"
                required
                autoFocus
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="you@company.com"
              />
            </div>
            {mailboxes.length > 1 && (
              <div className="grid gap-2">
                <Label>From</Label>
                <Select value={from} onValueChange={setFrom}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {mailboxes.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.email}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                Send test
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </aside>
  )
}

// ---------------------------------------------------------------------------------------------
// Leads

const STATE_LABEL: Record<string, string> = {
  pending: 'Not started',
  in_progress: 'Sending',
  waiting: 'Waiting',
  completed: 'Finished',
  replied: 'Replied',
  bounced: 'Bounced',
  unsubscribed: 'Unsubscribed',
  stopped: 'Stopped',
  failed: 'Failed',
}

function LeadsTab({
  campaign: c,
  lists,
  leads,
}: {
  campaign: CampaignView
  lists: ListOption[]
  leads: CampaignLeadRow[]
}) {
  const [listId, setListId] = useState('')
  const [pending, exec] = useAction()
  const ended = c.status === 'completed' || c.status === 'archived'
  return (
    <div className="grid gap-6">
      {!ended && (
        <div className="flex flex-wrap items-center gap-2">
          <Select value={listId} onValueChange={setListId}>
            <SelectTrigger className="w-64" aria-label="List to add">
              <SelectValue placeholder={lists.length ? 'Choose a list' : 'No lists yet'} />
            </SelectTrigger>
            <SelectContent>
              {lists.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.name} <span className="text-muted-foreground tabular-nums">· {l.size}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="outline"
            disabled={!listId || pending}
            onClick={() =>
              exec(
                () => addListToCampaignAction(c.id, listId),
                undefined,
                (r) => {
                  if (!r.ok) return
                  const n = (r.data as number | undefined) ?? 0
                  toast.success(
                    n === 0
                      ? 'Everyone on that list is already in or not active'
                      : `Added ${n.toLocaleString()} ${n === 1 ? 'lead' : 'leads'}`,
                  )
                  setListId('')
                },
              )
            }
          >
            <Plus />
            Add list
          </Button>
          <span className="meta">Bounced, unsubscribed and blocked leads are skipped.</span>
        </div>
      )}
      {leads.length === 0 ? (
        <p className="text-muted-foreground rounded-xl border border-dashed p-8 text-[13px]">
          No leads in this campaign yet. Import leads into a list on the Leads page, then add the
          list here.
        </p>
      ) : (
        <div className="divide-y rounded-xl border">
          <div className="text-muted-foreground hidden grid-cols-[minmax(0,1fr)_120px_140px_minmax(0,180px)] gap-4 px-4 py-2 text-xs md:grid">
            <span>Lead</span>
            <span>State</span>
            <span>Next</span>
            <span>Mailbox</span>
          </div>
          {leads.map((l) => (
            <div
              key={l.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 px-4 py-2.5 text-[13px] md:grid-cols-[minmax(0,1fr)_120px_140px_minmax(0,180px)]"
            >
              <div className="min-w-0">
                <p className="truncate">{l.name || l.email}</p>
                <p className="meta truncate">
                  {l.name ? l.email : ''}
                  {l.company ? `${l.name ? ' · ' : ''}${l.company}` : ''}
                </p>
              </div>
              <span
                className={cn(
                  l.state === 'replied' && 'text-primary',
                  ['bounced', 'failed'].includes(l.state) && 'text-destructive',
                )}
              >
                {STATE_LABEL[l.state] ?? l.state}
              </span>
              <span className="text-muted-foreground hidden md:block">
                {['pending', 'waiting', 'in_progress'].includes(l.state)
                  ? `Email ${l.nextStep + 1}${l.nextSendAt ? ` · ${new Date(l.nextSendAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : ''}`
                  : (l.stoppedReason ?? '–')}
              </span>
              <span className="text-muted-foreground hidden truncate md:block">
                {l.mailboxEmail ?? '–'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------
// Schedule and mailboxes

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const ORDER = [1, 2, 3, 4, 5, 6, 0]
const toTime = (m: number) =>
  `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const fromTime = (v: string) => {
  const [h, m] = v.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

function ScheduleTab({
  campaign: c,
  mailboxes,
  timezones,
}: {
  campaign: CampaignView
  mailboxes: MailboxOption[]
  timezones: string[]
}) {
  const [form, setForm] = useState({
    timezone: c.timezone,
    sendDays: c.sendDays,
    start: toTime(c.windowStartMinute),
    end: toTime(c.windowEndMinute),
    dailyLimit: c.dailyLimit?.toString() ?? '',
    stopOnReply: c.stopOnReply,
    unsubscribeFooter: c.unsubscribeFooter,
  })
  const [selected, setSelected] = useState<string[]>(c.mailboxIds)
  const [pending, exec] = useAction()
  const [boxPending, execBoxes] = useAction()
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }))
  const capacity = mailboxes
    .filter((m) => selected.includes(m.id) && m.status === 'active')
    .reduce((n, m) => n + m.dailyLimit, 0)

  return (
    <div className="grid gap-10 lg:grid-cols-2">
      <form
        className="grid content-start gap-6"
        onSubmit={(e) => {
          e.preventDefault()
          exec(
            () =>
              updateCampaignAction(c.id, {
                timezone: form.timezone,
                sendDays: form.sendDays,
                windowStartMinute: fromTime(form.start),
                windowEndMinute: form.end === '00:00' ? 1440 : fromTime(form.end),
                dailyLimit: form.dailyLimit ? Number(form.dailyLimit) : null,
                stopOnReply: form.stopOnReply,
                unsubscribeFooter: form.unsubscribeFooter,
              }),
            'Schedule saved',
          )
        }}
      >
        <div>
          <p className="text-sm font-medium">When to send</p>
          <p className="meta">
            Emails go out at random gaps inside this window, in the timezone below.
          </p>
        </div>
        <div className="grid gap-2">
          <Label>Days</Label>
          <div className="flex flex-wrap gap-1">
            {ORDER.map((d) => {
              const on = form.sendDays.includes(d)
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    set(
                      'sendDays',
                      on ? form.sendDays.filter((x) => x !== d) : [...form.sendDays, d].sort(),
                    )
                  }
                  className={cn(
                    'h-8 w-11 rounded-md border text-xs transition-colors',
                    on
                      ? 'bg-foreground text-background border-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {DAYS[d]}
                </button>
              )
            })}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-2">
            <Label htmlFor="start">From</Label>
            <Input
              id="start"
              type="time"
              value={form.start}
              onChange={(e) => set('start', e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="end">Until</Label>
            <Input
              id="end"
              type="time"
              value={form.end}
              onChange={(e) => set('end', e.target.value)}
            />
          </div>
        </div>
        <div className="grid gap-2">
          <Label>Timezone</Label>
          <Select value={form.timezone} onValueChange={(v) => set('timezone', v)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {timezones.map((t) => (
                <SelectItem key={t} value={t}>
                  {t.replaceAll('_', ' ')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="limit">Campaign daily limit</Label>
          <Input
            id="limit"
            type="number"
            min={1}
            placeholder="No limit"
            value={form.dailyLimit}
            onChange={(e) => set('dailyLimit', e.target.value)}
            className="w-56"
          />
        </div>
        <div className="grid gap-3">
          <Toggle
            checked={form.stopOnReply}
            onChange={(v) => set('stopOnReply', v)}
            label="Stop a lead's sequence when they reply"
          />
          <Toggle
            checked={form.unsubscribeFooter}
            onChange={(v) => set('unsubscribeFooter', v)}
            label="Add an unsubscribe line to each email"
            note="The one-click unsubscribe header is always sent."
          />
        </div>
        <div>
          <Button type="submit" size="sm" disabled={pending}>
            Save schedule
          </Button>
        </div>
      </form>

      <div className="grid content-start gap-4">
        <div>
          <p className="text-sm font-medium">Send from</p>
          <p className="meta">
            Leads are spread across these mailboxes and stay with the first one that emails them.
          </p>
        </div>
        {mailboxes.length === 0 ? (
          <p className="text-muted-foreground rounded-xl border border-dashed p-6 text-[13px]">
            No mailboxes connected. Connect one on the Mailboxes page.
          </p>
        ) : (
          <div className="divide-y rounded-xl border">
            {mailboxes.map((m) => {
              const on = selected.includes(m.id)
              return (
                <label
                  key={m.id}
                  className="hover:bg-accent/30 flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors"
                >
                  <span
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded border transition-colors',
                      on && 'bg-foreground border-foreground text-background',
                    )}
                  >
                    {on && <Check className="size-3" />}
                  </span>
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={on}
                    onChange={() =>
                      setSelected(on ? selected.filter((x) => x !== m.id) : [...selected, m.id])
                    }
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{m.email}</span>
                    <span className="meta">
                      {m.status === 'active'
                        ? `${m.dailyLimit} a day`
                        : m.status === 'paused'
                          ? 'Paused'
                          : 'Needs attention'}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>
        )}
        {mailboxes.length > 0 && (
          <div className="flex items-center gap-3">
            <Button
              size="sm"
              variant="outline"
              disabled={boxPending}
              onClick={() =>
                execBoxes(() => setCampaignMailboxesAction(c.id, selected), 'Mailboxes saved')
              }
            >
              Save mailboxes
            </Button>
            <span className="meta tabular-nums">
              Up to {capacity.toLocaleString()} emails a day
            </span>
          </div>
        )}
      </div>
    </div>
  )
}

function Toggle({
  checked,
  onChange,
  label,
  note,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  note?: string
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative mt-0.5 h-4 w-7 shrink-0 rounded-full transition-colors',
          checked ? 'bg-foreground' : 'bg-input',
        )}
      >
        <motion.span
          className="bg-background absolute top-0.5 left-0.5 size-3 rounded-full"
          animate={{ x: checked ? 12 : 0 }}
          transition={{ duration: 0.18, ease: EASE }}
        />
      </button>
      <span className="grid gap-0.5">
        <span className="text-sm">{label}</span>
        {note && <span className="meta">{note}</span>}
      </span>
    </label>
  )
}
