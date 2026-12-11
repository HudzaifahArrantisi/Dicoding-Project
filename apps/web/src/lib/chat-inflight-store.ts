import type { AssistantStreamStatus } from './api/assistant-sse'

export type ChatScope = 'admin' | 'mitra'

export interface PendingUserMessage {
  id: string
  text: string
  time: string
}

export interface InflightChatStep {
  stage: string
  label: string
  at: number
}

export interface InflightChatEntry {
  scope: ChatScope
  sessionId: string
  userMessage: PendingUserMessage
  statusText: string | null
  steps: InflightChatStep[]
  startedAt: number
}

export type InflightChatEvent<TResult = unknown> =
  | {
      type: 'success'
      scope: ChatScope
      sessionId: string
      userMessage: PendingUserMessage
      result: TResult
    }
  | {
      type: 'error'
      scope: ChatScope
      sessionId: string
      userMessage: PendingUserMessage
      error: unknown
    }

const inflightMap = new Map<string, InflightChatEntry>()
const stateListeners = new Set<() => void>()
const eventListeners = new Set<(event: InflightChatEvent) => void>()

function makeKey(scope: ChatScope, sessionId: string): string {
  return `${scope}:${sessionId}`
}

function notifyStateListeners(): void {
  for (const listener of stateListeners) {
    listener()
  }
}

function notifyEventListeners(event: InflightChatEvent): void {
  for (const listener of eventListeners) {
    listener(event)
  }
}

export function getInflightChat(scope: ChatScope, sessionId: string | null | undefined): InflightChatEntry | null {
  if (!sessionId) return null
  return inflightMap.get(makeKey(scope, sessionId)) ?? null
}

export function getInflightSessionIds(scope: ChatScope): Set<string> {
  const ids = new Set<string>()
  for (const entry of inflightMap.values()) {
    if (entry.scope === scope) {
      ids.add(entry.sessionId)
    }
  }
  return ids
}

export function subscribeInflightChat(listener: () => void): () => void {
  stateListeners.add(listener)
  return () => {
    stateListeners.delete(listener)
  }
}

export function subscribeInflightEvents(listener: (event: InflightChatEvent) => void): () => void {
  eventListeners.add(listener)
  return () => {
    eventListeners.delete(listener)
  }
}

export function resetInflightChatStore(): void {
  inflightMap.clear()
  stateListeners.clear()
  eventListeners.clear()
}

export async function runInflightChat<TResult>(options: {
  scope: ChatScope
  sessionId: string
  userMessage: PendingUserMessage
  execute: (onStatus: (status: AssistantStreamStatus) => void) => Promise<TResult>
}): Promise<TResult> {
  const { scope, sessionId, userMessage, execute } = options
  const key = makeKey(scope, sessionId)

  const entry: InflightChatEntry = {
    scope,
    sessionId,
    userMessage,
    statusText: null,
    steps: [],
    startedAt: Date.now(),
  }

  inflightMap.set(key, entry)
  notifyStateListeners()

  try {
    const result = await execute((status) => {
      const current = inflightMap.get(key)
      if (!current || current.userMessage.id !== userMessage.id) return
      const nextStatus = status.label?.trim() || null
      if (!nextStatus) return
      const lastStep =
        current.steps.length > 0 ? current.steps[current.steps.length - 1] : null
      const nextSteps =
        lastStep && lastStep.label === nextStatus
          ? current.steps
          : [...current.steps, { stage: status.stage, label: nextStatus, at: Date.now() }]
      if (current.statusText !== nextStatus || nextSteps !== current.steps) {
        inflightMap.set(key, {
          ...current,
          statusText: nextStatus,
          steps: nextSteps,
        })
        notifyStateListeners()
      }
    })

    if (inflightMap.get(key)?.userMessage.id === userMessage.id) {
      inflightMap.delete(key)
      notifyStateListeners()
    }
    notifyEventListeners({
      type: 'success',
      scope,
      sessionId,
      userMessage,
      result,
    })
    return result
  } catch (error) {
    if (inflightMap.get(key)?.userMessage.id === userMessage.id) {
      inflightMap.delete(key)
      notifyStateListeners()
    }
    notifyEventListeners({
      type: 'error',
      scope,
      sessionId,
      userMessage,
      error,
    })
    throw error
  }
}
