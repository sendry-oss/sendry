'use client'

import { MotionConfig, motion, type Transition, type Variants } from 'motion/react'
import { usePathname } from 'next/navigation'

/** One easing curve and a few durations for the whole app. */
export const EASE = [0.22, 1, 0.36, 1] as const
export const SPRING: Transition = { type: 'spring', stiffness: 520, damping: 42, mass: 0.8 }

export function MotionProvider({ children }: { children: React.ReactNode }) {
  // "user": honor the OS reduced-motion setting everywhere.
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.28, ease: EASE }}>
      {children}
    </MotionConfig>
  )
}

const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.05, delayChildren: 0.02 } },
}
const item: Variants = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { duration: 0.42, ease: EASE } },
}

/** Fades and lifts its `StaggerItem` children in, one after another, once on mount. */
export function Stagger({
  children,
  className,
  ...props
}: React.ComponentProps<typeof motion.div>) {
  return (
    <motion.div
      variants={container}
      initial="hidden"
      animate="show"
      className={className}
      {...props}
    >
      {children}
    </motion.div>
  )
}

export function StaggerItem({
  children,
  className,
  ...props
}: React.ComponentProps<typeof motion.div>) {
  return (
    <motion.div variants={item} className={className} {...props}>
      {children}
    </motion.div>
  )
}

/** The highlight behind the active nav row; slides between rows that share a `layoutId`. */
export function ActiveIndicator({ id, className }: { id: string; className?: string }) {
  return (
    <motion.span
      layoutId={id}
      aria-hidden
      transition={SPRING}
      className={className ?? 'bg-sidebar-accent absolute inset-0 rounded-md'}
    />
  )
}

/** Re-runs a short fade and lift whenever the route changes inside a persistent layout. */
export function RouteTransition({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  const pathname = usePathname()
  return (
    <motion.div
      key={pathname}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: EASE }}
      className={className}
    >
      {children}
    </motion.div>
  )
}
