// Runs in each integration test worker before any test file imports app code.
import { existsSync } from 'node:fs'

if (existsSync('.env')) process.loadEnvFile('.env')

process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/sendry_test'
process.env.REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/15'
process.env.AUTH_SECRET ??= 'test-secret-test-secret-test-secret-1234'
process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64')
process.env.APP_URL = 'http://localhost:3000'
process.env.ALLOW_SIGNUP = 'true'
process.env.LOG_LEVEL = 'warn'
