/**
 * In-memory view state cache (scroll, filter ringan, sesi terakhir per tab)
 * serta pelacak object URL (blob:) agar semuanya dibersihkan tuntas saat logout.
 */

const viewStateMap = new Map<string, unknown>()
const trackedObjectUrls = new Set<string>()

export function getViewState<T>(key: string): T | undefined {
  return viewStateMap.get(key) as T | undefined
}

export function setViewState<T>(key: string, value: T): void {
  viewStateMap.set(key, value)
}

export function deleteViewState(key: string): void {
  viewStateMap.delete(key)
}

export function clearViewStateCache(): void {
  viewStateMap.clear()
}

export function getViewStateSize(): number {
  return viewStateMap.size
}

export function trackObjectUrl(url: string): string {
  if (url.startsWith('blob:')) {
    trackedObjectUrls.add(url)
  }
  return url
}

export function revokeTrackedObjectUrls(): number {
  let count = 0
  for (const url of trackedObjectUrls) {
    try {
      URL.revokeObjectURL(url)
      count += 1
    } catch {
      // Abaikan jika browser sudah melepas blob URL
    }
  }
  trackedObjectUrls.clear()
  return count
}
