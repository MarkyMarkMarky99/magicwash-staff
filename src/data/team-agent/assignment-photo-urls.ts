import { MAX_ASSIGNMENT_PHOTO_URLS } from '@shared/ai-gateway/tasks/team-agent'
import { fetchAssignmentPhotoSignedUrls, type TeamAgentAssignmentPhotoUrl } from './team-agent.service'

const EXPIRY_MARGIN_MS = 30_000

interface Batch {
  ids: Set<string>
  done: Promise<void>
}

const cache = new Map<string, TeamAgentAssignmentPhotoUrl>()
let openBatch: Batch | null = null

function usable(entry: TeamAgentAssignmentPhotoUrl | undefined): entry is TeamAgentAssignmentPhotoUrl {
  if (!entry) return false
  const expires = Date.parse(entry.expiresAt)
  return Number.isFinite(expires) && expires - Date.now() > EXPIRY_MARGIN_MS
}

async function fetchChunks(ids: string[]): Promise<void> {
  for (let start = 0; start < ids.length; start += MAX_ASSIGNMENT_PHOTO_URLS) {
    for (const entry of await fetchAssignmentPhotoSignedUrls(ids.slice(start, start + MAX_ASSIGNMENT_PHOTO_URLS))) {
      cache.set(entry.id, entry)
    }
  }
}

function enqueue(ids: string[]): Promise<void> {
  if (!openBatch) {
    const batch: Batch = { ids: new Set(), done: Promise.resolve() }
    batch.done = new Promise<void>(resolve => setTimeout(resolve, 0)).then(() => {
      if (openBatch === batch) openBatch = null
      return fetchChunks([...batch.ids])
    })
    openBatch = batch
  }
  for (const id of ids) openBatch.ids.add(id)
  return openBatch.done
}

export async function resolveAssignmentPhotoUrls(ids: string[], force = false): Promise<TeamAgentAssignmentPhotoUrl[]> {
  const unique = [...new Set(ids)]
  const wanted = force ? unique : unique.filter(id => !usable(cache.get(id)))
  if (wanted.length) await enqueue(wanted)
  return unique.flatMap(id => cache.get(id) ?? [])
}
