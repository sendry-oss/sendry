'use client'

import { Check, ChevronsUpDown, Plus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { toast } from 'sonner'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { switchWorkspaceAction } from '@/lib/server/actions'
import { initials } from './initials'

export type SidebarWorkspace = { id: string; name: string; role: string }

function WorkspaceAvatar({ name }: { name: string }) {
  return (
    <div className="bg-foreground text-background flex aspect-square size-5 shrink-0 items-center justify-center rounded-[5px] text-[10px] font-medium">
      {initials(name)}
    </div>
  )
}

export function WorkspaceSwitcher({
  workspaces,
  activeId,
}: {
  workspaces: SidebarWorkspace[]
  activeId: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const active = workspaces.find((w) => w.id === activeId) ?? workspaces[0]

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              className="data-[state=open]:bg-sidebar-accent h-10 group-data-[collapsible=icon]:p-1.5!"
              disabled={pending}
              data-testid="workspace-switcher"
            >
              <WorkspaceAvatar name={active?.name ?? ''} />
              <span className="text-foreground flex-1 truncate font-medium">{active?.name}</span>
              <ChevronsUpDown className="text-muted-foreground ml-auto size-3.5!" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-(--radix-dropdown-menu-trigger-width) min-w-60"
          >
            <DropdownMenuLabel className="text-muted-foreground text-xs">
              Workspaces
            </DropdownMenuLabel>
            {workspaces.map((ws) => (
              <DropdownMenuItem
                key={ws.id}
                onSelect={() => {
                  if (ws.id === activeId) return
                  start(async () => {
                    const res = await switchWorkspaceAction(ws.id)
                    if (res && !res.ok) toast.error(res.error)
                  })
                }}
              >
                <WorkspaceAvatar name={ws.name} />
                <span className="flex-1 truncate">{ws.name}</span>
                <span className="meta capitalize">{ws.role}</span>
                {ws.id === activeId && <Check className="size-4" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => router.push('/onboarding?new=1')}>
              <Plus className="size-4" />
              New workspace
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
