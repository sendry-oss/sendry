'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Search } from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from '@/components/ui/sidebar'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { MAIN_NAV, ROADMAP_NAV, SETTINGS_NAV, type NavItem } from './nav'
import { UserMenu, type SidebarUser } from './user-menu'
import { WorkspaceSwitcher, type SidebarWorkspace } from './workspace-switcher'
import { openCommandMenu } from './command-menu'
import { ActiveIndicator } from './motion'

function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname()
  return (
    <SidebarMenu className="gap-0.5">
      {items.map((item) => {
        const active =
          pathname === item.href ||
          pathname.startsWith(`${item.href}/`) ||
          (item.href.startsWith('/settings') && pathname.startsWith('/settings'))
        return (
          <SidebarMenuItem key={item.href}>
            <SidebarMenuButton
              asChild
              isActive={active}
              tooltip={item.title}
              className="relative data-active:bg-transparent"
            >
              <Link href={item.href}>
                {active && <ActiveIndicator id="sidebar-active" />}
                <item.icon strokeWidth={1.75} className="relative" />
                <span className="relative">{item.title}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        )
      })}
    </SidebarMenu>
  )
}

function RoadmapLinks({ items }: { items: NavItem[] }) {
  return (
    <SidebarMenu className="gap-0.5">
      {items.map((item) => (
        <SidebarMenuItem key={item.href}>
          <SidebarMenuButton
            asChild
            tooltip={`${item.title} arrives in phase ${item.phase}`}
            className="text-muted-foreground hover:text-muted-foreground cursor-default hover:bg-transparent active:bg-transparent"
          >
            <div title={`Arrives in phase ${item.phase} of the roadmap`}>
              <item.icon strokeWidth={1.75} className="opacity-70" />
              <span className="flex-1">{item.title}</span>
              <span className="meta text-[11px] group-data-[collapsible=icon]:hidden">
                P{item.phase}
              </span>
            </div>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  )
}

export function AppSidebar({
  user,
  workspaces,
  activeWorkspaceId,
}: {
  user: SidebarUser
  workspaces: SidebarWorkspace[]
  activeWorkspaceId: string
}) {
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="gap-1 p-2 pb-0">
        <WorkspaceSwitcher workspaces={workspaces} activeId={activeWorkspaceId} />
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={openCommandMenu}
              tooltip="Search"
              className="text-muted-foreground"
            >
              <Search strokeWidth={1.75} />
              <span>Search</span>
              <KbdGroup className="ml-auto group-data-[collapsible=icon]:hidden">
                <Kbd>⌘</Kbd>
                <Kbd>K</Kbd>
              </KbdGroup>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent className="gap-0">
        <SidebarGroup className="pt-3">
          <SidebarGroupContent>
            <NavLinks items={MAIN_NAV} />
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup className="pt-4">
          <SidebarGroupLabel className="text-muted-foreground h-6 text-xs font-normal">
            On the roadmap
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <RoadmapLinks items={ROADMAP_NAV} />
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup className="mt-auto">
          <SidebarGroupContent>
            <NavLinks items={SETTINGS_NAV} />
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="border-sidebar-border border-t p-2">
        <UserMenu user={user} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
