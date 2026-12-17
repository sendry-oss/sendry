'use client'

import { Check, CornerDownRight, Mail, X } from 'lucide-react'
import { AnimatePresence, motion, useInView, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { EASE } from './motion'

/** Template variables render as tokens, the way they will in the campaign editor. */
function Var({ children }: { children: string }) {
  return (
    <span className="bg-brand/10 text-brand rounded-[4px] px-1 font-mono text-[11px]">
      {`{{${children}}}`}
    </span>
  )
}

const STEPS = [
  {
    day: 'D0',
    title: 'First email',
    sentAt: 'Mon 09:12',
    subject: (
      <>
        Quick question about <Var>company</Var>
      </>
    ),
  },
  {
    day: 'D+3',
    title: 'Follow-up',
    sentAt: 'Thu 09:14',
    subject: (
      <>
        Re: Quick question about <Var>company</Var>
      </>
    ),
  },
  {
    day: 'D+7',
    title: 'Last follow-up',
    sentAt: '',
    subject: (
      <>
        Closing the loop, <Var>firstName</Var>
      </>
    ),
  },
]

/**
 * The run, as timed phases:
 * 0 queued · 1 step 1 sending · 2 sent, waiting · 3 step 2 sending · 4 sent, waiting
 * 5 reply arrives · 6 step 3 cancelled (hold), then it starts over.
 */
const PHASE_MS = [900, 800, 1700, 800, 1100, 900, 3600]
const FINAL = PHASE_MS.length - 1

type StepState = 'queued' | 'waiting' | 'sending' | 'sent' | 'cancelled'

function stepState(index: number, phase: number): StepState {
  if (index === 0) return phase === 0 ? 'queued' : phase === 1 ? 'sending' : 'sent'
  if (index === 1) return phase < 3 ? 'waiting' : phase === 3 ? 'sending' : 'sent'
  return phase >= 5 ? 'cancelled' : 'waiting'
}

function useRunPhase() {
  const ref = useRef<HTMLElement>(null)
  const inView = useInView(ref, { amount: 0.4 })
  const reduced = useReducedMotion()
  const [phase, setPhase] = useState(0)

  useEffect(() => {
    if (reduced || !inView) return
    const t = setTimeout(() => setPhase((p) => (p + 1) % PHASE_MS.length), PHASE_MS[phase])
    return () => clearTimeout(t)
  }, [phase, inView, reduced])

  // Reduced motion: show the finished story, no playback.
  return { ref, phase: reduced ? FINAL : phase }
}

/**
 * How a campaign behaves, played as a short loop: steps go out on the lead's own clock and the
 * reply cancels what is left. Drawn from the product's real rules, labelled as an example.
 */
export function SequenceDiagram() {
  const { ref, phase } = useRunPhase()
  const replied = phase >= 5

  return (
    <section ref={ref} className="bg-card overflow-hidden rounded-xl border">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
        <div className="grid gap-1">
          <h2 className="text-[15px] font-medium">How a campaign runs</h2>
          <p className="text-muted-foreground text-sm">
            Each lead moves through the steps on its own clock. A reply stops the rest.
          </p>
        </div>
        <div className="bg-background flex items-center gap-2 rounded-full border py-1 pr-3 pl-1">
          <span className="bg-secondary flex size-5 items-center justify-center rounded-full text-[9px] font-medium">
            DO
          </span>
          <span className="text-[13px]">Dana Okafor</span>
          <span className="meta">example</span>
        </div>
      </div>

      <ol className="mt-5 flex flex-col px-5 pb-5 md:flex-row md:items-stretch">
        {STEPS.map((step, i) => (
          <li key={step.day} className="flex flex-col md:min-w-0 md:flex-1 md:flex-row">
            {i > 0 && <Connector index={i} phase={phase} />}
            <StepCard step={step} state={stepState(i, phase)} />
          </li>
        ))}
      </ol>

      <div className="bg-muted/50 relative h-14 overflow-hidden border-t">
        <AnimatePresence mode="popLayout" initial={false}>
          {replied ? (
            <motion.div
              key="reply"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.45, ease: EASE }}
              className="absolute inset-0 flex items-center gap-3 px-5"
            >
              <CornerDownRight className="text-brand size-4 shrink-0" />
              <p className="min-w-0 truncate text-sm">
                <span className="font-medium">Dana replied</span>{' '}
                <span className="text-soft-foreground">&ldquo;Thursday at 2 works.&rdquo;</span>{' '}
                <span className="text-muted-foreground">
                  Step 3 cancelled, thread moved to inbox
                </span>
              </p>
            </motion.div>
          ) : (
            <motion.div
              key="watching"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.45, ease: EASE }}
              className="text-muted-foreground absolute inset-0 flex items-center gap-3 px-5 text-sm"
            >
              <span className="relative flex size-4 items-center justify-center">
                <span className="bg-success/40 absolute size-2.5 animate-ping rounded-full" />
                <span className="bg-success relative size-1.5 rounded-full" />
              </span>
              Watching the mailbox for replies
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  )
}

function Connector({ index, phase }: { index: number; phase: number }) {
  // Connector 1 fills while waiting for step 2; connector 2 is cut short by the reply.
  const fill = index === 1 ? (phase >= 2 ? 1 : 0) : phase >= 4 ? 0.45 : 0
  const duration = index === 1 ? 1.5 : 1
  const cut = index === 2 && phase >= 5
  return (
    <div
      aria-hidden
      className="flex items-center gap-2 py-2 pl-5 md:w-16 md:shrink-0 md:flex-col md:justify-center md:p-0"
    >
      <div className="bg-border relative h-5 w-px overflow-hidden md:h-px md:w-full">
        <motion.div
          className={cn(
            'fill-bar absolute inset-0 origin-top md:origin-left',
            cut ? 'bg-muted-foreground/50' : 'bg-brand',
          )}
          initial={false}
          animate={{ '--fill': fill } as Record<string, number>}
          transition={{ duration: fill === 0 ? 0.3 : duration, ease: 'linear' }}
        />
      </div>
      <span className="meta text-[11px] whitespace-nowrap">{cut ? 'stopped' : 'wait 3d'}</span>
    </div>
  )
}

const STATUS: Record<StepState, string> = {
  queued: 'Queued',
  waiting: 'Waiting',
  sending: 'Sending',
  sent: 'Sent',
  cancelled: 'Cancelled',
}

function StepCard({ step, state }: { step: (typeof STEPS)[number]; state: StepState }) {
  return (
    <motion.div
      animate={{
        opacity: state === 'cancelled' ? 0.5 : 1,
        scale: state === 'sending' ? 1.015 : 1,
      }}
      transition={{ duration: 0.35, ease: EASE }}
      className={cn(
        'bg-background grid min-w-0 flex-1 gap-2 rounded-lg border p-3 transition-[border-color,box-shadow] duration-300',
        state === 'sending' &&
          'border-brand/50 shadow-[0_0_0_3px_color-mix(in_srgb,var(--brand)_12%,transparent)]',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={cn('text-sm font-medium', state === 'cancelled' && 'line-through')}>
          {step.title}
        </span>
        <span className="meta">{step.day}</span>
      </div>
      <p className="text-soft-foreground line-clamp-2 text-[13px]">{step.subject}</p>
      <div className="relative h-4 overflow-hidden">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={state}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25, ease: EASE }}
            className={cn(
              'absolute inset-0 flex items-center gap-1.5 text-xs',
              state === 'sent' ? 'text-soft-foreground' : 'text-muted-foreground',
              state === 'sending' && 'text-brand',
            )}
          >
            {state === 'sent' && <Check className="text-success size-3.5" />}
            {state === 'sending' && <Mail className="size-3.5" />}
            {state === 'cancelled' && <X className="size-3.5" />}
            {STATUS[state]}
            {state === 'sent' && step.sentAt && <span className="meta">· {step.sentAt}</span>}
          </motion.span>
        </AnimatePresence>
      </div>
    </motion.div>
  )
}
