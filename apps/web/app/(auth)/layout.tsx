import { AuthShell } from '@/components/app/auth-shell'

export default function AuthLayout({ children }: LayoutProps<'/'>) {
  return <AuthShell>{children}</AuthShell>
}
