import { SidebarTrigger } from '@/components/ui/sidebar'
import { cn } from '@/lib/utils'

/** The 48px bar at the top of every app page: sidebar toggle, breadcrumb, page actions. */
export function PageHeader({
  title,
  parent,
  actions,
}: {
  title: React.ReactNode
  parent?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <header className="bg-background/90 sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b px-3 backdrop-blur-sm">
      <SidebarTrigger className="text-muted-foreground hover:text-foreground" />
      <div className="bg-border mx-1 h-4 w-px" />
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
        {parent && (
          <>
            <span className="text-muted-foreground truncate">{parent}</span>
            <span className="text-muted-foreground/60">/</span>
          </>
        )}
        <span className="truncate font-medium">{title}</span>
      </nav>
      {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
    </header>
  )
}

/** Page content area. `wide` for dashboards, the default reads well for forms. */
export function PageBody({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('w-full max-w-[1200px] flex-1 px-6 py-8 md:px-10 md:py-10', className)}>
      {children}
    </div>
  )
}

/** Page title block: one line of title and an optional line of quiet context. */
export function PageTitle({
  title,
  description,
  actions,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="grid gap-1">
        <h1 className="text-2xl font-medium tracking-[-0.01em]">{title}</h1>
        {description && <p className="text-muted-foreground text-sm">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  )
}
