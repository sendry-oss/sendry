'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from '@/components/ui/sidebar'
import { Kbd } from '@/components/ui/kbd'
import { Search } from 'lucide-react'
import { MAIN_NAV, SETTINGS_NAV, type NavItem } from './nav'
import { UserMenu, type SidebarUser } from './user-menu'
import { WorkspaceSwitcher, type SidebarWorkspace } from './workspace-switcher'
import { openCommandMenu } from './command-menu'

function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname()
  return (
    <SidebarMenu>
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`)
        if (item.phase) {
          return (
            <SidebarMenuItem key={item.href}>
              <SidebarMenuButton
                disabled
                tooltip={`${item.title} (coming soon)`}
                className="opacity-60"
              >
                <item.icon />
                <span>{item.title}</span>
                <Badge variant="outline" className="ml-auto h-4 px-1.5 text-[10px] font-normal">
                  Soon
                </Badge>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )
        }
        return (
          <SidebarMenuItem key={item.href}>
            <SidebarMenuButton asChild isActive={active} tooltip={item.title}>
              <Link href={item.href}>
                <item.icon />
                <span>{item.title}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        )
      })}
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
    <Sidebar collapsible="icon" variant="inset">
      <SidebarHeader>
        <WorkspaceSwitcher workspaces={workspaces} activeId={activeWorkspaceId} />
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={openCommandMenu}
              tooltip="Search"
              className="text-muted-foreground"
            >
              <Search />
              <span>Search</span>
              <Kbd className="ml-auto">⌘K</Kbd>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <NavLinks items={MAIN_NAV} />
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup className="mt-auto">
          <SidebarGroupContent>
            <NavLinks items={SETTINGS_NAV} />
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <UserMenu user={user} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
