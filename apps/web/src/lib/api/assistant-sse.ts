export type AssistantStreamStatus = {
  stage: string
  label?: string
}

export async function readAssistantSse<T>(
  response: Response,
  onStatus?: (status: AssistantStreamStatus) => void,
): Promise<T> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Respons chatbot kosong')
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      buffer += decoder.decode(chunk.value, { stream: true })
      let boundary = buffer.indexOf('\n\n')
      while (boundary >= 0) {
        const block = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        const lines = block.split('\n')
        const eventLine = lines.find((part) => part.startsWith('event: '))
        const dataLine = lines.find((part) => part.startsWith('data: '))
        if (dataLine) {
          const eventName = eventLine?.slice(7).trim()
          const parsed = JSON.parse(dataLine.slice(6)) as unknown
          if (eventName === 'status') {
            onStatus?.(parsed as AssistantStreamStatus)
          } else if (eventName === 'error') {
            const errMsg =
              typeof (parsed as { error?: unknown }).error === 'string'
                ? (parsed as { error: string }).error
                : 'Terjadi kesalahan saat memproses permintaan AI.'
            throw new Error(errMsg)
          } else {
            return parsed as T
          }
        }
        boundary = buffer.indexOf('\n\n')
      }
    }
  } finally {
    reader.releaseLock()
  }
  throw new Error('Respons chatbot tidak lengkap')
}
