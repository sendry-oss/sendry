import { cn } from '@/lib/utils'

/** Sendry mark: a paper plane folded from a single stroke. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={cn('size-5', className)}>
      <rect width="24" height="24" rx="6" className="fill-foreground" />
      <path
        d="M6 11.6 17.5 6.5l-3.6 11-3-4.2L6 11.6Zm4.9 1.7 3-3"
        className="stroke-background"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 font-medium tracking-tight', className)}>
      <LogoMark />
      Sendry
    </span>
  )
}
