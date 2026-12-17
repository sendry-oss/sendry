export type ErrorCode = 'unauthorized' | 'forbidden' | 'not_found' | 'conflict' | 'invalid_input'

/** Domain error carried unchanged to every surface (UI, REST, MCP), which maps `code` to a status. */
export class SendryError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message)
    this.name = 'SendryError'
  }
}

export const notFound = (what = 'Resource') => new SendryError('not_found', `${what} not found`)
export const forbidden = (message = 'You do not have permission to do that') =>
  new SendryError('forbidden', message)
