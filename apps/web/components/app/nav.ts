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
  /** Roadmap phase that ships the page. Items with a phase are listed but not linked yet. */
  phase?: number
  shortcut?: string
}

export const MAIN_NAV: NavItem[] = [
  { title: 'Home', href: '/home', icon: House, shortcut: 'G H' },
  { title: 'Campaigns', href: '/campaigns', icon: Megaphone, shortcut: 'G C' },
  { title: 'Leads', href: '/leads', icon: Users, shortcut: 'G L' },
  { title: 'Mailboxes', href: '/mailboxes', icon: Mail, shortcut: 'G M' },
]

/** Planned pages, shown in their own quiet group so the sidebar previews the product honestly. */
export const ROADMAP_NAV: NavItem[] = [
  { title: 'Inbox', href: '/inbox', icon: Inbox, phase: 2 },
  { title: 'Analytics', href: '/analytics', icon: BarChart3, phase: 2 },
  { title: 'Warmup', href: '/warmup', icon: Flame, phase: 3 },
]

export const SETTINGS_NAV: NavItem[] = [
  { title: 'Settings', href: '/settings/workspace', icon: Settings, shortcut: 'G S' },
]

/** Page titles for the header breadcrumb. */
export const PAGE_TITLES: Record<string, string> = {
  '/home': 'Home',
  '/mailboxes': 'Mailboxes',
  '/leads': 'Leads',
  '/campaigns': 'Campaigns',
  '/settings/workspace': 'Settings',
  '/settings/members': 'Settings',
  '/settings/account': 'Settings',
  '/settings/blocklist': 'Settings',
}
