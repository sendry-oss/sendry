'use client'

import { LogOut, Monitor, Moon, Plus, Sun, UserRound, Users } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import { useEffect, useRef, useState } from 'react'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command'
import { switchWorkspaceAction } from '@/lib/server/actions'
import { MAIN_NAV, SETTINGS_NAV } from './nav'
import { useSignOut } from './user-menu'
import type { SidebarWorkspace } from './workspace-switcher'

const GO_TO = [
  ...[...MAIN_NAV, ...SETTINGS_NAV].filter((i) => !i.phase),
  { title: 'Members', href: '/settings/members', icon: Users, shortcut: undefined },
  { title: 'Account', href: '/settings/account', icon: UserRound, shortcut: undefined },
]

const OPEN_EVENT = 'sendry:open-command-menu'

export function openCommandMenu() {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

/** Cmd/Ctrl+K palette plus Linear-style "G then X" navigation shortcuts. */
export function CommandMenu({
  workspaces,
  activeWorkspaceId,
}: {
  workspaces: SidebarWorkspace[]
  activeWorkspaceId: string
}) {
  const [open, setOpen] = useState(false)
  const router = useRouter()
  const { setTheme } = useTheme()
  const signOut = useSignOut()
  const lastG = useRef(0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o)
        return
      }
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      const key = e.key.toLowerCase()
      if (key === 'g') {
        lastG.current = Date.now()
        return
      }
      if (Date.now() - lastG.current < 1000) {
        const item = [...MAIN_NAV, ...SETTINGS_NAV].find(
          (i) => !i.phase && i.shortcut?.toLowerCase() === `g ${key}`,
        )
        if (item) {
          e.preventDefault()
          router.push(item.href)
        }
        lastG.current = 0
      }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener(OPEN_EVENT, onOpen)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(OPEN_EVENT, onOpen)
    }
  }, [router])

  const run = (fn: () => void) => {
    setOpen(false)
    fn()
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Command menu"
      description="Search for a page or action"
    >
      <Command>
        <CommandInput placeholder="Type a command or search…" />
        <CommandList>
          <CommandEmpty>No results.</CommandEmpty>
          <CommandGroup heading="Go to">
            {GO_TO.map((item) => (
              <CommandItem key={item.href} onSelect={() => run(() => router.push(item.href))}>
                <item.icon />
                {item.title}
                {item.shortcut && <CommandShortcut>{item.shortcut}</CommandShortcut>}
              </CommandItem>
            ))}
          </CommandGroup>
          {workspaces.length > 1 && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Switch workspace">
                {workspaces
                  .filter((w) => w.id !== activeWorkspaceId)
                  .map((w) => (
                    <CommandItem
                      key={w.id}
                      onSelect={() => run(() => void switchWorkspaceAction(w.id))}
                    >
                      {w.name}
                    </CommandItem>
                  ))}
              </CommandGroup>
            </>
          )}
          <CommandSeparator />
          <CommandGroup heading="Actions">
            <CommandItem onSelect={() => run(() => router.push('/onboarding?new=1'))}>
              <Plus /> New workspace
            </CommandItem>
            <CommandItem onSelect={() => run(() => router.push('/settings/members'))}>
              <Plus /> Invite teammate
            </CommandItem>
            <CommandItem onSelect={() => run(() => setTheme('light'))}>
              <Sun /> Light theme
            </CommandItem>
            <CommandItem onSelect={() => run(() => setTheme('dark'))}>
              <Moon /> Dark theme
            </CommandItem>
            <CommandItem onSelect={() => run(() => setTheme('system'))}>
              <Monitor /> System theme
            </CommandItem>
            <CommandItem onSelect={() => run(signOut)}>
              <LogOut /> Sign out
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
