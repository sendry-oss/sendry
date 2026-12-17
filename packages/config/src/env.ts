import { z } from 'zod'

const base64Key = z
  .string()
  .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes, base64 encoded')

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_URL: z.url().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  AUTH_SECRET: z.string().min(32, 'must be at least 32 characters'),
  /** Active key for encrypting secrets at rest. Generate with `openssl rand -base64 32`. */
  ENCRYPTION_KEY: base64Key,
  /** Optional comma-separated previous keys, still accepted for decryption during rotation. */
  ENCRYPTION_KEYS_PREVIOUS: z
    .string()
    .optional()
    .transform((v) =>
      v
        ? v
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean)
        : [],
    )
    .pipe(z.array(base64Key)),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  /** SMTP connection URL for system emails (invites, password resets). Logged to console when unset. */
  SYSTEM_SMTP_URL: z.string().optional(),
  SYSTEM_EMAIL_FROM: z.string().default('Sendry <no-reply@localhost>'),
  /** Comma-separated emails allowed to view the queue dashboard. */
  ADMIN_EMAILS: z
    .string()
    .optional()
    .transform((v) =>
      v
        ? v
            .split(',')
            .map((e) => e.trim().toLowerCase())
            .filter(Boolean)
        : [],
    ),
  /** Set to "false" to disable public sign-up after the first user. */
  ALLOW_SIGNUP: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
})

export type Env = z.infer<typeof schema>

let cached: Env | undefined

/** Parse and validate process.env once. Throws a readable error listing every invalid variable. */
export function env(): Env {
  if (cached) return cached
  const parsed = schema.safeParse(process.env)
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')
    throw new Error(`Invalid environment variables:\n${issues}`)
  }
  cached = parsed.data
  return cached
}

/** For tests only. */
export function resetEnvCache() {
  cached = undefined
}
