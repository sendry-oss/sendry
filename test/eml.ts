/** Raw RFC 822 fixtures for inbound mail. */

export function replyEml(o: {
  from: string
  to: string
  subject: string
  inReplyTo?: string
  body?: string
  id?: string
  headers?: string
}) {
  return [
    `From: ${o.from}`,
    `To: ${o.to}`,
    `Subject: ${o.subject}`,
    `Message-ID: ${o.id ?? `<${crypto.randomUUID()}@lead.test>`}`,
    'Date: Mon, 04 Jan 2027 10:00:00 +0000',
    ...(o.inReplyTo ? [`In-Reply-To: ${o.inReplyTo}`, `References: ${o.inReplyTo}`] : []),
    ...(o.headers ? [o.headers] : []),
    'Content-Type: text/plain; charset=utf-8',
    '',
    o.body ?? 'Thursday at 2 works.\n\nOn Mon, Jan 4, 2027 Maya wrote:\n> Hi Dana',
    '',
  ].join('\n')
}

/** A standard delivery status notification (RFC 3464), as Postfix and Gmail send them. */
export function dsnEml(o: { to: string; failed: string; originalId: string; status?: string }) {
  const b = 'BOUNDARY-dsn'
  return [
    'From: Mail Delivery System <MAILER-DAEMON@mx.lead.test>',
    `To: ${o.to}`,
    'Subject: Undelivered Mail Returned to Sender',
    `Message-ID: <${crypto.randomUUID()}@mx.lead.test>`,
    'Date: Mon, 04 Jan 2027 10:00:00 +0000',
    'Auto-Submitted: auto-replied',
    `Content-Type: multipart/report; report-type=delivery-status; boundary="${b}"`,
    '',
    `--${b}`,
    'Content-Type: text/plain',
    '',
    `I'm sorry to have to inform you that your message could not be delivered.`,
    '',
    `--${b}`,
    'Content-Type: message/delivery-status',
    '',
    'Reporting-MTA: dns; mx.lead.test',
    '',
    `Final-Recipient: rfc822; ${o.failed}`,
    'Action: failed',
    `Status: ${o.status ?? '5.1.1'}`,
    'Diagnostic-Code: smtp; 550 5.1.1 User unknown',
    '',
    `--${b}`,
    'Content-Type: text/rfc822-headers',
    '',
    `Message-ID: ${o.originalId}`,
    `To: ${o.failed}`,
    'Subject: Freight costs',
    '',
    `--${b}--`,
    '',
  ].join('\n')
}
