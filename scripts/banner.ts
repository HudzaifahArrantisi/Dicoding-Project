import { resolve } from 'node:path'

// ANSI color codes & truecolor gradients
const green = '\x1b[1;32m'
const red = '\x1b[1;31m'
const yellow = '\x1b[1;33m'
const magenta = '\x1b[1;35m'
const rose1 = '\x1b[38;2;251;113;133m'
const rose2 = '\x1b[38;2;244;63;94m'
const rose3 = '\x1b[38;2;225;29;72m'
const rose4 = '\x1b[38;2;218;58;106m'
const rose5 = '\x1b[38;2;190;18;60m'
const rose6 = '\x1b[38;2;159;18;57m'

const emerald1 = '\x1b[38;2;74;222;128m'
const emerald2 = '\x1b[38;2;52;211;153m'
const teal1 = '\x1b[38;2;45;212;191m'
const cyan1 = '\x1b[38;2;34;211;238m'
const sky1 = '\x1b[38;2;56;189;248m'
const blue1 = '\x1b[38;2;96;165;250m'

const bold = '\x1b[1m'
const dim = '\x1b[2m'
const reset = '\x1b[0m'

const ANSI_PATTERN = /\x1b\[[0-9;]*[a-zA-Z]/g

function stripAnsi(text: string): string {
  return text
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(ANSI_PATTERN, '')
}

function fitToTerminalWidth(ansiLine: string, maxCols: number): string {
  if (maxCols <= 10 || stripAnsi(ansiLine).length <= maxCols) {
    return ansiLine
  }
  let visibleCount = 0
  let result = ''
  let i = 0
  while (i < ansiLine.length) {
    if (ansiLine[i] === '\x1b') {
      const oscMatch = ansiLine.slice(i).match(/^\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/)
      if (oscMatch) {
        result += oscMatch[0]
        i += oscMatch[0].length
        continue
      }
      const csiMatch = ansiLine.slice(i).match(/^\x1b\[[0-9;]*[a-zA-Z]/)
      if (csiMatch) {
        result += csiMatch[0]
        i += csiMatch[0].length
        continue
      }
    }
    if (visibleCount >= maxCols - 1) {
      result += '…'
      break
    }
    result += ansiLine[i]
    visibleCount += 1
    i += 1
  }
  return `${result}${reset}`
}

const bannerLines = [
  // DAISUKI (Brand Rose Gradient)
  `${rose1}  ██████╗  █████╗ ██╗███████╗██╗   ██╗██╗  ██╗██╗`,
  `${rose2}  ██╔══██╗██╔══██╗██║██╔════╝██║   ██║██║ ██╔╝██║`,
  `${rose3}  ██║  ██║███████║██║███████╗██║   ██║█████╔╝ ██║`,
  `${rose4}  ██║  ██║██╔══██║██║╚════██║██║   ██║██╔═██╗ ██║`,
  `${rose5}  ██████╔╝██║  ██║██║███████║╚██████╔╝██║  ██╗██║`,
  `${rose6}  ╚═════╝ ╚═╝  ╚═╝╚═╝╚══════╝ ╚═════╝ ╚═╝  ╚═╝╚═╝`,
  // SERVER (Emerald to Cyan Gradient)
  `${emerald1}  ███████╗███████╗██████╗ ██╗   ██╗███████╗██████╗ `,
  `${emerald2}  ██╔════╝██╔════╝██╔══██╗██║   ██║██╔════╝██╔══██╗`,
  `${teal1}  ███████╗█████╗  ██████╔╝██║   ██║█████╗  ██████╔╝`,
  `${cyan1}  ╚════██║██╔══╝  ██╔══██╗╚██╗ ██╔╝██╔══╝  ██╔══██╗`,
  `${sky1}  ███████║███████╗██║  ██║ ╚████╔╝ ███████╗██║  ██║`,
  `${blue1}  ╚══════╝╚══════╝╚═╝  ╚═╝  ╚═══╝  ╚══════╝╚═╝  ╚═╝${reset}`,
]

export function printServerBanner(apiOnly = false) {
  console.log()
  console.log(bannerLines.join('\n'))
  console.log()
  console.log(`  ${green}●${reset} ${bold}SERVER STATUS${reset} : ${green}${bold}ONLINE${reset} ${dim}(Development Environment)${reset}`)
  if (!apiOnly) {
    console.log(`  ${cyan1}➜${reset} ${bold}Frontend Web${reset}  : ${cyan1}http://localhost:3000${reset}`)
  }
  console.log(`  ${cyan1}➜${reset} ${bold}Backend API${reset}   : ${cyan1}http://localhost:3001${reset}`)
  if (!apiOnly) {
    console.log(`  ${cyan1}➜${reset} ${bold}System Graph${reset}  : ${cyan1}http://localhost:8787${reset}`)
  }
  console.log(`  ${cyan1}➜${reset} ${bold}Python Model${reset}  : ${cyan1}daisuki.pkl (via API worker)${reset}`)
  console.log(`  ${dim}──────────────────────────────────────────────────────────${reset}\n`)
}

type ServiceName = 'api' | 'web' | 'graph'
type ServiceState = 'booting' | 'online' | 'error'
type ModelState = 'warmup' | 'ready' | 'error'

interface BufferedLine {
  service: ServiceName
  raw: string
  isStderr: boolean
}

const SERVICE_PREFIX: Record<ServiceName, string> = {
  api: `\x1b[48;2;22;163;74m\x1b[97;1m API \x1b[0m`,
  graph: `\x1b[48;2;147;51;234m\x1b[97;1m GRAPH \x1b[0m`,
  web: `\x1b[48;2;2;132;199m\x1b[97;1m WEB \x1b[0m`,
}

function statusBadge(status: number): string {
  if (status >= 500) return `\x1b[48;2;220;38;38m\x1b[97;1m ${status} \x1b[0m`
  if (status >= 400) return `\x1b[48;2;217;119;6m\x1b[97;1m ${status} \x1b[0m`
  if (status >= 300) return `\x1b[48;2;2;132;199m\x1b[97;1m ${status} \x1b[0m`
  if (status >= 200) return `\x1b[48;2;22;163;74m\x1b[97;1m ${status} \x1b[0m`
  return `\x1b[48;2;75;85;99m\x1b[97;1m ${status} \x1b[0m`
}

function decorateHttpStatusBadges(raw: string): string {
  // Ganti warna angka status HTTP (baik polos maupun ber-ANSI) menjadi blok background berwarna sesuai kode 2xx/3xx/4xx/5xx.
  return raw.replace(
    /(\[HTTP\]\s+(?:GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s+\S+)\s+(?:\x1b\[[0-9;]*m|\s)*(\d{3})(?:\x1b\[[0-9;]*m|\s)*(?=\()/gi,
    (_, head: string, code: string) => `${head} ${statusBadge(Number(code))} `,
  ).replace(
    /(\b(?:GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s+\S+)\s+(?:\x1b\[[0-9;]*m|\s)*(\d{3})(?:\x1b\[[0-9;]*m|\s)*(OK|\()/gi,
    (_, head: string, code: string, tail: string) => `${head} ${statusBadge(Number(code))} ${tail}`,
  )
}

function terminateProcessTree(proc: Bun.Subprocess) {
  try {
    if (process.platform === 'win32' && proc.pid) {
      Bun.spawn(['taskkill', '/pid', String(proc.pid), '/T', '/F'], {
        stdout: 'ignore',
        stderr: 'ignore',
      })
    } else {
      proc.kill('SIGTERM')
    }
  } catch {
    try {
      proc.kill()
    } catch {
      // Ignore already exited process
    }
  }
}

async function pumpLines(
  stream: ReadableStream<Uint8Array> | number | null | undefined,
  onLine: (line: string) => void,
) {
  if (!stream || typeof stream === 'number') return
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const parts = buffer.split(/\r?\n/)
    buffer = parts.pop() ?? ''
    for (const part of parts) {
      onLine(part)
    }
  }
  buffer += decoder.decode()
  if (buffer.length > 0) {
    onLine(buffer)
  }
}

function renderProgressBar(percent: number, width = 18): string {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)))
  const filled = Math.round((clamped / 100) * width)
  const empty = Math.max(0, width - filled)
  return `${emerald1}${'█'.repeat(filled)}${dim}${'░'.repeat(empty)}${reset}`
}

function formatDurationShort(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSec / 3600)
  const minutes = Math.floor((totalSec % 3600) / 60)
  const seconds = totalSec % 60
  if (hours > 0) return `${hours}j ${minutes}m`
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, '0')}d`
  return `${(ms / 1000).toFixed(1)}s`
}

async function runDevWithStartupProgressBar() {
  printServerBanner(false)

  const startedAt = Date.now()
  const isTty = Boolean(process.stdout.isTTY)
  const spinnerFrames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
  let frameIndex = 0

  const state: Record<ServiceName, ServiceState> = {
    api: 'booting',
    graph: 'booting',
    web: 'booting',
  }
  let modelState: ModelState = 'warmup'
  let startupFinished = false
  let shuttingDown = false
  let viteReadyCapturedAt: number | null = null
  let viteBannerFinishTimer: ReturnType<typeof setTimeout> | null = null

  const startupBuffer: BufferedLine[] = []
  const viteBannerLines: string[] = []
  const readyNoticeLines: BufferedLine[] = []
  const startupErrorLines: BufferedLine[] = []
  let capturingViteBanner = false
  let lastStageLabel = 'Loading....'

  const rootDir = resolve(import.meta.dir, '..')
  const childEnv = {
    ...process.env,
    FORCE_COLOR: '1',
  }

  const children: Record<ServiceName, Bun.Subprocess> = {
    api: Bun.spawn(['bun', 'run', '--cwd', 'apps/api', 'dev'], {
      cwd: rootDir,
      env: childEnv,
      stdout: 'pipe',
      stderr: 'pipe',
    }),
    web: Bun.spawn(['bun', 'run', 'dev:web'], {
      cwd: rootDir,
      env: childEnv,
      stdout: 'pipe',
      stderr: 'pipe',
    }),
    graph: Bun.spawn(['bun', 'run', '--cwd', 'apps/graph', 'dev'], {
      cwd: rootDir,
      env: childEnv,
      stdout: 'pipe',
      stderr: 'pipe',
    }),
  }

  function computeProgressPercent(): number {
    if (startupFinished) return 100
    if (viteReadyCapturedAt !== null) return 99
    const elapsedSec = (Date.now() - startedAt) / 1000
    const timeCurve = Math.min(72, 72 * (1 - Math.exp(-elapsedSec / 35)))
    const bonus =
      (state.api === 'online' ? 10 : 0) +
      (state.graph === 'online' ? 8 : 0) +
      (state.web === 'online' ? 9 : 0)
    return Math.min(98, Math.max(4, Math.round(6 + timeCurve + bonus)))
  }

  function serviceBadge(label: string, s: ServiceState | ModelState): string {
    if (s === 'online' || s === 'ready') return `${green}${label}:✓${reset}`
    if (s === 'error') return `${red}${label}:✗${reset}`
    return `${yellow}${label}:…${reset}`
  }

  function drawStartupBar() {
    if (startupFinished || shuttingDown) return
    const pct = computeProgressPercent()
    const elapsed = formatDurationShort(Date.now() - startedAt)
    const spinner = spinnerFrames[frameIndex % spinnerFrames.length]
    frameIndex += 1

    const badges = [
      serviceBadge('api', state.api),
      serviceBadge('graph', state.graph),
      serviceBadge('web', state.web),
      serviceBadge('ai', modelState),
    ].join(' ')

    const bar = renderProgressBar(pct)
    const rawLine = `  ${cyan1}${spinner}${reset} [${bar}] ${bold}${String(pct).padStart(3)}%${reset} ${badges} ${dim}| ${lastStageLabel} (${elapsed})${reset}`
    if (isTty) {
      const cols = Math.max(40, (process.stdout.columns ?? 120) - 1)
      process.stdout.write(`\r\x1b[2K${fitToTerminalWidth(rawLine, cols)}`)
    }
  }

  let renderTimer: ReturnType<typeof setInterval> | null = isTty
    ? setInterval(drawStartupBar, 140)
    : null
  let nonTtyLogTimer: ReturnType<typeof setInterval> | null = !isTty
    ? setInterval(() => {
        if (startupFinished || shuttingDown) return
        const elapsed = formatDurationShort(Date.now() - startedAt)
        console.log(
          `  [${computeProgressPercent()}%] api:${state.api} graph:${state.graph} web:${state.web} ai:${modelState} | ${lastStageLabel} (${elapsed})`,
        )
      }, 10_000)
    : null

  function clearAllTimers() {
    if (renderTimer) {
      clearInterval(renderTimer)
      renderTimer = null
    }
    if (nonTtyLogTimer) {
      clearInterval(nonTtyLogTimer)
      nonTtyLogTimer = null
    }
    if (viteBannerFinishTimer) {
      clearTimeout(viteBannerFinishTimer)
      viteBannerFinishTimer = null
    }
  }

  function printLine(service: ServiceName, raw: string, isStderr: boolean) {
    const prefix = SERVICE_PREFIX[service]
    const formatted = decorateHttpStatusBadges(raw)
    if (isStderr) {
      console.error(`${prefix} ${formatted}`)
    } else {
      console.log(`${prefix} ${formatted}`)
    }
  }

  function finishStartup() {
    if (startupFinished || shuttingDown) return
    startupFinished = true
    clearAllTimers()

    const totalElapsed = formatDurationShort(Date.now() - startedAt)
    const fullBar = renderProgressBar(100)
    const badges = [
      serviceBadge('api', state.api),
      serviceBadge('graph', state.graph),
      serviceBadge('web', state.web),
      serviceBadge('ai', modelState),
    ].join(' ')

    const hasError = Object.values(state).some((s) => s === 'error')
    if (isTty) {
      process.stdout.write('\r\x1b[2K')
    }
    if (hasError) {
      console.log(
        `  ${yellow}▲${reset} [${fullBar}] ${yellow}${bold}100%${reset} ${badges} ${dim}| Ada layanan bermasalah (${totalElapsed})${reset}\n`,
      )
    } else {
      console.log(
        `  ${green}✔${reset} [${fullBar}] ${green}${bold}100%${reset} ${badges} ${dim}| Semua layanan siap (${totalElapsed})${reset}\n`,
      )
    }
    for (const item of readyNoticeLines) {
      printLine(item.service, item.raw, item.isStderr)
    }
    for (const item of startupErrorLines) {
      printLine(item.service, item.raw, true)
    }
    for (const line of viteBannerLines) {
      console.log(`${SERVICE_PREFIX.web} ${line}`)
    }
    console.log()
  }

  function isHarmlessStartupStderr(clean: string): boolean {
    if (!clean) return true
    if (/^\$\s+bun\s+run\b/i.test(clean)) return true
    if (/^warn:\s+File\s+.*is not in the project directory/i.test(clean)) return true
    return false
  }

  function isStartupErrorLine(clean: string, isStderr: boolean): boolean {
    if (/EADDRINUSE|Failed to start server|SyntaxError|ReferenceError|TypeError|Unhandled|ERR!|\[API\] Gagal/i.test(clean)) {
      return true
    }
    return isStderr && !isHarmlessStartupStderr(clean) && /^error:/i.test(clean)
  }

  function updateModelStateFromLine(clean: string) {
    if (/\[ASSISTANT MODEL\]\s*(?:Siap|Bridge RAG memuat ulang)/i.test(clean) || /Worker model Python siap/i.test(clean)) {
      modelState = 'ready'
    } else if (
      /\[ASSISTANT MODEL\]\s*(?:Tidak siap|Belum ada artefak)/i.test(clean) ||
      /Pemanasan model belum berhasil|Worker model belum dapat dimulai|Worker model Python berhenti/i.test(clean)
    ) {
      modelState = 'error'
    }
  }

  function handleLine(service: ServiceName, raw: string, isStderr: boolean) {
    const clean = stripAnsi(raw).trim()

    if (startupFinished) {
      // Setelah startup selesai, alirkan seluruh log ke bawah seperti biasa.
      printLine(service, raw, isStderr)
      return
    }

    startupBuffer.push({ service, raw, isStderr })
    if (startupBuffer.length > 400) {
      startupBuffer.shift()
    }

    if (service === 'api') {
      updateModelStateFromLine(clean)
      if (/Daisuki API berjalan di port/i.test(clean) || /listening on/i.test(clean)) {
        state.api = 'online'
        readyNoticeLines.push({ service, raw, isStderr })
        if (state.web !== 'online') lastStageLabel = 'API Ok  · Menunggu Vite...'
      } else if (/^\[ASSISTANT MODEL\]/i.test(clean)) {
        readyNoticeLines.push({ service, raw, isStderr })
        if (modelState === 'ready' && state.web !== 'online') {
          lastStageLabel = 'Model daisuki.pkl siap · Menunggu Vite...'
        }
      } else if (isStartupErrorLine(clean, isStderr)) {
        state.api = 'error'
        startupErrorLines.push({ service, raw, isStderr: true })
        lastStageLabel = 'API gagal dimulai · Periksa log error'
      }
      return
    }

    if (service === 'graph') {
      if (/Ready on http:\/\/.*:8787/i.test(clean) || /Listening on/i.test(clean)) {
        state.graph = 'online'
        readyNoticeLines.push({ service, raw, isStderr })
        if (state.web !== 'online') lastStageLabel = 'Graph siap · Menunggu Vite...'
      }
      return
    }

    if (service === 'web') {
      if (/Generated route tree/i.test(clean)) {
        lastStageLabel = 'Route TanStack siap · Menyusun Vite...'
      } else if (/VITE\s+v[\d.]+\s+ready in\s+\d+\s*ms/i.test(clean)) {
        state.web = 'online'
        capturingViteBanner = true
        viteReadyCapturedAt = Date.now()
        lastStageLabel = 'Vite siap · Memuat URL...'
        viteBannerLines.push(raw)
        if (viteBannerFinishTimer) clearTimeout(viteBannerFinishTimer)
        viteBannerFinishTimer = setTimeout(finishStartup, 700)
        return
      }

      if (capturingViteBanner) {
        if (
          clean === '' ||
          /(?:Local|Network|Debug):\s*https?:\/\//i.test(clean)
        ) {
          viteBannerLines.push(raw)
          if (/Debug:\s*https?:\/\//i.test(clean)) {
            if (viteBannerFinishTimer) clearTimeout(viteBannerFinishTimer)
            viteBannerFinishTimer = setTimeout(finishStartup, 80)
          }
          return
        }
        finishStartup()
        printLine(service, raw, isStderr)
      }
    }
  }

  function shutdownAll(exitCode = 0) {
    if (shuttingDown) return
    shuttingDown = true
    clearAllTimers()
    if (!startupFinished && isTty) {
      process.stdout.write('\r\x1b[2K\n')
    }
    for (const proc of Object.values(children)) {
      terminateProcessTree(proc)
    }
    process.exit(exitCode)
  }

  process.on('SIGINT', () => {
    console.log(`\n${yellow}Menghentikan server pengembangan...${reset}`)
    shutdownAll(0)
  })
  process.on('SIGTERM', () => shutdownAll(0))

  if (!isTty) {
    console.log('  [  4%] Memulai API, Graph, dan Vite dev server...')
  } else {
    drawStartupBar()
  }

  const pumps: Promise<void>[] = []
  for (const service of ['api', 'web', 'graph'] as const) {
    const proc = children[service]
    pumps.push(pumpLines(proc.stdout, (line) => handleLine(service, line, false)))
    pumps.push(pumpLines(proc.stderr, (line) => handleLine(service, line, true)))
    void proc.exited.then((code) => {
      if (shuttingDown) return
      state[service] = 'error'
      if (!startupFinished) {
        clearAllTimers()
        if (isTty) {
          process.stdout.write('\r\x1b[2K\n')
        }
        console.error(`${red}✖ Proses [${service}] berhenti saat startup (kode keluar: ${code}). Log terakhir:${reset}\n`)
        for (const item of startupBuffer.filter((entry) => entry.service === service).slice(-30)) {
          printLine(item.service, item.raw, item.isStderr)
        }
        shutdownAll(code || 1)
      } else if (code !== 0) {
        console.error(`${SERVICE_PREFIX[service]} ${red}berhenti tak terduga (kode ${code})${reset}`)
      }
    })
  }

  await Promise.all(pumps)
}

if (import.meta.main) {
  if (process.argv.includes('--dev')) {
    await runDevWithStartupProgressBar()
  } else {
    printServerBanner(process.argv.includes('--api-only'))
  }
}
