'use client'

import { Copy, Monitor, Moon, MoreHorizontal, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'
import { useEffect, useState, useSyncExternalStore, useTransition } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  cancelInvitationAction,
  changePasswordAction,
  inviteMemberAction,
  leaveWorkspaceAction,
  removeMemberAction,
  renameWorkspaceAction,
  updateMemberRoleAction,
  updateProfileAction,
  type ActionResult,
} from '@/lib/server/actions'
import { cn } from '@/lib/utils'
import { ConfirmDialog } from './confirm-dialog'
import { initials } from './initials'
import { SettingsRow, SettingsSection } from './settings-layout'

function useAction() {
  const [pending, start] = useTransition()
  const exec = <T,>(
    fn: () => Promise<ActionResult<T>>,
    success?: string,
    after?: (r: ActionResult<T>) => void,
  ) =>
    start(async () => {
      const res = await fn()
      if (!res.ok) toast.error(res.error)
      else if (success) toast.success(success)
      after?.(res)
    })
  return [pending, exec] as const
}

const ROLE_LABEL: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' }
const ROLE_HELP: Record<string, string> = {
  owner: 'Everything, including billing and deleting the workspace',
  admin: 'Manage members, mailboxes and settings',
  member: 'Run campaigns and work the inbox',
}

// ---------------------------------------------------------------------------------------------
// Workspace

export function WorkspaceGeneral({ name, canEdit }: { name: string; canEdit: boolean }) {
  const [pending, exec] = useAction()
  const [value, setValue] = useState(name)
  const dirty = value.trim() !== name && value.trim().length > 0
  return (
    <SettingsSection title="General">
      <form action={() => exec(() => renameWorkspaceAction(value.trim()), 'Workspace renamed')}>
        <SettingsRow
          label="Workspace name"
          htmlFor="workspace-name"
          description={
            canEdit ? 'Shown to teammates and in the switcher' : 'Only admins can rename it'
          }
        >
          <Input
            id="workspace-name"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            maxLength={80}
            required
            disabled={!canEdit}
            className="w-full sm:w-56"
          />
          {canEdit && (
            <Button type="submit" variant="outline" disabled={!dirty || pending}>
              Save
            </Button>
          )}
        </SettingsRow>
      </form>
    </SettingsSection>
  )
}

export function LeaveWorkspace({
  workspaceName,
  disabledReason,
}: {
  workspaceName: string
  disabledReason?: string
}) {
  const [pending, exec] = useAction()
  const [open, setOpen] = useState(false)
  return (
    <SettingsSection title="Danger zone" tone="danger">
      <SettingsRow
        label="Leave workspace"
        description={disabledReason ?? 'You lose access to its campaigns, leads and inbox'}
      >
        <Button
          variant="destructive"
          disabled={!!disabledReason || pending}
          onClick={() => setOpen(true)}
        >
          Leave
        </Button>
      </SettingsRow>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Leave ${workspaceName}?`}
        description="You will need a new invitation to get back in."
        confirmLabel="Leave workspace"
        pending={pending}
        onConfirm={() => exec(() => leaveWorkspaceAction())}
      />
    </SettingsSection>
  )
}

// ---------------------------------------------------------------------------------------------
// Members

function RoleSelect({
  id,
  value,
  onChange,
  canGrantOwner,
  disabled,
  label,
}: {
  id?: string
  value: string
  onChange: (role: string) => void
  canGrantOwner: boolean
  disabled?: boolean
  label: string
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id} className="w-28" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {(['member', 'admin', ...(canGrantOwner ? ['owner'] : [])] as const).map((r) => (
          <SelectItem key={r} value={r}>
            <span className="grid gap-0.5">
              <span>{ROLE_LABEL[r]}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function InviteForm({ canInviteOwner }: { canInviteOwner: boolean }) {
  const [pending, exec] = useAction()
  const [role, setRole] = useState('member')
  const [email, setEmail] = useState('')
  return (
    <SettingsSection
      title="Invite a teammate"
      description="They get an email with a link to join. You can also copy the link below."
    >
      <form
        className="grid gap-3 p-4"
        action={() =>
          exec(
            () => inviteMemberAction({ email, role }),
            'Invitation sent',
            (r) => {
              if (r.ok) setEmail('')
            },
          )
        }
      >
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="invite-email"
            type="email"
            aria-label="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@company.com"
            required
            className="flex-1"
          />
          <RoleSelect
            id="invite-role"
            value={role}
            onChange={setRole}
            canGrantOwner={canInviteOwner}
            label="Role"
          />
          <Button type="submit" disabled={pending || !email}>
            {pending ? 'Sending…' : 'Send invite'}
          </Button>
        </div>
        <p className="text-muted-foreground text-[13px]">
          {ROLE_LABEL[role]}s can {ROLE_HELP[role]?.charAt(0).toLowerCase()}
          {ROLE_HELP[role]?.slice(1)}
        </p>
      </form>
    </SettingsSection>
  )
}

type Member = { id: string; userId: string; name: string; email: string; role: string }
type Invite = { id: string; email: string; role: string | null; expiresAt: Date }

function PersonCell({ name, email, you }: { name: string; email: string; you?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="bg-secondary flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-medium">
        {initials(name)}
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">
          {name}
          {you && <span className="text-muted-foreground font-normal"> · you</span>}
        </p>
        <p className="text-muted-foreground truncate text-[13px]">{email}</p>
      </div>
    </div>
  )
}

export function MembersTable({
  members,
  currentUserId,
  canManage,
  isOwner,
}: {
  members: Member[]
  currentUserId: string
  canManage: boolean
  isOwner: boolean
}) {
  const [pending, exec] = useAction()
  const [removing, setRemoving] = useState<Member | null>(null)
  return (
    <SettingsSection
      title="Members"
      description={`${members.length} ${members.length === 1 ? 'person has' : 'people have'} access`}
    >
      <ul className="divide-y">
        {members.map((m) => {
          // Admins manage members and admins; only owners touch owners.
          const editable =
            canManage && m.userId !== currentUserId && (isOwner || m.role !== 'owner')
          return (
            <li key={m.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <PersonCell name={m.name} email={m.email} you={m.userId === currentUserId} />
              </div>
              {editable ? (
                <RoleSelect
                  value={m.role}
                  disabled={pending}
                  onChange={(role) =>
                    exec(() => updateMemberRoleAction(m.id, role), 'Role updated')
                  }
                  canGrantOwner={isOwner}
                  label={`Role for ${m.name}`}
                />
              ) : (
                <span className="text-soft-foreground w-28 px-2.5 text-sm">
                  {ROLE_LABEL[m.role] ?? m.role}
                </span>
              )}
              <div className="w-8">
                {editable && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground"
                        aria-label={`Actions for ${m.name}`}
                      >
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(m)}>
                        Remove from workspace
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.name}?`}
        description="They lose access right away. You can invite them again later."
        confirmLabel="Remove"
        pending={pending}
        onConfirm={() => {
          const m = removing
          if (!m) return
          exec(
            () => removeMemberAction(m.id),
            'Member removed',
            () => setRemoving(null),
          )
        }}
      />
    </SettingsSection>
  )
}

function useNow() {
  // Stable on the server, live on the client: avoids hydration mismatches on relative dates.
  return useSyncExternalStore(
    () => () => {},
    () => Date.now(),
    () => 0,
  )
}

function expiresIn(date: Date, now: number) {
  if (!now) return ''
  const days = Math.round((new Date(date).getTime() - now) / 86_400_000)
  return days <= 0 ? 'expires today' : `expires in ${days}d`
}

export function PendingInvitations({
  invites,
  appUrl,
  canManage,
}: {
  invites: Invite[]
  appUrl: string
  canManage: boolean
}) {
  const [pending, exec] = useAction()
  const now = useNow()
  if (invites.length === 0) return null
  return (
    <SettingsSection title="Pending invitations">
      <ul className="divide-y">
        {invites.map((inv) => (
          <li key={inv.id} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm">{inv.email}</p>
              <p className="meta mt-0.5">
                {ROLE_LABEL[inv.role ?? 'member']?.toLowerCase()} · {expiresIn(inv.expiresAt, now)}
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="text-soft-foreground"
              onClick={async () => {
                await navigator.clipboard.writeText(`${appUrl}/invite/${inv.id}`)
                toast.success('Invite link copied')
              }}
            >
              <Copy /> Copy link
            </Button>
            {canManage && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground"
                    aria-label={`Actions for ${inv.email}`}
                  >
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={pending}
                    onSelect={() =>
                      exec(() => cancelInvitationAction(inv.id), 'Invitation revoked')
                    }
                  >
                    Revoke invitation
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </li>
        ))}
      </ul>
    </SettingsSection>
  )
}

// ---------------------------------------------------------------------------------------------
// Account

export function ProfileForm({ name, email }: { name: string; email: string }) {
  const [pending, exec] = useAction()
  const [value, setValue] = useState(name)
  const dirty = value.trim() !== name && value.trim().length > 0
  return (
    <SettingsSection title="Profile">
      <form action={() => exec(() => updateProfileAction(value.trim()), 'Profile updated')}>
        <SettingsRow label="Name" htmlFor="profile-name" description="Shown to your teammates">
          <Input
            id="profile-name"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            maxLength={80}
            required
            className="w-full sm:w-56"
          />
          <Button type="submit" variant="outline" disabled={!dirty || pending}>
            Save
          </Button>
        </SettingsRow>
      </form>
      <SettingsRow label="Email" description="Used to sign in">
        <span className="text-soft-foreground truncate text-sm">{email}</span>
      </SettingsRow>
    </SettingsSection>
  )
}

export function PasswordForm() {
  const [pending, exec] = useAction()
  const [key, setKey] = useState(0)
  return (
    <SettingsSection title="Password" description="Changing it signs you out on other devices">
      <form
        key={key}
        className="grid gap-4 p-4"
        action={(f) =>
          exec(
            () =>
              changePasswordAction({
                currentPassword: String(f.get('current')),
                newPassword: String(f.get('next')),
              }),
            'Password changed. Other devices were signed out.',
            (r) => r.ok && setKey((k) => k + 1),
          )
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <label htmlFor="current" className="text-[13px] font-medium">
              Current password
            </label>
            <Input
              id="current"
              name="current"
              type="password"
              autoComplete="current-password"
              required
            />
          </div>
          <div className="grid gap-2">
            <label htmlFor="next" className="text-[13px] font-medium">
              New password
            </label>
            <Input
              id="next"
              name="next"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-4">
          <p className="text-muted-foreground text-[13px]">At least 8 characters</p>
          <Button type="submit" variant="outline" disabled={pending}>
            Change password
          </Button>
        </div>
      </form>
    </SettingsSection>
  )
}

const THEMES = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
]

export function AppearanceForm() {
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  // eslint-disable-next-line react-hooks/set-state-in-effect -- theme is only known on the client
  useEffect(() => setMounted(true), [])
  return (
    <SettingsSection title="Appearance">
      <SettingsRow label="Theme" description="System follows your device setting">
        <div
          role="radiogroup"
          aria-label="Theme"
          className="bg-muted inline-flex rounded-lg border p-0.5"
        >
          {THEMES.map((t) => {
            const active = mounted && theme === t.value
            return (
              <button
                key={t.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setTheme(t.value)}
                className={cn(
                  'flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px] transition-colors',
                  active
                    ? 'bg-background text-foreground ring-border shadow-[0_1px_2px_rgb(0_0_0/0.08)] ring-1'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <t.icon className="size-3.5" />
                {t.label}
              </button>
            )
          })}
        </div>
      </SettingsRow>
    </SettingsSection>
  )
}
