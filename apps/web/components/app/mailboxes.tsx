'use client'

import { ChevronDown, Mail, MoreHorizontal, Pause, Play, Plus, Trash2 } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  connectMailboxAction,
  deleteMailboxAction,
  setMailboxStatusAction,
  updateMailboxAction,
} from '@/lib/server/actions'
import { cn } from '@/lib/utils'
import { ConfirmDialog } from './confirm-dialog'
import { EASE } from './motion'
import { useAction } from './use-action'

export type Preset = {
  id: string
  label: string
  help: string
  smtp: { host: string; port: number; secure: boolean }
  imap: { host: string; port: number; secure: boolean }
}

export type MailboxView = {
  id: string
  email: string
  fromName: string
  status: 'active' | 'paused' | 'error'
  statusReason: string | null
  dailyLimit: number
  minGapSeconds: number
  maxGapSeconds: number
  timezone: string
  sentToday: number
  smtpHost: string
}

// ---------------------------------------------------------------------------------------------
// Connect

function Field({
  id,
  label,
  hint,
  className,
  children,
}: {
  id: string
  label: string
  hint?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={cn('grid gap-1.5', className)}>
      <Label htmlFor={id} className="text-[13px]">
        {label}
      </Label>
      {children}
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  )
}

function SecuritySelect({
  id,
  value,
  onChange,
}: {
  id: string
  value: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <Select value={value ? 'tls' : 'starttls'} onValueChange={(v) => onChange(v === 'tls')}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="tls">SSL/TLS</SelectItem>
        <SelectItem value="starttls">STARTTLS</SelectItem>
      </SelectContent>
    </Select>
  )
}

function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export function ConnectMailbox({ presets }: { presets: Preset[] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus />
        Connect mailbox
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[520px]">
          {open && <ConnectForm presets={presets} onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

function ConnectForm({ presets, onDone }: { presets: Preset[]; onDone: () => void }) {
  const [pending, exec] = useAction()
  const [presetId, setPresetId] = useState(presets[0]!.id)
  const preset = presets.find((p) => p.id === presetId)!
  const [email, setEmail] = useState('')
  const [fromName, setFromName] = useState('')
  const [password, setPassword] = useState('')
  const [advanced, setAdvanced] = useState(presetId === 'custom')
  const [smtp, setSmtp] = useState({ ...preset.smtp, user: '', password: '' })
  const [imap, setImap] = useState({ ...preset.imap, user: '', password: '' })
  const [dailyLimit, setDailyLimit] = useState(30)
  const [error, setError] = useState<string | null>(null)

  function pickPreset(id: string) {
    const next = presets.find((p) => p.id === id)!
    setPresetId(id)
    setSmtp((s) => ({ ...s, ...next.smtp }))
    setImap((s) => ({ ...s, ...next.imap }))
    if (id === 'custom') setAdvanced(true)
  }

  function submit() {
    setError(null)
    const s = { ...smtp, user: smtp.user || email, password: smtp.password || password }
    const i = { ...imap, user: imap.user || email, password: imap.password || password }
    exec(
      () =>
        connectMailboxAction({
          email,
          fromName,
          smtp: s,
          imap: i,
          dailyLimit,
          minGapSeconds: 300,
          maxGapSeconds: 720,
          timezone: browserTimeZone(),
          signature: '',
        }),
      `${email} connected`,
      (r) => {
        if (r.ok) onDone()
        else setError(r.error)
      },
      { quietErrors: true },
    )
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      className="grid gap-5"
    >
      <DialogHeader>
        <DialogTitle>Connect a mailbox</DialogTitle>
        <DialogDescription>
          Sendry sends over SMTP and reads replies over IMAP. We test both before saving, and the
          password is encrypted at rest.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4">
        <Field id="mb-provider" label="Provider" hint={preset.help}>
          <Select value={presetId} onValueChange={pickPreset}>
            <SelectTrigger id="mb-provider" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {presets.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="mb-email" label="Email address">
            <Input
              id="mb-email"
              type="email"
              required
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="maya@yourdomain.com"
            />
          </Field>
          <Field id="mb-from" label="Sender name">
            <Input
              id="mb-from"
              value={fromName}
              onChange={(e) => setFromName(e.target.value)}
              placeholder="Maya Reyes"
            />
          </Field>
        </div>
        <Field
          id="mb-password"
          label={presetId === 'google' || presetId === 'fastmail' ? 'App password' : 'Password'}
        >
          <Input
            id="mb-password"
            type="password"
            required={!smtp.password || !imap.password}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>

        <button
          type="button"
          onClick={() => setAdvanced((a) => !a)}
          className="text-soft-foreground hover:text-foreground flex w-fit items-center gap-1 text-[13px] transition-colors"
          aria-expanded={advanced}
        >
          <ChevronDown
            className={cn('size-3.5 transition-transform', advanced ? 'rotate-0' : '-rotate-90')}
          />
          Server settings
        </button>
        <AnimatePresence initial={false}>
          {advanced && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: EASE }}
              className="overflow-hidden"
            >
              <div className="grid gap-4 pb-1">
                {(
                  [
                    ['SMTP', 'Outgoing', smtp, setSmtp],
                    ['IMAP', 'Incoming', imap, setImap],
                  ] as const
                ).map(([key, label, value, set]) => (
                  <fieldset key={key} className="grid gap-3 rounded-lg border p-3">
                    <legend className="text-muted-foreground px-1 text-xs">
                      {label} <span className="meta">{key}</span>
                    </legend>
                    <div className="grid grid-cols-[1fr_88px_120px] gap-2">
                      <Field id={`${key}-host`} label="Host">
                        <Input
                          id={`${key}-host`}
                          required
                          value={value.host}
                          onChange={(e) => set((s) => ({ ...s, host: e.target.value }))}
                          placeholder={key === 'SMTP' ? 'smtp.example.com' : 'imap.example.com'}
                        />
                      </Field>
                      <Field id={`${key}-port`} label="Port">
                        <Input
                          id={`${key}-port`}
                          inputMode="numeric"
                          required
                          value={value.port}
                          onChange={(e) =>
                            set((s) => ({ ...s, port: Number(e.target.value) || 0 }))
                          }
                        />
                      </Field>
                      <Field id={`${key}-sec`} label="Security">
                        <SecuritySelect
                          id={`${key}-sec`}
                          value={value.secure}
                          onChange={(secure) => set((s) => ({ ...s, secure }))}
                        />
                      </Field>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Field id={`${key}-user`} label="Username">
                        <Input
                          id={`${key}-user`}
                          autoComplete="off"
                          value={value.user}
                          onChange={(e) => set((s) => ({ ...s, user: e.target.value }))}
                          placeholder={email || 'Same as email'}
                        />
                      </Field>
                      <Field id={`${key}-pass`} label="Password">
                        <Input
                          id={`${key}-pass`}
                          type="password"
                          autoComplete="new-password"
                          value={value.password}
                          onChange={(e) => set((s) => ({ ...s, password: e.target.value }))}
                          placeholder="Same as above"
                        />
                      </Field>
                    </div>
                  </fieldset>
                ))}
                <Field
                  id="mb-limit"
                  label="Daily sending limit"
                  hint="New mailboxes should start low (20 to 40) and ramp up over weeks"
                >
                  <Input
                    id="mb-limit"
                    inputMode="numeric"
                    value={dailyLimit}
                    onChange={(e) => setDailyLimit(Number(e.target.value) || 0)}
                    className="w-28"
                  />
                </Field>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {error && (
          <p
            role="alert"
            className="border-destructive/30 bg-destructive/5 text-destructive rounded-md border px-3 py-2 text-[13px]"
          >
            {error}
          </p>
        )}
      </div>

      <DialogFooter>
        <Button type="submit" disabled={pending || !email}>
          {pending ? 'Testing connection…' : 'Test and connect'}
        </Button>
      </DialogFooter>
    </form>
  )
}

// ---------------------------------------------------------------------------------------------
// List

const STATUS: Record<MailboxView['status'], { label: string; dot: string }> = {
  active: { label: 'Sending', dot: 'bg-success' },
  paused: { label: 'Paused', dot: 'bg-muted-foreground/50' },
  error: { label: 'Needs attention', dot: 'bg-destructive' },
}

export function MailboxList({
  mailboxes,
  canManage,
}: {
  mailboxes: MailboxView[]
  canManage: boolean
}) {
  return (
    <div className="divide-y rounded-xl border">
      <div className="text-muted-foreground hidden grid-cols-[minmax(0,1fr)_140px_160px_40px] items-center gap-4 px-4 py-2 text-xs md:grid">
        <span>Mailbox</span>
        <span>Status</span>
        <span>Sent today</span>
        <span />
      </div>
      {mailboxes.map((m) => (
        <MailboxRow key={m.id} mailbox={m} canManage={canManage} />
      ))}
    </div>
  )
}

function MailboxRow({ mailbox: m, canManage }: { mailbox: MailboxView; canManage: boolean }) {
  const [pending, exec] = useAction()
  const [confirm, setConfirm] = useState(false)
  const [editing, setEditing] = useState(false)
  const used = Math.min(1, m.sentToday / Math.max(1, m.dailyLimit))
  const status = STATUS[m.status]
  return (
    <div className="hover:bg-accent/30 grid grid-cols-[minmax(0,1fr)_40px] items-center gap-x-4 gap-y-2 px-4 py-3 transition-colors md:grid-cols-[minmax(0,1fr)_140px_160px_40px]">
      <div className="flex min-w-0 items-center gap-3">
        <span className="bg-secondary text-soft-foreground flex size-8 shrink-0 items-center justify-center rounded-md">
          <Mail className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{m.email}</p>
          <p className="text-muted-foreground truncate text-xs">
            {m.fromName || 'No sender name'} · {m.smtpHost}
          </p>
        </div>
      </div>

      <div className="order-3 col-span-2 flex items-center gap-2 text-[13px] md:order-none md:col-span-1">
        <span className="relative flex size-2">
          {m.status === 'active' && (
            <span className="bg-success absolute inset-0 animate-ping rounded-full opacity-40 [animation-duration:2.4s]" />
          )}
          <span className={cn('relative size-2 rounded-full', status.dot)} />
        </span>
        <span title={m.statusReason ?? undefined}>{status.label}</span>
      </div>

      <div className="order-4 col-span-2 grid gap-1.5 md:order-none md:col-span-1">
        <span className="meta">
          {m.sentToday} / {m.dailyLimit}
        </span>
        <span className="bg-secondary h-1 overflow-hidden rounded-full">
          <motion.span
            className="bg-foreground/70 block h-full origin-left rounded-full"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: used }}
            transition={{ duration: 0.6, ease: EASE }}
          />
        </span>
      </div>

      <div className="justify-self-end">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${m.email}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {m.status === 'paused' || m.status === 'error' ? (
              <DropdownMenuItem
                disabled={pending}
                onSelect={() =>
                  exec(() => setMailboxStatusAction(m.id, 'active'), 'Sending resumed')
                }
              >
                <Play />
                Resume
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                disabled={pending}
                onSelect={() => exec(() => setMailboxStatusAction(m.id, 'paused'), 'Paused')}
              >
                <Pause />
                Pause sending
              </DropdownMenuItem>
            )}
            {canManage && (
              <>
                <DropdownMenuItem onSelect={() => setEditing(true)}>
                  Limits and gaps
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirm(true)}>
                  <Trash2 />
                  Remove
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {m.statusReason && m.status !== 'active' && m.statusReason !== 'Paused by a teammate' && (
        <p
          className={cn(
            'order-5 col-span-full text-xs',
            m.status === 'error' ? 'text-destructive' : 'text-warning',
          )}
        >
          {m.statusReason}
        </p>
      )}

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Remove ${m.email}?`}
        description="Campaigns stop sending from it. Sent history for this mailbox is deleted."
        confirmLabel="Remove mailbox"
        pending={pending}
        onConfirm={() =>
          exec(
            () => deleteMailboxAction(m.id),
            'Mailbox removed',
            () => setConfirm(false),
          )
        }
      />
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="sm:max-w-[420px]">
          {editing && <LimitsForm mailbox={m} onDone={() => setEditing(false)} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function LimitsForm({ mailbox: m, onDone }: { mailbox: MailboxView; onDone: () => void }) {
  const [pending, exec] = useAction()
  const [v, setV] = useState({
    fromName: m.fromName,
    dailyLimit: m.dailyLimit,
    minGapMinutes: Math.round(m.minGapSeconds / 60),
    maxGapMinutes: Math.round(m.maxGapSeconds / 60),
  })
  const num = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setV((s) => ({ ...s, [k]: Number(e.target.value) || 0 }))
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        exec(
          () =>
            updateMailboxAction(m.id, {
              fromName: v.fromName,
              dailyLimit: v.dailyLimit,
              minGapSeconds: v.minGapMinutes * 60,
              maxGapSeconds: v.maxGapMinutes * 60,
            }),
          'Saved',
          (r) => r.ok && onDone(),
        )
      }}
    >
      <DialogHeader>
        <DialogTitle>Limits and gaps</DialogTitle>
        <DialogDescription>{m.email}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4">
        <Field id="l-from" label="Sender name">
          <Input
            id="l-from"
            value={v.fromName}
            onChange={(e) => setV((s) => ({ ...s, fromName: e.target.value }))}
          />
        </Field>
        <Field id="l-limit" label="Daily sending limit" hint={`Counted in ${m.timezone}`}>
          <Input
            id="l-limit"
            inputMode="numeric"
            value={v.dailyLimit}
            onChange={num('dailyLimit')}
            className="w-28"
          />
        </Field>
        <Field
          id="l-min"
          label="Wait between emails (minutes)"
          hint="A random gap in this range keeps sending human-paced"
        >
          <div className="flex items-center gap-2">
            <Input
              id="l-min"
              inputMode="numeric"
              aria-label="Minimum minutes"
              value={v.minGapMinutes}
              onChange={num('minGapMinutes')}
              className="w-20"
            />
            <span className="text-muted-foreground text-sm">to</span>
            <Input
              inputMode="numeric"
              aria-label="Maximum minutes"
              value={v.maxGapMinutes}
              onChange={num('maxGapMinutes')}
              className="w-20"
            />
          </div>
        </Field>
      </div>
      <DialogFooter>
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save'}
        </Button>
      </DialogFooter>
    </form>
  )
}
