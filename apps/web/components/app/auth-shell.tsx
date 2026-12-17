import Link from 'next/link'
import { Logo } from './logo'
import { ThreadPreview } from './thread-preview'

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
        <ProductPanel />
      </aside>
    </div>
  )
}

function ProductPanel() {
  return (
    <div className="mx-auto w-full max-w-[460px]">
      <h2 className="text-[28px] leading-tight font-medium tracking-[-0.02em]">
        Cold email you run on your own server
      </h2>
      <p className="text-muted-foreground mt-3 max-w-sm text-[15px] leading-relaxed">
        Multi-step sequences, a shared inbox and deliverability checks, built in the open. Free to
        self-host, no per-seat pricing.
      </p>

      <div className="mt-10">
        <ThreadPreview />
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
