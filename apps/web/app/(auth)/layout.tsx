import Link from 'next/link'
import { Logo } from '@/components/app/logo'

export default function AuthLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="bg-muted/40 flex min-h-svh flex-col items-center justify-center gap-6 p-6">
      <Link href="/" className="text-lg">
        <Logo />
      </Link>
      <div className="w-full max-w-sm">{children}</div>
      <p className="text-muted-foreground text-xs">
        Open source and self-hostable.{' '}
        <a href="https://github.com/sendry-oss/sendry" className="underline underline-offset-4">
          GitHub
        </a>
      </p>
    </div>
  )
}
