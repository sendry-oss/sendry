'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import { ActiveIndicator } from './motion'

const GROUPS = [
  {
    label: 'Workspace',
    items: [
      { href: '/settings/workspace', label: 'General' },
      { href: '/settings/members', label: 'Members' },
      { href: '/settings/blocklist', label: 'Blocklist' },
    ],
  },
  { label: 'You', items: [{ href: '/settings/account', label: 'Account' }] },
]

export function SettingsNav() {
  const pathname = usePathname()
  return (
    <nav
      aria-label="Settings"
      className="-mx-2 flex gap-1 overflow-x-auto md:mx-0 md:flex-col md:gap-5"
    >
      {GROUPS.map((group) => (
        <div key={group.label} className="flex gap-1 md:grid md:gap-0.5">
          <p className="text-muted-foreground hidden px-2 pb-1 text-xs md:block">{group.label}</p>
          {group.items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={pathname === item.href ? 'page' : undefined}
              className={cn(
                'relative flex h-8 shrink-0 items-center rounded-md px-2 text-sm transition-colors',
                pathname === item.href
                  ? 'text-foreground font-medium'
                  : 'text-soft-foreground hover:bg-accent/50 hover:text-foreground',
              )}
            >
              {pathname === item.href && (
                <ActiveIndicator
                  id="settings-active"
                  className="bg-accent absolute inset-0 rounded-md"
                />
              )}
              <span className="relative">{item.label}</span>
            </Link>
          ))}
        </div>
      ))}
    </nav>
  )
}

/** A titled group of setting rows inside one hairline box. */
export function SettingsSection({
  title,
  description,
  children,
  tone,
}: {
  title: string
  description?: React.ReactNode
  children: React.ReactNode
  tone?: 'danger'
}) {
  return (
    <section className="grid gap-3">
      <div className="grid gap-1">
        <h2 className="text-[15px] font-medium">{title}</h2>
        {description && <p className="text-muted-foreground text-sm">{description}</p>}
      </div>
      <div
        className={cn(
          'bg-card divide-y overflow-hidden rounded-xl border',
          tone === 'danger' && 'border-destructive/25',
        )}
      >
        {children}
      </div>
    </section>
  )
}

/** Label and help on the left, the control on the right; stacks on small screens. */
export function SettingsRow({
  label,
  description,
  htmlFor,
  children,
  className,
}: {
  label: React.ReactNode
  description?: React.ReactNode
  htmlFor?: string
  children?: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6',
        className,
      )}
    >
      <div className="grid min-w-0 gap-0.5">
        <label htmlFor={htmlFor} className="text-sm font-medium">
          {label}
        </label>
        {description && <p className="text-muted-foreground text-[13px]">{description}</p>}
      </div>
      {children && <div className="flex min-w-0 items-center gap-2">{children}</div>}
    </div>
  )
}
