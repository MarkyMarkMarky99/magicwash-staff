import type { IntakeAiGarment, IntakeAiResult } from '@/features/orders/utils/order-intake-ai'

const MOCK_DELAY_MS = 4000

// Temporary mock: waits, then leaves every garment Uncategorized until the MagicwashAI task is connected.
export async function classifyIntakeGarments(garments: readonly IntakeAiGarment[]): Promise<IntakeAiResult[]> {
  await new Promise((resolve) => setTimeout(resolve, MOCK_DELAY_MS))
  return garments.map((garment) => ({ tag: garment.tag, itemId: null }))
}
