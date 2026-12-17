'use client'

import { Ban, ListPlus, MoreHorizontal, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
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
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  addToListAction,
  createLeadAction,
  deleteLeadsAction,
  listLeadsAction,
  setLeadStatusAction,
  updateLeadAction,
} from '@/lib/server/actions'
import { cn } from '@/lib/utils'
import { ConfirmDialog } from './confirm-dialog'
import { EASE } from './motion'
import { useAction } from './use-action'

export type LeadRow = {
  id: string
  email: string
  firstName: string | null
  lastName: string | null
  company: string | null
  title: string | null
  website: string | null
  phone: string | null
  timezone: string | null
  status: 'active' | 'bounced' | 'unsubscribed' | 'do_not_contact'
  customFields: Record<string, string>
  createdAt: string
}

type ListOption = { id: string; name: string; size: number }

const STATUS_LABEL: Record<LeadRow['status'], string> = {
  active: 'Active',
  bounced: 'Bounced',
  unsubscribed: 'Unsubscribed',
  do_not_contact: 'Do not contact',
}

// ---------------------------------------------------------------------------------------------
// Filters (URL state, so the server renders the first page)

export function LeadFilters({ lists }: { lists: ListOption[] }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [pending, start] = useTransition()
  const [q, setQ] = useState(params.get('q') ?? '')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  function set(key: string, value: string | null) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    start(() => router.replace(`${pathname}?${next}`, { scroll: false }))
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-full sm:w-72">
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
        <Input
          aria-label="Search leads"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            clearTimeout(timer.current)
            const v = e.target.value
            timer.current = setTimeout(() => set('q', v.trim() || null), 250)
          }}
          placeholder="Search name, email or company"
          className="pl-8"
        />
        {pending && (
          <span className="bg-foreground/40 absolute top-1/2 right-2.5 size-1.5 -translate-y-1/2 animate-pulse rounded-full" />
        )}
      </div>
      <Select
        value={params.get('list') ?? 'all'}
        onValueChange={(v) => set('list', v === 'all' ? null : v)}
      >
        <SelectTrigger className="w-44" aria-label="List">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All leads</SelectItem>
          {lists.length > 0 && <SelectSeparator />}
          {lists.map((l) => (
            <SelectItem key={l.id} value={l.id}>
              {l.name} <span className="meta ml-1">{l.size}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={params.get('status') ?? 'any'}
        onValueChange={(v) => set('status', v === 'any' ? null : v)}
      >
        <SelectTrigger className="w-40" aria-label="Status">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="any">Any status</SelectItem>
          {Object.entries(STATUS_LABEL).map(([v, l]) => (
            <SelectItem key={v} value={v}>
              {l}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------
// Table

export function LeadsTable({
  initial,
  nextCursor: initialCursor,
  query,
  lists,
}: {
  initial: LeadRow[]
  nextCursor: string | null
  query: { search?: string; listId?: string; status?: LeadRow['status'] }
  lists: ListOption[]
}) {
  const [rows, setRows] = useState(initial)
  const [cursor, setCursor] = useState(initialCursor)
  const [loading, start] = useTransition()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editing, setEditing] = useState<LeadRow | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string[] | null>(null)
  const [pending, exec] = useAction()

  // A refresh after a mutation re-renders the server page with a new first page.
  const [prevInitial, setPrevInitial] = useState(initial)
  if (prevInitial !== initial) {
    setPrevInitial(initial)
    setRows(initial)
    setCursor(initialCursor)
  }

  function loadMore() {
    if (!cursor) return
    start(async () => {
      const res = await listLeadsAction({ ...query, cursor, limit: 50 })
      if (res.ok) {
        setRows((r) => [
          ...r,
          ...res.data.leads.map((l) => ({ ...l, createdAt: l.createdAt.toString() }) as LeadRow),
        ])
        setCursor(res.data.nextCursor)
      }
    })
  }

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id))
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  return (
    <div className="grid gap-3">
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="text-muted-foreground border-b text-left text-xs">
              <th className="w-10 py-2 pl-4 font-normal">
                <input
                  type="checkbox"
                  aria-label="Select all"
                  checked={allSelected}
                  onChange={() =>
                    setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))
                  }
                  className="accent-foreground size-3.5"
                />
              </th>
              <th className="py-2 pr-4 font-normal">Lead</th>
              <th className="py-2 pr-4 font-normal">Company</th>
              <th className="py-2 pr-4 font-normal">Title</th>
              <th className="py-2 pr-4 font-normal">Status</th>
              <th className="w-10 py-2 pr-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((l, i) => {
              const name = [l.firstName, l.lastName].filter(Boolean).join(' ')
              return (
                <motion.tr
                  key={l.id}
                  initial={i < 50 ? { opacity: 0 } : false}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.2, delay: Math.min(i, 20) * 0.012 }}
                  className={cn(
                    'group border-b transition-colors last:border-0',
                    selected.has(l.id) ? 'bg-accent/50' : 'hover:bg-accent/30',
                  )}
                >
                  <td className="py-2.5 pl-4">
                    <input
                      type="checkbox"
                      aria-label={`Select ${l.email}`}
                      checked={selected.has(l.id)}
                      onChange={() => toggle(l.id)}
                      className="accent-foreground size-3.5"
                    />
                  </td>
                  <td className="max-w-[280px] py-2.5 pr-4">
                    <button
                      type="button"
                      onClick={() => setEditing(l)}
                      className="grid min-w-0 text-left"
                    >
                      <span className="truncate font-medium">{name || l.email}</span>
                      {name && (
                        <span className="text-muted-foreground truncate text-xs">{l.email}</span>
                      )}
                    </button>
                  </td>
                  <td className="text-soft-foreground max-w-[200px] truncate py-2.5 pr-4">
                    {l.company ?? <span className="text-muted-foreground">·</span>}
                  </td>
                  <td className="text-soft-foreground max-w-[200px] truncate py-2.5 pr-4">
                    {l.title ?? <span className="text-muted-foreground">·</span>}
                  </td>
                  <td className="py-2.5 pr-4">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 text-[13px]',
                        l.status === 'active' ? 'text-soft-foreground' : 'text-muted-foreground',
                      )}
                    >
                      <span
                        className={cn(
                          'size-1.5 rounded-full',
                          l.status === 'active' && 'bg-success',
                          l.status === 'bounced' && 'bg-destructive',
                          l.status !== 'active' &&
                            l.status !== 'bounced' &&
                            'bg-muted-foreground/50',
                        )}
                      />
                      {STATUS_LABEL[l.status]}
                    </span>
                  </td>
                  <td className="py-2.5 pr-2">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Actions for ${l.email}`}
                          className="opacity-60 group-hover:opacity-100"
                        >
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem onSelect={() => setEditing(l)}>
                          <Pencil />
                          Edit
                        </DropdownMenuItem>
                        {(l.status === 'active' || l.status === 'do_not_contact') && (
                          <DropdownMenuItem
                            onSelect={() =>
                              exec(
                                () =>
                                  setLeadStatusAction(
                                    l.id,
                                    l.status === 'active' ? 'do_not_contact' : 'active',
                                  ),
                                l.status === 'active' ? 'Marked do not contact' : 'Marked active',
                              )
                            }
                          >
                            <Ban />
                            {l.status === 'active' ? 'Do not contact' : 'Allow contact'}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() => setConfirmDelete([l.id])}
                        >
                          <Trash2 />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </motion.tr>
              )
            })}
          </tbody>
        </table>
        {rows.length === 0 && (
          <p className="text-muted-foreground px-4 py-10 text-center text-sm">
            No leads match these filters
          </p>
        )}
      </div>

      {cursor && (
        <Button
          variant="ghost"
          className="justify-self-center"
          onClick={loadMore}
          disabled={loading}
        >
          {loading ? 'Loading…' : 'Load more'}
        </Button>
      )}

      <AnimatePresence>
        {selected.size > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.2, ease: EASE }}
            className="bg-popover shadow-float fixed bottom-6 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-xl border p-1.5 pl-3"
          >
            <span className="meta mr-2">{selected.size} selected</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" disabled={lists.length === 0}>
                  <ListPlus />
                  Add to list
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center" side="top" className="w-52">
                <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
                  Lists
                </DropdownMenuLabel>
                {lists.map((list) => (
                  <DropdownMenuItem
                    key={list.id}
                    onSelect={() =>
                      exec(
                        () => addToListAction(list.id, [...selected]),
                        `Added to ${list.name}`,
                        (r) => r.ok && setSelected(new Set()),
                      )
                    }
                  >
                    {list.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={() => setConfirmDelete([...selected])}
            >
              <Trash2 />
              Delete
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Clear selection"
              onClick={() => setSelected(new Set())}
            >
              <X />
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        open={!!confirmDelete}
        onOpenChange={(o) => !o && setConfirmDelete(null)}
        title={
          confirmDelete?.length === 1
            ? 'Delete this lead?'
            : `Delete ${confirmDelete?.length} leads?`
        }
        description="They are removed from every list and campaign. Their sent history stays in reports. To stop emailing someone but keep the record, mark them do not contact instead."
        confirmLabel="Delete"
        pending={pending}
        onConfirm={() =>
          exec(
            () => deleteLeadsAction(confirmDelete ?? []),
            confirmDelete?.length === 1 ? 'Lead deleted' : 'Leads deleted',
            () => {
              setConfirmDelete(null)
              setSelected(new Set())
            },
          )
        }
      />
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[520px]">
          {editing && <LeadForm lead={editing} onDone={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------
// Add and edit

const FORM_FIELDS = [
  ['firstName', 'First name'],
  ['lastName', 'Last name'],
  ['company', 'Company'],
  ['title', 'Job title'],
  ['website', 'Website'],
  ['phone', 'Phone'],
] as const

export function AddLead({ lists }: { lists: ListOption[] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Plus />
        Add lead
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[520px]">
          {open && <LeadForm lists={lists} onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

function LeadForm({
  lead,
  lists,
  onDone,
}: {
  lead?: LeadRow
  lists?: ListOption[]
  onDone: () => void
}) {
  const [pending, exec] = useAction()
  const [values, setValues] = useState<Record<string, string>>({
    email: lead?.email ?? '',
    ...Object.fromEntries(FORM_FIELDS.map(([k]) => [k, lead?.[k] ?? ''])),
  })
  const [custom, setCustom] = useState<[string, string][]>(Object.entries(lead?.customFields ?? {}))
  const [listId, setListId] = useState('none')

  function submit() {
    const customFields = Object.fromEntries(custom.filter(([k]) => k.trim()))
    const input = { ...values, email: values.email ?? '', customFields }
    exec(
      () =>
        lead
          ? updateLeadAction(lead.id, input)
          : createLeadAction(input, listId === 'none' ? undefined : listId),
      lead ? 'Lead saved' : 'Lead added',
      (r) => r.ok && onDone(),
    )
  }

  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <DialogHeader>
        <DialogTitle>{lead ? 'Edit lead' : 'Add a lead'}</DialogTitle>
        <DialogDescription>
          {lead
            ? `Added ${new Date(lead.createdAt).toLocaleDateString()}`
            : 'One person you want to email'}
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="lead-email" className="text-[13px]">
            Email
          </Label>
          <Input
            id="lead-email"
            type="email"
            required
            value={values.email}
            onChange={(e) => setValues((v) => ({ ...v, email: e.target.value }))}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          {FORM_FIELDS.map(([k, label]) => (
            <div key={k} className="grid gap-1.5">
              <Label htmlFor={`lead-${k}`} className="text-[13px]">
                {label}
              </Label>
              <Input
                id={`lead-${k}`}
                value={values[k]}
                onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))}
              />
            </div>
          ))}
        </div>
        <div className="grid gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium">Custom fields</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setCustom((c) => [...c, ['', '']])}
            >
              <Plus />
              Add field
            </Button>
          </div>
          {custom.length === 0 && (
            <p className="text-muted-foreground text-xs">
              Anything you want to use in emails, like a recent funding round
            </p>
          )}
          {custom.map(([k, v], i) => (
            <div key={i} className="grid grid-cols-[140px_minmax(0,1fr)_32px] gap-2">
              <Input
                aria-label="Field name"
                placeholder="fieldName"
                className="font-mono text-xs"
                value={k}
                onChange={(e) =>
                  setCustom((c) => c.map((p, j) => (j === i ? [e.target.value, p[1]] : p)))
                }
              />
              <Input
                aria-label="Value"
                value={v}
                onChange={(e) =>
                  setCustom((c) => c.map((p, j) => (j === i ? [p[0], e.target.value] : p)))
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Remove field"
                onClick={() => setCustom((c) => c.filter((_, j) => j !== i))}
              >
                <X />
              </Button>
            </div>
          ))}
        </div>
        {!lead && lists && lists.length > 0 && (
          <div className="grid gap-1.5">
            <Label htmlFor="lead-list" className="text-[13px]">
              Add to list
            </Label>
            <Select value={listId} onValueChange={setListId}>
              <SelectTrigger id="lead-list" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No list</SelectItem>
                {lists.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
      <DialogFooter>
        <Button type="submit" disabled={pending || !values.email}>
          {pending ? 'Saving…' : lead ? 'Save' : 'Add lead'}
        </Button>
      </DialogFooter>
    </form>
  )
}
