import { getSessionCookie } from 'better-auth/cookies'
import { NextResponse, type NextRequest } from 'next/server'

// `/u` is the unsubscribe link in every campaign email: recipients have no account.
const PUBLIC = ['/sign-in', '/sign-up', '/forgot-password', '/reset-password', '/invite', '/u']

/**
 * Optimistic routing only: checks that a session cookie exists. Real authorization happens in
 * the data access layer (lib/server/auth.ts) on every request.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const hasSession = Boolean(getSessionCookie(request, { cookiePrefix: 'sendry' }))
  const isPublic = PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`))

  if (pathname === '/') {
    return NextResponse.redirect(new URL(hasSession ? '/home' : '/sign-in', request.url))
  }
  if (!hasSession && !isPublic) {
    const url = new URL('/sign-in', request.url)
    url.searchParams.set('next', pathname)
    return NextResponse.redirect(url)
  }
  if (hasSession && (pathname === '/sign-in' || pathname === '/sign-up')) {
    return NextResponse.redirect(new URL('/home', request.url))
  }
  return NextResponse.next()
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico|webp)$).*)'],
}
