import { classifyIntakePhotos } from '@shared/ai-gateway/tasks/classify-intake-photos'
import { aiGatewayBaseUrl, aiGatewayToken } from '@/shared/ai-gateway/ai-gateway.config'
import { auth } from '@/firebase'
import type { IntakeAiGarment } from '@/features/orders/utils/order-intake-ai'

export function classifyIntakeGarments(garments: readonly IntakeAiGarment[], signal: AbortSignal) {
  return classifyIntakePhotos({
    baseUrl: aiGatewayBaseUrl() ?? '',
    getToken: aiGatewayToken,
    projectId: auth.app.options.projectId ?? '',
    input: { garments: [...garments] },
    signal,
  })
}
