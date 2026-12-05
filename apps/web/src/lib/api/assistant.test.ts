import { expect, test } from 'bun:test'
import { readAssistantSse } from './assistant-sse'

test('jawaban chat yang lolos guardrail dibaca dari event SSE', async () => {
  const response = new Response('data: {"reply":"Halo","source":"fallback","quickReplies":[],"interactionId":"id","modelAvailable":false}\n\n', {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  })
  const answer = await readAssistantSse<{ reply: string; source: string }>(response)
  expect(answer.reply).toBe('Halo')
  expect(answer.source).toBe('fallback')
})

test('readAssistantSse membaca event status progres sebelum payload final', async () => {
  const stages: Array<{ stage: string; label?: string }> = []
  const response = new Response(
    'event: status\ndata: {"stage":"planning","label":"Menyusun rencana..."}\n\ndata: {"reply":"Selesai","source":"llm","quickReplies":[],"interactionId":"id2","modelAvailable":true}\n\n',
    { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } },
  )
  const answer = await readAssistantSse<{ reply: string; source: string }>(response, (s) => stages.push(s))
  expect(stages).toEqual([{ stage: 'planning', label: 'Menyusun rencana...' }])
  expect(answer.reply).toBe('Selesai')
})
