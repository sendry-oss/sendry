import { simpleParser } from 'mailparser'
import { dsnEml, replyEml } from '../../../../test/eml'
import { classifyInbound } from './inbox'
import { describe, expect, it } from 'vitest'
import { missingVariables, renderTemplate, templateVariables } from './template'
import {
  isInWindow,
  nextWindowOpen,
  randomGapMs,
  startOfZonedDay,
  zonedParts,
  zonedTime,
} from './time'

describe('time', () => {
  it('reads wall-clock parts in a timezone', () => {
    // 2026-01-05 is a Monday. 14:30 UTC is 09:30 in New York (EST, UTC-5).
    const p = zonedParts(new Date('2026-01-05T14:30:00Z'), 'America/New_York')
    expect(p).toMatchObject({ year: 2026, month: 1, day: 5, weekday: 1, minute: 9 * 60 + 30 })
  })

  it('finds local midnight across DST', () => {
    // US DST starts 2026-03-08; midnight that day is still EST (05:00 UTC).
    expect(
      startOfZonedDay(new Date('2026-03-08T15:00:00Z'), 'America/New_York').toISOString(),
    ).toBe('2026-03-08T05:00:00.000Z')
    // The next day midnight is EDT (04:00 UTC).
    expect(
      startOfZonedDay(new Date('2026-03-09T15:00:00Z'), 'America/New_York').toISOString(),
    ).toBe('2026-03-09T04:00:00.000Z')
    expect(zonedTime(new Date('2026-07-01T12:00:00Z'), 'Asia/Kolkata', 9 * 60).toISOString()).toBe(
      '2026-07-01T03:30:00.000Z',
    )
  })

  const window = {
    timezone: 'Europe/Berlin',
    sendDays: [1, 2, 3, 4, 5],
    windowStartMinute: 9 * 60,
    windowEndMinute: 17 * 60,
  }

  it('checks the window in the campaign timezone', () => {
    expect(isInWindow(window, new Date('2026-01-05T08:00:00Z'))).toBe(true) // Mon 09:00 Berlin
    expect(isInWindow(window, new Date('2026-01-05T07:59:00Z'))).toBe(false) // 08:59
    expect(isInWindow(window, new Date('2026-01-05T16:00:00Z'))).toBe(false) // 17:00, end exclusive
    expect(isInWindow(window, new Date('2026-01-03T10:00:00Z'))).toBe(false) // Saturday
  })

  it('finds the next opening, skipping weekends', () => {
    // Friday 18:00 Berlin -> Monday 09:00 Berlin.
    expect(nextWindowOpen(window, new Date('2026-01-09T17:00:00Z')).toISOString()).toBe(
      '2026-01-12T08:00:00.000Z',
    )
    const inside = new Date('2026-01-07T10:00:00Z')
    expect(nextWindowOpen(window, inside)).toBe(inside)
  })

  it('draws gaps inside the bounds', () => {
    expect(randomGapMs(60, 120, () => 0)).toBe(60_000)
    expect(randomGapMs(60, 120, () => 0.999999)).toBeLessThanOrEqual(120_000)
  })
})

describe('template', () => {
  const vars = { firstName: 'Dana', company: 'Larkspur', title: '' }

  it('fills variables and fallbacks', () => {
    expect(renderTemplate('Hi {{firstName}} at {{ company }}', vars)).toBe('Hi Dana at Larkspur')
    expect(renderTemplate('Hi {{title | there}}', vars)).toBe('Hi there')
    expect(renderTemplate('Hi {{lastName|}}!', vars)).toBe('Hi !')
  })

  it('spins deterministically per seed, including nested options', () => {
    const t = '{Hi|Hey|Hello} {{firstName}}, {quick|short} {question|note}'
    const a = renderTemplate(t, vars, 'msg-1')
    expect(renderTemplate(t, vars, 'msg-1')).toBe(a)
    expect(a).toMatch(/^(Hi|Hey|Hello) Dana, (quick|short) (question|note)$/)
    const seen = new Set(
      Array.from({ length: 40 }, (_, i) => renderTemplate('{a|{b|c}}', {}, `s${i}`)),
    )
    expect([...seen].sort()).toEqual(['a', 'b', 'c'])
  })

  it('leaves variable values alone during spintax', () => {
    expect(renderTemplate('{{company}}', { company: '{x|y}' })).toBe('{x|y}')
    expect(renderTemplate('Single {brace} stays', {})).toBe('Single {brace} stays')
  })

  it('reports variables and the ones that would print blank', () => {
    const t = 'Hi {{firstName}}, {{title | friend}} at {{company}} {{city}}'
    expect(templateVariables(t)).toEqual(['firstName', 'title', 'company', 'city'])
    expect(missingVariables(t, vars)).toEqual(['city'])
  })
})

describe('classifyInbound', () => {
  const parse = async (raw: string) => classifyInbound(await simpleParser(raw))
  it('trusts headers and standard subjects for automatic replies, not wording', async () => {
    const human = replyEml({
      from: 'dana@lead.test',
      to: 'maya@outbound.test',
      subject: 'Re: Freight',
      body: "I'm away next week, call me after the 12th.",
    })
    expect((await parse(human)).kind).toBe('reply')
    const ooo = replyEml({
      from: 'dana@lead.test',
      to: 'maya@outbound.test',
      subject: 'Automatic reply: Freight',
      body: 'I am out of the office.',
    })
    expect((await parse(ooo)).kind).toBe('auto_reply')
    const header = replyEml({
      from: 'dana@lead.test',
      to: 'maya@outbound.test',
      subject: 'Re: Freight',
      headers: 'Auto-Submitted: auto-replied',
    })
    expect((await parse(header)).kind).toBe('auto_reply')
  })
  it('reads the failed recipient and original Message-ID from a DSN', async () => {
    const res = await parse(
      dsnEml({
        to: 'maya@outbound.test',
        failed: 'gone@lead.test',
        originalId: '<x@outbound.test>',
      }),
    )
    expect(res).toMatchObject({
      kind: 'bounce',
      bounce: { recipient: 'gone@lead.test', originalMessageId: '<x@outbound.test>', hard: true },
    })
  })
})
