import type { z } from 'zod'
import {
  classifyIntakePhotosInputSchema, classifyIntakePhotosRunSchema, classifyIntakePhotosStartedSchema,
} from '../../../contracts/ai-gateway/classify-intake-photos-api.schema.js'
import { isProjectFirebaseStorageUrl } from '../../utils/firebase-storage-url.js'
import { callAiGatewayEndpoint } from '../ai-gateway.client.js'
import { AiGatewayError } from '../ai-gateway.errors.js'

const FIRST_POLL_MS = 25_000
const POLL_INTERVAL_MS = 5_000
const MAX_RUN_MS = 600_000

type Input = z.input<typeof classifyIntakePhotosInputSchema>
type EndpointOptions = Pick<Parameters<typeof callAiGatewayEndpoint>[0], 'baseUrl' | 'getToken' | 'fetchImpl'>

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason)
      return
    }
    const abort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, ms)
    signal.addEventListener('abort', abort, { once: true })
  })
}

export async function classifyIntakePhotos(options: EndpointOptions & {
  input: Input
  projectId: string
  signal?: AbortSignal
  firstPollMs?: number
  pollIntervalMs?: number
  maxRunMs?: number
}) {
  const { baseUrl, getToken, fetchImpl, firstPollMs = FIRST_POLL_MS, pollIntervalMs = POLL_INTERVAL_MS, maxRunMs = MAX_RUN_MS } = options
  const input = classifyIntakePhotosInputSchema.safeParse(options.input)
  if (!input.success || input.data.garments.some(garment => !isProjectFirebaseStorageUrl(garment.imageUrl, options.projectId))) {
    throw new AiGatewayError('INVALID_INPUT', 'Invalid intake garments')
  }
  const deadline = AbortSignal.timeout(maxRunMs)
  const signal = options.signal ? AbortSignal.any([deadline, options.signal]) : deadline
  const endpoint = { baseUrl, getToken, fetchImpl, signal }
  try {
    const started = classifyIntakePhotosStartedSchema.safeParse(await callAiGatewayEndpoint({
      ...endpoint, method: 'POST', path: '/tasks/classify-intake-photos', body: { input: input.data },
    }))
    if (!started.success) throw new AiGatewayError('INVALID_RESPONSE', 'AI gateway did not return a run ID')
    const path = `/tasks/runs/${encodeURIComponent(started.data.runId)}`
    for (let attempt = 0; ; attempt++) {
      await delay(attempt === 0 ? firstPollMs : pollIntervalMs, signal)
      const run = classifyIntakePhotosRunSchema.safeParse(await callAiGatewayEndpoint({ ...endpoint, method: 'GET', path }))
      if (!run.success) throw new AiGatewayError('INVALID_RESPONSE', 'AI gateway returned an invalid intake run')
      if (run.data.status === 'done') return run.data.results
      if (run.data.status === 'failed') throw new AiGatewayError('CODEX_FAILED', 'AI could not analyse the photos')
    }
  } catch (error) {
    if (deadline.aborted) throw new AiGatewayError('CLIENT_TIMEOUT', 'AI intake analysis timed out')
    if (options.signal?.aborted) throw new AiGatewayError('ABORTED', 'AI intake analysis cancelled')
    throw error
  }
}
