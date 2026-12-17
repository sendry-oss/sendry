'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { authClient } from '@/lib/auth-client'
import { AuthHeading } from './auth-shell'

/** Submit handler that keeps typed values when the request fails (form actions reset inputs). */
function submit(fn: (form: FormData) => void) {
  return (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    fn(new FormData(e.currentTarget))
  }
}

/** Only same-origin relative paths are allowed as post-login destinations. */
function safeNext(value: string | null, fallback = '/home') {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : fallback
}

function Field({
  id,
  label,
  aside,
  ...props
}: React.ComponentProps<typeof Input> & { id: string; label: string; aside?: React.ReactNode }) {
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between">
        <Label htmlFor={id} className="text-[13px]">
          {label}
        </Label>
        {aside}
      </div>
      <Input id={id} name={id} className="h-9" {...props} />
    </div>
  )
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <Alert variant="destructive">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  )
}

export function SignInForm() {
  const router = useRouter()
  const params = useSearchParams()
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  return (
    <>
      <AuthHeading title="Sign in" description="Use the email you signed up with" />
      <form
        className="grid gap-4"
        onSubmit={submit((form) =>
          start(async () => {
            setError(null)
            const { error } = await authClient.signIn.email({
              email: String(form.get('email')),
              password: String(form.get('password')),
            })
            if (error) return setError(error.message ?? 'Could not sign in')
            router.replace(safeNext(params.get('next')))
            router.refresh()
          }),
        )}
      >
        <FormError message={error} />
        <Field id="email" label="Email" type="email" autoComplete="email" required autoFocus />
        <Field
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          aside={
            <Link href="/forgot-password" className="text-muted-foreground text-xs hover:underline">
              Forgot it?
            </Link>
          }
        />
        <Button type="submit" disabled={pending} className="h-9 w-full">
          {pending ? 'Signing in…' : 'Sign in'}
        </Button>
        <p className="text-muted-foreground mt-2 text-center text-sm">
          New to Sendry?{' '}
          <Link
            href={`/sign-up${params.get('next') ? `?next=${encodeURIComponent(params.get('next')!)}` : ''}`}
            className="text-foreground font-medium underline-offset-4 hover:underline"
          >
            Create an account
          </Link>
        </p>
      </form>
    </>
  )
}

export function SignUpForm() {
  const router = useRouter()
  const params = useSearchParams()
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  return (
    <>
      <AuthHeading
        title="Create your account"
        description="Free when you self-host. No card needed"
      />
      <form
        className="grid gap-4"
        onSubmit={submit((form) =>
          start(async () => {
            setError(null)
            const { error } = await authClient.signUp.email({
              name: String(form.get('name')),
              email: String(form.get('email')),
              password: String(form.get('password')),
            })
            if (error) return setError(error.message ?? 'Could not create your account')
            router.replace(safeNext(params.get('next')))
            router.refresh()
          }),
        )}
      >
        <FormError message={error} />
        <Field id="name" label="Name" autoComplete="name" required autoFocus />
        <Field
          id="email"
          label="Work email"
          type="email"
          autoComplete="email"
          defaultValue={params.get('email') ?? undefined}
          required
        />
        <Field
          id="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
        />
        <Button type="submit" disabled={pending} className="h-9 w-full">
          {pending ? 'Creating account…' : 'Create account'}
        </Button>
        <p className="text-muted-foreground mt-2 text-center text-sm">
          Already have an account?{' '}
          <Link
            href={`/sign-in${params.get('next') ? `?next=${encodeURIComponent(params.get('next')!)}` : ''}`}
            className="text-foreground font-medium underline-offset-4 hover:underline"
          >
            Sign in
          </Link>
        </p>
      </form>
    </>
  )
}

export function ForgotPasswordForm() {
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  return (
    <>
      <AuthHeading
        title="Reset your password"
        description={
          <>
            {sent
              ? 'If an account exists for that email, a reset link is on its way'
              : 'We will email you a link to choose a new one'}
          </>
        }
      />
      {sent ? (
        <Button asChild variant="outline" className="h-9 w-full">
          <Link href="/sign-in">Back to sign in</Link>
        </Button>
      ) : (
        <form
          className="grid gap-4"
          onSubmit={submit((form) =>
            start(async () => {
              setError(null)
              const { error } = await authClient.requestPasswordReset({
                email: String(form.get('email')),
                redirectTo: '/reset-password',
              })
              if (error) return setError(error.message ?? 'Could not send the reset link')
              setSent(true)
            }),
          )}
        >
          <FormError message={error} />
          <Field id="email" label="Email" type="email" autoComplete="email" required autoFocus />
          <Button type="submit" disabled={pending} className="h-9 w-full">
            {pending ? 'Sending…' : 'Send reset link'}
          </Button>
        </form>
      )}
    </>
  )
}

export function ResetPasswordForm() {
  const router = useRouter()
  const params = useSearchParams()
  const token = params.get('token')
  const [error, setError] = useState<string | null>(
    params.get('error') ? 'This reset link is invalid or has expired.' : null,
  )
  const [pending, start] = useTransition()

  return (
    <>
      <AuthHeading
        title="Choose a new password"
        description="This signs you out on other devices"
      />
      <form
        className="grid gap-4"
        onSubmit={submit((form) =>
          start(async () => {
            setError(null)
            if (!token) return setError('This reset link is invalid or has expired.')
            const { error } = await authClient.resetPassword({
              newPassword: String(form.get('password')),
              token,
            })
            if (error) return setError(error.message ?? 'Could not reset your password')
            router.replace('/sign-in')
          }),
        )}
      >
        <FormError message={error} />
        <Field
          id="password"
          label="New password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
          autoFocus
        />
        <Button type="submit" disabled={pending || !token} className="h-9 w-full">
          {pending ? 'Saving…' : 'Set password'}
        </Button>
      </form>
    </>
  )
}
