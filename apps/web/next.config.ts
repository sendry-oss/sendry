import { existsSync } from 'node:fs'
import path from 'node:path'
import type { NextConfig } from 'next'

// The monorepo keeps one .env at the root, shared by web, worker and db scripts.
const rootEnv = path.join(import.meta.dirname, '../../.env')
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv)

const nextConfig: NextConfig = {
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  // Self-hosting: a minimal server bundle for the Docker image.
  output: 'standalone',
  outputFileTracingRoot: path.join(import.meta.dirname, '../..'),
  // Workspace packages ship TypeScript source.
  transpilePackages: ['@sendry/core', '@sendry/db', '@sendry/config', '@sendry/queue'],
  serverExternalPackages: [
    'bullmq',
    'ioredis',
    'postgres',
    'pino',
    'nodemailer',
    'imapflow',
    'mailparser',
    'papaparse',
  ],
  poweredByHeader: false,
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
}

export default nextConfig
