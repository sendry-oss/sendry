'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { acceptInvitationAction, createWorkspaceAction } from '@/lib/server/actions'

export function CreateWorkspaceForm() {
  const [pending, start] = useTransition()
  const [name, setName] = useState('')
  return (
    <form
      className="grid gap-3"
      action={() =>
        start(async () => {
          const res = await createWorkspaceAction(name)
          if (res && !res.ok) toast.error(res.error)
        })
      }
    >
      <div className="grid gap-2">
        <Label htmlFor="workspace-name" className="text-[13px]">
          Workspace name
        </Label>
        <Input
          id="workspace-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Acme outbound"
          className="h-9"
          maxLength={80}
          required
          autoFocus
        />
      </div>
      <Button type="submit" className="h-9" disabled={pending || !name.trim()}>
        {pending ? 'Creating…' : 'Create workspace'}
      </Button>
    </form>
  )
}

export function AcceptInvitationButton({
  invitationId,
  label = 'Accept invitation',
}: {
  invitationId: string
  label?: string
}) {
  const [pending, start] = useTransition()
  return (
    <Button
      className="h-9"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await acceptInvitationAction(invitationId)
          if (res && !res.ok) toast.error(res.error)
        })
      }
    >
      {pending ? 'Joining…' : label}
    </Button>
  )
}
