import { AiGatewayError } from '@shared/ai-gateway/ai-gateway.errors'

export type TaskSubmitOutcome = 'rejected' | 'ambiguous' | 'conflict'

export interface TaskSubmitFailure {
  outcome: TaskSubmitOutcome
  message: string
}

const AMBIGUOUS_CODES = new Set<string>(['NETWORK', 'CLIENT_TIMEOUT', 'TIMEOUT', 'ABORTED', 'INVALID_RESPONSE'])
const UNKNOWN_MESSAGE = 'Something went wrong. Try again.'
const AMBIGUOUS_MESSAGE = 'We could not confirm this was saved. Retry sends the same request, so it is not saved twice, or discard it.'

export function classifyTaskSubmitError(reason: unknown): TaskSubmitFailure {
  if (!(reason instanceof AiGatewayError)) return { outcome: 'ambiguous', message: AMBIGUOUS_MESSAGE }
  if (reason.status === 409) return { outcome: 'conflict', message: reason.message || UNKNOWN_MESSAGE }
  if (reason.status === 408 || reason.status >= 500 || AMBIGUOUS_CODES.has(reason.code)) {
    return { outcome: 'ambiguous', message: AMBIGUOUS_MESSAGE }
  }
  return { outcome: 'rejected', message: reason.message || UNKNOWN_MESSAGE }
}

export function taskErrorMessage(reason: unknown): string {
  return reason instanceof Error && reason.message ? reason.message : UNKNOWN_MESSAGE
}
