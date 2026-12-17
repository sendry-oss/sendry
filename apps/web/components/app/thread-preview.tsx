'use client'

import { CornerDownRight } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'
import { EASE } from './motion'

type Thread = {
  from: { name: string; initials: string }
  to: { name: string; initials: string }
  step: string
  subject: string
  body: string
  reply: string
  time: string
  outcome: string
}

// Example threads only: invented people and companies.
const THREADS: Thread[] = [
  {
    from: { name: 'Maya Reyes', initials: 'MR' },
    to: { name: 'Dana Okafor', initials: 'DO' },
    step: 'D+3 · follow-up',
    subject: 'Re: Freight costs at Larkspur',
    body: 'Hi Dana, floating this back up. Teams your size usually trim carrier spend in the first quarter. Worth a 20 minute look?',
    reply: 'Thursday at 2 works. Send over an invite.',
    time: '09:41',
    outcome: 'Sequence stopped for Dana · step 3 cancelled',
  },
  {
    from: { name: 'Jonah Pike', initials: 'JP' },
    to: { name: 'Priya Raman', initials: 'PR' },
    step: 'D0 · first email',
    subject: 'Onboarding at Coldfront',
    body: 'Hi Priya, saw Coldfront is hiring three CSMs this quarter. We help teams shorten ramp time for new hires. Open to a quick chat?',
    reply: 'Interesting timing. Can you send a short overview first?',
    time: '14:07',
    outcome: 'Sequence stopped for Priya · steps 2 and 3 cancelled',
  },
  {
    from: { name: 'Ines Duarte', initials: 'ID' },
    to: { name: 'Marcus Hale', initials: 'MH' },
    step: 'D+7 · last follow-up',
    subject: 'Closing the loop, Marcus',
    body: 'Marcus, I will stop here so I am not cluttering your inbox. If routing costs come up again at Tidewater, I am one reply away.',
    reply: 'Not this quarter. Try me again in March.',
    time: '11:26',
    outcome: 'Sequence finished · reply moved to inbox',
  },
]

/** phase: 0 email in · 1 typing · 2 reply in · 3 outcome (hold), then the next thread. */
const PHASE_MS = [1300, 1100, 900, 3600]

function Avatar({ initials }: { initials: string }) {
  return (
    <span className="bg-secondary flex size-7 shrink-0 items-center justify-center rounded-full text-[10px] font-medium">
      {initials}
    </span>
  )
}

const rise = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.5, ease: EASE },
}

export function ThreadPreview() {
  const reduced = useReducedMotion()
  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState(0)

  useEffect(() => {
    if (reduced) return
    const t = setTimeout(() => {
      if (phase < PHASE_MS.length - 1) setPhase(phase + 1)
      else {
        setPhase(0)
        setIndex((i) => (i + 1) % THREADS.length)
      }
    }, PHASE_MS[phase])
    return () => clearTimeout(t)
  }, [phase, reduced])

  const thread = THREADS[index]!
  const shown = reduced ? 3 : phase

  return (
    <div className="grid min-h-[300px] content-start gap-3" aria-hidden>
      <AnimatePresence mode="wait">
        <motion.div
          key={index}
          exit={{ opacity: 0, y: -8, transition: { duration: 0.3, ease: EASE } }}
          className="grid gap-3"
        >
          <motion.article {...rise} className="bg-card shadow-float rounded-xl border p-4">
            <header className="flex items-center gap-3">
              <Avatar initials={thread.from.initials} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{thread.from.name}</p>
                <p className="text-muted-foreground text-xs">to {thread.to.name}</p>
              </div>
              <span className="meta">{thread.step}</span>
            </header>
            <p className="mt-3 text-sm font-medium">{thread.subject}</p>
            <p className="text-soft-foreground mt-1 text-sm leading-relaxed">{thread.body}</p>
          </motion.article>

          <div className="ml-8 min-h-[104px]">
            <AnimatePresence mode="wait">
              {shown === 1 && (
                <motion.div
                  key="typing"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, transition: { duration: 0.15 } }}
                  className="bg-card text-muted-foreground inline-flex items-center gap-2 rounded-full border px-3 py-2 text-xs"
                >
                  <Avatar initials={thread.to.initials} />
                  {thread.to.name.split(' ')[0]} is replying
                  <span className="flex gap-0.5">
                    {[0, 1, 2].map((d) => (
                      <motion.span
                        key={d}
                        className="bg-muted-foreground size-1 rounded-full"
                        animate={{ opacity: [0.25, 1, 0.25] }}
                        transition={{ duration: 0.9, repeat: Infinity, delay: d * 0.15 }}
                      />
                    ))}
                  </span>
                </motion.div>
              )}
              {shown >= 2 && (
                <motion.article
                  key="reply"
                  {...rise}
                  className="bg-card shadow-float rounded-xl border p-4"
                >
                  <header className="flex items-center gap-3">
                    <Avatar initials={thread.to.initials} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{thread.to.name}</p>
                      <p className="text-muted-foreground text-xs">replied</p>
                    </div>
                    <span className="meta">{thread.time}</span>
                  </header>
                  <p className="text-soft-foreground mt-3 text-sm leading-relaxed">
                    {thread.reply}
                  </p>
                </motion.article>
              )}
            </AnimatePresence>
          </div>

          <div className="ml-8 h-5">
            {shown >= 3 && (
              <motion.p
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.4, ease: EASE }}
                className="text-soft-foreground flex items-center gap-2 text-[13px]"
              >
                <CornerDownRight className="text-brand size-4" />
                {thread.outcome}
              </motion.p>
            )}
          </div>
        </motion.div>
      </AnimatePresence>

      <div className="mt-4 flex gap-1.5">
        {THREADS.map((_, i) => (
          <span key={i} className="bg-border relative h-0.5 w-8 overflow-hidden rounded-full">
            {i === index && !reduced && (
              <motion.span
                key={index}
                className="bg-foreground/60 absolute inset-0 origin-left"
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{
                  duration: PHASE_MS.reduce((a, b) => a + b, 0) / 1000,
                  ease: 'linear',
                }}
              />
            )}
          </span>
        ))}
      </div>
    </div>
  )
}
