'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'

const TABS = [
  { href: '/settings/workspace', label: 'Workspace' },
  { href: '/settings/members', label: 'Members' },
  { href: '/settings/account', label: 'Account' },
]

export function SettingsTabs() {
  const pathname = usePathname()
  return (
    <nav className="mb-8 flex gap-1 border-b">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className={cn(
            '-mb-px border-b-2 px-3 pb-2 text-sm transition-colors',
            pathname === t.href
              ? 'border-foreground text-foreground'
              : 'text-muted-foreground hover:text-foreground border-transparent',
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  )
}
