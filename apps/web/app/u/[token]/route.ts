import { unsubscribeByToken, verifyUnsubscribeToken } from '@sendry/core'

/**
 * Unsubscribe link from campaign emails. GET shows a confirmation button, so link scanners that
 * prefetch URLs don't unsubscribe anyone. POST unsubscribes: the button, and the RFC 8058
 * one-click request mail clients send from the List-Unsubscribe header.
 */

const page = (title: string, body: string, form?: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title>
<style>
  :root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, sans-serif; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: Canvas; color: CanvasText; }
  main { max-width: 360px; padding: 32px 24px; }
  h1 { font-size: 18px; font-weight: 500; margin: 0 0 8px; }
  p { font-size: 14px; line-height: 1.5; opacity: .75; margin: 0 0 20px; }
  button { font: inherit; font-size: 14px; padding: 8px 14px; border-radius: 8px; border: 1px solid; background: CanvasText; color: Canvas; cursor: pointer; }
</style></head>
<body><main><h1>${title}</h1><p>${body}</p>${form ?? ''}</main></body></html>`

const html = (content: string, status = 200) =>
  new Response(content, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    },
  })

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export async function GET(_req: Request, ctx: RouteContext<'/u/[token]'>) {
  const { token } = await ctx.params
  if (!verifyUnsubscribeToken(token)) {
    return html(page('Link not valid', 'This unsubscribe link is broken or incomplete.'), 404)
  }
  return html(
    page(
      'Unsubscribe',
      'Stop receiving emails from this sender.',
      `<form method="post"><button type="submit">Unsubscribe</button></form>`,
    ),
  )
}

export async function POST(_req: Request, ctx: RouteContext<'/u/[token]'>) {
  const { token } = await ctx.params
  const res = await unsubscribeByToken(token)
  if (!res.ok) {
    return html(page('Link not valid', 'This unsubscribe link is broken or incomplete.'), 404)
  }
  return html(
    page("You're unsubscribed", `${escape(res.email)} won't receive more emails from this sender.`),
  )
}
