'use client'

import { Copy, MoreHorizontal } from 'lucide-react'
import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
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

export function WorkspaceNameForm({ name, canEdit }: { name: string; canEdit: boolean }) {
  const [pending, exec] = useAction()
  return (
    <Card>
      <form
        action={(f) =>
          exec(() => renameWorkspaceAction(String(f.get('name'))), 'Workspace renamed')
        }
      >
        <CardHeader>
          <CardTitle>Workspace name</CardTitle>
          <CardDescription>Shown to teammates and in the workspace switcher.</CardDescription>
        </CardHeader>
        <CardContent>
          <Input
            name="name"
            defaultValue={name}
            maxLength={80}
            required
            disabled={!canEdit}
            aria-label="Workspace name"
            className="max-w-sm"
          />
        </CardContent>
        <CardFooter className="justify-between border-t">
          <p className="text-muted-foreground text-xs">
            {canEdit ? 'Admins and owners can rename.' : 'Only admins can rename the workspace.'}
          </p>
          <Button type="submit" size="sm" disabled={!canEdit || pending}>
            Save
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}

export function LeaveWorkspaceCard({ disabledReason }: { disabledReason?: string }) {
  const [pending, exec] = useAction()
  return (
    <Card className="border-destructive/30">
      <CardHeader>
        <CardTitle>Leave workspace</CardTitle>
        <CardDescription>
          {disabledReason ?? 'You will lose access to everything in this workspace.'}
        </CardDescription>
      </CardHeader>
      <CardFooter className="justify-end border-t">
        <Button
          variant="destructive"
          size="sm"
          disabled={!!disabledReason || pending}
          onClick={() => {
            if (confirm('Leave this workspace?')) exec(() => leaveWorkspaceAction())
          }}
        >
          Leave workspace
        </Button>
      </CardFooter>
    </Card>
  )
}

const ROLE_LABEL: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' }

export function InviteForm({ canInviteOwner }: { canInviteOwner: boolean }) {
  const [pending, exec] = useAction()
  const [role, setRole] = useState('member')
  const [email, setEmail] = useState('')
  return (
    <Card>
      <form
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
        <CardHeader>
          <CardTitle>Invite a teammate</CardTitle>
          <CardDescription>
            They get an email with a link to join. You can also copy the link below.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="grid flex-1 gap-2">
            <Label htmlFor="invite-email">Email</Label>
            <Input
              id="invite-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="teammate@company.com"
              required
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="invite-role">Role</Label>
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger id="invite-role" className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="member">Member</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
                {canInviteOwner && <SelectItem value="owner">Owner</SelectItem>}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? 'Sending…' : 'Send invite'}
          </Button>
        </CardContent>
      </form>
    </Card>
  )
}

type Member = { id: string; userId: string; name: string; email: string; role: string }
type Invite = { id: string; email: string; role: string | null; expiresAt: Date }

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
  return (
    <Card>
      <CardHeader>
        <CardTitle>Members</CardTitle>
        <CardDescription>
          {members.length} {members.length === 1 ? 'person has' : 'people have'} access.
        </CardDescription>
      </CardHeader>
      <CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Name</TableHead>
              <TableHead>Role</TableHead>
              <TableHead className="w-12 pr-6" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((m) => {
              // Admins manage members and admins; only owners touch owners.
              const editable =
                canManage && m.userId !== currentUserId && (isOwner || m.role !== 'owner')
              return (
                <TableRow key={m.id}>
                  <TableCell className="pl-6">
                    <div className="font-medium">
                      {m.name}{' '}
                      {m.userId === currentUserId && (
                        <span className="text-muted-foreground font-normal">(you)</span>
                      )}
                    </div>
                    <div className="text-muted-foreground text-xs">{m.email}</div>
                  </TableCell>
                  <TableCell>
                    {editable ? (
                      <Select
                        value={m.role}
                        disabled={pending}
                        onValueChange={(role) =>
                          exec(() => updateMemberRoleAction(m.id, role), 'Role updated')
                        }
                      >
                        <SelectTrigger size="sm" className="w-28" aria-label={`Role for ${m.name}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="member">Member</SelectItem>
                          <SelectItem value="admin">Admin</SelectItem>
                          {isOwner && <SelectItem value="owner">Owner</SelectItem>}
                        </SelectContent>
                      </Select>
                    ) : (
                      <Badge variant="secondary" className="font-normal">
                        {ROLE_LABEL[m.role] ?? m.role}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="pr-6 text-right">
                    {editable && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-7"
                            aria-label={`Actions for ${m.name}`}
                          >
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => {
                              if (confirm(`Remove ${m.name} from this workspace?`))
                                exec(() => removeMemberAction(m.id), 'Member removed')
                            }}
                          >
                            Remove from workspace
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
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
  if (invites.length === 0) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pending invitations</CardTitle>
      </CardHeader>
      <CardContent className="px-0">
        <Table>
          <TableBody>
            {invites.map((inv) => (
              <TableRow key={inv.id}>
                <TableCell className="pl-6">
                  <div className="font-medium">{inv.email}</div>
                  <div className="text-muted-foreground text-xs">
                    {ROLE_LABEL[inv.role ?? 'member']} · expires{' '}
                    {new Date(inv.expiresAt).toLocaleDateString()}
                  </div>
                </TableCell>
                <TableCell className="pr-6 text-right">
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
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
                            className="size-8"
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
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

export function ProfileForm({ name, email }: { name: string; email: string }) {
  const [pending, exec] = useAction()
  return (
    <Card>
      <form
        action={(f) => exec(() => updateProfileAction(String(f.get('name'))), 'Profile updated')}
      >
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>Signed in as {email}.</CardDescription>
        </CardHeader>
        <CardContent className="grid max-w-sm gap-2">
          <Label htmlFor="profile-name">Name</Label>
          <Input id="profile-name" name="name" defaultValue={name} maxLength={80} required />
        </CardContent>
        <CardFooter className="justify-end border-t">
          <Button type="submit" size="sm" disabled={pending}>
            Save
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}

export function PasswordForm() {
  const [pending, exec] = useAction()
  const [key, setKey] = useState(0)
  return (
    <Card>
      <form
        key={key}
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
        <CardHeader>
          <CardTitle>Password</CardTitle>
          <CardDescription>Changing it signs you out everywhere else.</CardDescription>
        </CardHeader>
        <CardContent className="grid max-w-sm gap-4">
          <div className="grid gap-2">
            <Label htmlFor="current">Current password</Label>
            <Input
              id="current"
              name="current"
              type="password"
              autoComplete="current-password"
              required
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="next">New password</Label>
            <Input
              id="next"
              name="next"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </div>
        </CardContent>
        <CardFooter className="justify-end border-t">
          <Button type="submit" size="sm" disabled={pending}>
            Change password
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}
