import Link from 'next/link'
import { CornerDownRight } from 'lucide-react'
import { Logo } from './logo'

/**
 * Layout for signed-out and pre-workspace pages: the form on the left, and on wide screens a
 * look at what the product does (a follow-up and the reply that stops the sequence).
 */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-svh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col px-6 py-6 sm:px-10">
        <Link href="/" className="w-fit">
          <Logo />
        </Link>
        <main className="enter mx-auto flex w-full max-w-[360px] flex-1 flex-col justify-center py-12">
          {children}
        </main>
        <p className="text-muted-foreground text-xs">
          Open source under AGPL-3.0 ·{' '}
          <a
            href="https://github.com/sendry-oss/sendry"
            className="hover:text-foreground underline-offset-4 transition-colors hover:underline"
          >
            GitHub
          </a>
        </p>
      </div>
      <aside className="bg-sidebar relative hidden overflow-hidden border-l lg:flex lg:flex-col lg:justify-center lg:px-16">
        <ThreadPreview />
      </aside>
    </div>
  )
}

function ThreadPreview() {
  return (
    <div className="mx-auto w-full max-w-[460px]">
      <h2 className="text-[28px] leading-tight font-medium tracking-[-0.02em]">
        Cold email you run on your own server
      </h2>
      <p className="text-muted-foreground mt-3 max-w-sm text-[15px] leading-relaxed">
        Sequences, a shared inbox and deliverability checks. Free to self-host, no per-seat pricing.
      </p>

      <div className="mt-10 grid gap-3" aria-hidden>
        <article className="bg-card shadow-float rounded-xl border p-4">
          <header className="flex items-center gap-3">
            <span className="bg-secondary flex size-7 items-center justify-center rounded-full text-[10px] font-medium">
              MR
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">Maya Reyes</p>
              <p className="text-muted-foreground text-xs">to Dana Okafor</p>
            </div>
            <span className="meta">D+3 · follow-up</span>
          </header>
          <p className="mt-3 text-sm font-medium">Re: Freight costs at Larkspur</p>
          <p className="text-soft-foreground mt-1 text-sm leading-relaxed">
            Hi Dana, floating this back up. Teams your size usually cut carrier spend by a few
            points in the first quarter. Worth a 20 minute look?
          </p>
        </article>

        <article className="bg-card shadow-float ml-8 rounded-xl border p-4">
          <header className="flex items-center gap-3">
            <span className="bg-secondary flex size-7 items-center justify-center rounded-full text-[10px] font-medium">
              DO
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">Dana Okafor</p>
              <p className="text-muted-foreground text-xs">replied</p>
            </div>
            <span className="meta">09:41</span>
          </header>
          <p className="text-soft-foreground mt-3 text-sm leading-relaxed">
            Thursday at 2 works. Send over an invite.
          </p>
        </article>

        <p className="text-soft-foreground ml-8 flex items-center gap-2 text-[13px]">
          <CornerDownRight className="text-brand size-4" />
          Sequence stopped for Dana · step 3 cancelled
        </p>
      </div>
    </div>
  )
}

/** Title block for the form side. */
export function AuthHeading({
  title,
  description,
}: {
  title: React.ReactNode
  description?: React.ReactNode
}) {
  return (
    <div className="mb-8 grid gap-2">
      <h1 className="text-2xl font-medium tracking-[-0.01em]">{title}</h1>
      {description && <p className="text-muted-foreground text-sm">{description}</p>}
    </div>
  )
}
