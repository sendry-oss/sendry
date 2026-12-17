import {
  BarChart3,
  Flame,
  House,
  Inbox,
  Mail,
  Megaphone,
  Settings,
  Users,
  type LucideIcon,
} from 'lucide-react'

export type NavItem = {
  title: string
  href: string
  icon: LucideIcon
  /** Roadmap phase that ships the page; items with a phase render as "soon". */
  phase?: number
  shortcut?: string
}

export const MAIN_NAV: NavItem[] = [
  { title: 'Home', href: '/home', icon: House, shortcut: 'G H' },
  { title: 'Inbox', href: '/inbox', icon: Inbox, phase: 2 },
  { title: 'Campaigns', href: '/campaigns', icon: Megaphone, phase: 1 },
  { title: 'Leads', href: '/leads', icon: Users, phase: 1 },
  { title: 'Mailboxes', href: '/mailboxes', icon: Mail, phase: 1 },
  { title: 'Warmup', href: '/warmup', icon: Flame, phase: 3 },
  { title: 'Analytics', href: '/analytics', icon: BarChart3, phase: 2 },
]

export const SETTINGS_NAV: NavItem[] = [
  { title: 'Settings', href: '/settings/workspace', icon: Settings, shortcut: 'G S' },
]
