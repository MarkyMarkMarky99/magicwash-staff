import { validGarmentTag } from '@/shared/utils/garment-registration'

export type IntakeTagCheck = { tag: string } | { warning: string, discard: boolean }

export function checkIntakeTag(code: string, draftTags: ReadonlySet<string>): IntakeTagCheck {
  const tag = validGarmentTag(code)
  if (!tag) return { warning: 'Tag ID must be 8 letters or digits', discard: false }
  if (draftTags.has(tag)) return { warning: 'Already in this order', discard: true }
  return { tag }
}
