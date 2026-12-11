import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
} from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { setViewState } from '@/lib/cache/view-state-cache'
import { InstallApp } from '@/components/install-app'
import { SkeletonLoginCard } from '@/components/ui-app'

export const Route = createFileRoute('/login')({ component: LoginPage })

const DEMO_ACCOUNTS = [
  { label: 'Admin Pusat', initials: 'AP', username: 'admin@daisuki.test', password: 'password123' },
  { label: 'Cijeruk', initials: 'CJ', username: 'mitra1', password: 'password123' },
  { label: 'Hotel Aruna', initials: 'HA', username: 'mitra2', password: 'password123' },
] as const

const MITRA_LAST_LOGIN_KEY = 'daisuki_mitra_last_login'

interface SavedMitraLogin {
  email: string
  password: string
  label: string
  savedAt: string
}

function readSavedMitraLogin(): SavedMitraLogin | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(MITRA_LAST_LOGIN_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SavedMitraLogin>
    if (typeof parsed.email === 'string' && typeof parsed.password === 'string' && parsed.email.trim()) {
      return {
        email: parsed.email,
        password: parsed.password,
        label: typeof parsed.label === 'string' && parsed.label.trim() ? parsed.label : parsed.email,
        savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
      }
    }
    return null
  } catch {
    return null
  }
}

function writeSavedMitraLogin(entry: SavedMitraLogin | null): void {
  if (typeof window === 'undefined') return
  try {
    if (!entry) {
      window.localStorage.removeItem(MITRA_LAST_LOGIN_KEY)
    } else {
      window.localStorage.setItem(MITRA_LAST_LOGIN_KEY, JSON.stringify(entry))
    }
  } catch {
    // Abaikan jika storage diblokir browser
  }
}

function LoginPage() {
  const { user, login, isLoading } = useAuth()
  const navigate = useNavigate()
  const emailInputRef = useRef<HTMLInputElement>(null)
  const [rememberMitra, setRememberMitra] = useState(true)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [pendingAction, setPendingAction] = useState<'form' | 'success' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [errorShakeKey, setErrorShakeKey] = useState(0)
  const [autofillPulseKey, setAutofillPulseKey] = useState(0)

  // Muat last login Mitra dari perangkat agar email & password langsung menempel
  useEffect(() => {
    const stored = readSavedMitraLogin()
    if (!stored) return
    setEmail((current) => (current ? current : stored.email))
    setPassword((current) => (current ? current : stored.password))
  }, [])

  useEffect(() => {
    if (!isLoading && user) {
      void navigate({
        to:
          user.role === 'admin'
            ? '/admin'
            : user.role === 'mitra'
              ? '/mitra'
              : '/analysis',
      })
    }
  }, [isLoading, navigate, user])

  // Auto-focus email di desktop saja agar keyboard mobile tidak langsung muncul
  useEffect(() => {
    if (isLoading || user) return
    if (typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches) {
      emailInputRef.current?.focus()
    }
  }, [isLoading, user])

  async function finishLogin(
    result: Awaited<ReturnType<typeof login>>,
    submittedEmail: string,
    submittedPassword: string,
  ) {
    if (!result.success || !result.role) {
      const msg = result.error?.trim()
      const displayMessage =
        msg && msg !== '[object Object]'
          ? msg
          : 'Email atau password salah'
      setError(displayMessage)
      setErrorShakeKey((k) => k + 1)
      setPendingAction(null)
      emailInputRef.current?.focus()
      return
    }

    if (result.role === 'mitra') {
      setViewState('mitra_login_entrance', Date.now())
      if (rememberMitra) {
        const nextSaved: SavedMitraLogin = {
          email: submittedEmail,
          password: submittedPassword,
          label: result.user?.partner_name || result.user?.full_name || submittedEmail,
          savedAt: new Date().toISOString(),
        }
        writeSavedMitraLogin(nextSaved)
      } else {
        writeSavedMitraLogin(null)
      }
    }

    setPendingAction('success')
    await new Promise((resolve) => setTimeout(resolve, 260))
    await navigate({
      to:
        result.role === 'admin'
          ? '/admin'
          : result.role === 'mitra'
            ? '/mitra'
            : '/analysis',
    })
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setPendingAction('form')
    const trimmedEmail = email.trim()
    await finishLogin(await login(trimmedEmail, password), trimmedEmail, password)
  }

  if (isLoading) {
    return <SkeletonLoginCard label="Memeriksa sesi login..." />
  }

  return (
    <main className="mitra-login-page flex min-h-dvh flex-col overflow-x-hidden bg-[var(--mitra-surface)] sm:grid sm:place-items-center sm:bg-[var(--mitra-bg-app)] sm:px-6 sm:py-8 lg:px-8 lg:py-10">
      <div
        key={`card-shake-${errorShakeKey}`}
        className={`w-full sm:max-w-[460px] lg:max-w-[960px] ${
          errorShakeKey > 0 && error ? 'login-error-shake' : ''
        }`}
      >
        <section
          className={`login-reveal flex min-h-dvh w-full flex-col sm:min-h-0 sm:overflow-hidden sm:rounded-3xl sm:border sm:border-[var(--mitra-line)] sm:bg-[var(--mitra-surface)] sm:shadow-[0_14px_40px_-20px_rgba(26,26,46,0.14)] lg:grid lg:min-h-[600px] lg:grid-cols-[0.45fr_0.55fr] ${
            pendingAction === 'success' ? 'login-exit-to-mitra' : ''
          }`}
        >
          {/* Panel Brand Kiri (Desktop >=1024px) */}
          <aside className="relative isolate hidden flex-col justify-between overflow-hidden bg-[var(--mitra-brand)] p-10 text-white lg:flex">
            {/* Lingkaran dekoratif halus bergerak pelan (9-10s) */}
            <div
              aria-hidden="true"
              className="login-circle-slow pointer-events-none absolute -right-14 -top-14 -z-10 size-56 rounded-full bg-white/[0.07]"
            />
            <div
              aria-hidden="true"
              className="login-circle-slow-alt pointer-events-none absolute -bottom-16 -left-16 -z-10 size-52 rounded-full bg-white/[0.06]"
            />

            {/* Logo */}
            <div className="flex items-center gap-2.5">
              <span className="text-[20px] font-bold tracking-[-0.02em] text-white">
                Daisuki
              </span>
              <span className="rounded-full border border-white/30 px-2.5 py-0.5 text-[12px] font-semibold text-white">
                Inventory
              </span>
            </div>

            {/* Tagline di atas, ruang jelas sebelum maskot */}
            <div className="mt-8 space-y-3">
              <h1 className="text-[32px] leading-[1.15] font-bold tracking-[-0.025em] text-white">
                Stok cabang dan restock, lebih mudah diikuti.
              </h1>
              <p className="text-[14px] leading-[1.55] text-white/85">
                Pantau stok harian cabang, gudang pusat, dan persetujuan dalam satu sistem.
              </p>
            </div>

            {/* Maskot di area bawah tersendiri (tidak menimpa tagline) */}
            <div className="mt-6 flex items-end justify-center pt-2">
              <img
                src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                alt="Maskot Daisuki Inventory"
                className="mitra-login-float size-[188px] object-contain"
              />
            </div>
          </aside>

          {/* Header Brand Ringkas Tablet (640px - 1023px) */}
          <div className="relative isolate hidden items-center justify-between gap-4 overflow-hidden bg-[var(--mitra-brand)] px-7 py-5 text-white sm:flex lg:hidden">
            <div
              aria-hidden="true"
              className="login-circle-slow pointer-events-none absolute -right-10 -top-12 -z-10 size-36 rounded-full bg-white/[0.08]"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[17px] font-bold tracking-[-0.02em] text-white">
                  Daisuki
                </span>
                <span className="rounded-full border border-white/30 px-2 py-0.5 text-[11px] font-semibold text-white">
                  Inventory
                </span>
              </div>
              <p className="mt-1 truncate text-[13px] text-white/90">
                Stok cabang dan restock, lebih mudah diikuti.
              </p>
            </div>
            <img
              src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
              alt=""
              aria-hidden="true"
              className="mitra-login-float size-14 shrink-0 object-contain"
            />
          </div>

          {/* Header Brand Mobile (<640px): Ujung lingkaran menyapu kanan ke kiri dengan logo & teks di tengah */}
          <div className="login-reveal relative isolate overflow-hidden pb-11 pt-[max(2rem,calc(env(safe-area-inset-top)+1.25rem))] sm:hidden">
            {/* Lapisan kurva lingkaran utama & aksen lembut yang menyapu dari kanan ke kiri */}
            <svg
              aria-hidden="true"
              viewBox="0 0 400 144"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 -z-10 h-full w-full"
            >
              {/* Bayangan lengkung tipis hangat di bawah kurva utama */}
              <path
                d="M0,0 H400 V126 C295,148 150,136 0,98 Z"
                fill="#fdeeec"
              />
              {/* Kurva ujung lingkaran utama (menyapu dari kanan ke kiri) */}
              <path
                d="M0,0 H400 V114 C290,140 148,128 0,88 Z"
                fill="var(--mitra-brand)"
              />
              {/* Aksen sapuan lingkaran halus di kanan atas */}
              <path
                d="M155,0 H400 V92 C312,102 225,74 155,0 Z"
                fill="rgba(255,255,255,0.09)"
              />
            </svg>

            {/* Ikon Daisuki & tulisan Daisuki Inventory tepat di tengah */}
            <div className="relative z-10 flex items-center justify-center gap-3 px-5">
              <div className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-white p-1.5 shadow-[0_6px_18px_-6px_rgba(26,26,46,0.28)]">
                <img
                  src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                  alt=""
                  aria-hidden="true"
                  className="size-full object-contain"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[20px] font-bold tracking-[-0.02em] text-white">
                  Daisuki
                </span>
                <span className="rounded-full border border-white/35 bg-white/15 px-2.5 py-0.5 text-[11.5px] font-semibold text-white">
                  Inventory
                </span>
              </div>
            </div>
          </div>

          {/* Panel Form (Full-width tanpa border card di <640px, di dalam card di >=640px) */}
          <div className="flex flex-1 flex-col justify-start bg-[var(--mitra-surface)] px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 sm:justify-center sm:px-8 sm:py-8 lg:px-11 lg:py-10">
            <div className="mx-auto w-full max-w-[392px]">
              {/* 1. Judul + Subteks 1 baris + Lihat Panduan Sistem */}
              <div className="login-reveal login-delay-1">
                <h2 className="text-[26px] leading-[32px] font-bold tracking-[-0.02em] text-[var(--mitra-ink)] sm:text-[28px]">
                  Masuk
                </h2>
                <p className="mt-1 text-[14px] leading-[20px] text-[var(--mitra-ink-muted)]">
                  Gunakan akun Admin pusat atau Mitra cabang Anda.
                </p>
                <Link
                  to="/"
                  search={{ tour: true }}
                  className="mt-2 inline-flex min-h-10 items-center gap-1 text-[13px] font-medium text-[var(--mitra-ink-muted)] transition-colors duration-200 hover:text-[var(--mitra-brand)]"
                >
                  <span>Lihat Panduan Sistem</span>
                  <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
                </Link>
              </div>

              <form className="mt-5 space-y-4" onSubmit={handleSubmit}>
                {/* 2. Akun Demo Cepat (monokrom bersih agar fokus tetap pada tombol Masuk) */}
                <div className="login-reveal login-delay-2">
                  <p className="mb-1.5 text-[11.5px] font-medium text-[var(--mitra-ink-muted)]">
                    Akun demo
                  </p>
                  <div className="mitra-no-scrollbar -mx-1 flex flex-nowrap gap-1.5 overflow-x-auto px-1 py-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
                    {DEMO_ACCOUNTS.map((account) => {
                      const isSelected = email.trim() === account.username
                      return (
                        <button
                          key={account.username}
                          type="button"
                          onClick={() => {
                            setEmail(account.username)
                            setPassword(account.password)
                            setError(null)
                            setAutofillPulseKey((k) => k + 1)
                          }}
                          aria-pressed={isSelected}
                          className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center rounded-full border px-3 py-1 text-[12px] font-medium transition-colors duration-150 ${
                            isSelected
                              ? 'border-[var(--mitra-ink)] bg-[var(--mitra-ink)] text-white'
                              : 'border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-[var(--mitra-ink-muted)] hover:border-[var(--mitra-ink)]/30 hover:text-[var(--mitra-ink)]'
                          }`}
                        >
                          <span className="whitespace-nowrap">{account.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* 3. Email */}
                <div className="login-reveal login-delay-3">
                  <label
                    htmlFor="email"
                    className="mb-1.5 block text-[13px] font-medium text-[var(--mitra-ink)]"
                  >
                    Email atau username
                  </label>
                  <div className="group relative">
                    <Mail
                      className={`login-field-icon pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 ${
                        error
                          ? 'text-[var(--mitra-brand-deep)]'
                          : 'text-[var(--mitra-ink-muted)] group-focus-within:text-[var(--mitra-brand)]'
                      }`}
                      aria-hidden="true"
                    />
                    <input
                      ref={emailInputRef}
                      key={`email-input-${autofillPulseKey}`}
                      id="email"
                      name="email"
                      type="text"
                      inputMode="email"
                      autoComplete="email"
                      value={email}
                      onChange={(event) => {
                        setEmail(event.target.value)
                        if (error) setError(null)
                      }}
                      placeholder="nama@daisuki.test"
                      className={`mitra-login-input h-12 w-full rounded-[12px] border bg-[var(--mitra-surface)] pl-11 pr-4 text-[16px] text-[var(--mitra-ink)] placeholder:text-[var(--mitra-ink-muted)]/60 sm:text-[14px] ${
                        autofillPulseKey > 0 ? 'login-input-flash' : ''
                      } ${
                        error
                          ? 'border-[var(--mitra-brand-deep)]'
                          : 'border-[var(--mitra-line)]'
                      }`}
                      required
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? 'login-error' : undefined}
                    />
                  </div>
                </div>

                {/* 4. Kata Sandi */}
                <div className="login-reveal login-delay-4">
                  <label
                    htmlFor="password"
                    className="mb-1.5 block text-[13px] font-medium text-[var(--mitra-ink)]"
                  >
                    Kata sandi
                  </label>
                  <div className="group relative">
                    <Lock
                      className={`login-field-icon pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 ${
                        error
                          ? 'text-[var(--mitra-brand-deep)]'
                          : 'text-[var(--mitra-ink-muted)] group-focus-within:text-[var(--mitra-brand)]'
                      }`}
                      aria-hidden="true"
                    />
                    <input
                      key={`password-input-${autofillPulseKey}`}
                      id="password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value)
                        if (error) setError(null)
                      }}
                      placeholder="Masukkan kata sandi"
                      className={`mitra-login-input h-12 w-full rounded-[12px] border bg-[var(--mitra-surface)] pl-11 pr-12 text-[16px] text-[var(--mitra-ink)] placeholder:text-[var(--mitra-ink-muted)]/60 sm:text-[14px] ${
                        autofillPulseKey > 0 ? 'login-input-flash' : ''
                      } ${
                        error
                          ? 'border-[var(--mitra-brand-deep)]'
                          : 'border-[var(--mitra-line)]'
                      }`}
                      required
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? 'login-error' : undefined}
                    />
                    {/* Toggle mata dengan cross-fade icon */}
                    <button
                      type="button"
                      onClick={() => setShowPassword((current) => !current)}
                      className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-[10px] text-[var(--mitra-ink-muted)] transition-colors duration-200 hover:bg-[var(--mitra-surface-2)] hover:text-[var(--mitra-ink)] active:scale-95"
                      aria-label={
                        showPassword
                          ? 'Sembunyikan kata sandi'
                          : 'Tampilkan kata sandi'
                      }
                      aria-pressed={showPassword}
                    >
                      <span className="relative grid size-[18px] place-items-center">
                        <Eye
                          className={`absolute size-[18px] transition-all duration-200 ${
                            showPassword
                              ? 'scale-75 opacity-0'
                              : 'scale-100 opacity-100'
                          }`}
                          aria-hidden="true"
                        />
                        <EyeOff
                          className={`absolute size-[18px] transition-all duration-200 ${
                            showPassword
                              ? 'scale-100 opacity-100'
                              : 'scale-75 opacity-0'
                          }`}
                          aria-hidden="true"
                        />
                      </span>
                    </button>
                  </div>
                </div>

                {/* 4b. Ingat akun Mitra di perangkat ini */}
                <label className="login-reveal login-delay-4 flex cursor-pointer items-center gap-2.5 select-none">
                  <input
                    type="checkbox"
                    checked={rememberMitra}
                    onChange={(event) => {
                      const next = event.target.checked
                      setRememberMitra(next)
                      if (!next) {
                        writeSavedMitraLogin(null)
                      }
                    }}
                    className="size-4 cursor-pointer rounded border-[var(--mitra-line)] accent-[var(--mitra-brand)]"
                  />
                  <span className="text-[12.5px] font-medium text-[var(--mitra-ink-muted)]">
                    Simpan akun Mitra terakhir di perangkat ini
                  </span>
                </label>

                {/* Pesan Error (aria-live polite + slide-down fade) */}
                <div aria-live="polite">
                  {error ? (
                    <p
                      key={errorShakeKey}
                      id="login-error"
                      role="alert"
                      className="login-error-reveal flex items-center gap-2 rounded-[12px] border border-[var(--mitra-brand-deep)]/25 bg-[#fdecec] px-3.5 py-2.5 text-[12px] leading-5 font-medium text-[var(--mitra-brand-deep)]"
                    >
                      <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                      <span>{error}</span>
                    </p>
                  ) : null}
                </div>

                {/* 5. Tombol Masuk */}
                <div className="login-reveal login-delay-5 pt-1">
                  <button
                    key={`submit-shake-${errorShakeKey}`}
                    type="submit"
                    disabled={pendingAction !== null}
                    aria-busy={pendingAction === 'form'}
                    className={`login-submit-btn group inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] px-5 text-[14px] font-semibold text-white focus-visible:ring-2 focus-visible:ring-[var(--mitra-brand)] focus-visible:ring-offset-2 disabled:cursor-wait ${
                      pendingAction === 'success'
                        ? 'bg-[#12805c]'
                        : 'bg-[var(--mitra-brand)] disabled:opacity-75'
                    } ${errorShakeKey > 0 && error ? 'login-error-shake' : ''}`}
                  >
                    {pendingAction === 'form' ? (
                      <>
                        <Loader2
                          className="size-4 animate-spin"
                          aria-hidden="true"
                        />
                        <span>Memproses…</span>
                      </>
                    ) : pendingAction === 'success' ? (
                      <>
                        <Check className="size-4" strokeWidth={2.75} aria-hidden="true" />
                        <span>Berhasil masuk</span>
                      </>
                    ) : (
                      <>
                        <span>Masuk</span>
                        <ArrowRight
                          className="size-4 transition-transform duration-200 ease-out group-hover:translate-x-1"
                          aria-hidden="true"
                        />
                      </>
                    )}
                  </button>
                </div>
              </form>

              {/* 6. Divider + Instal aplikasi PWA */}
              <div className="login-reveal login-delay-6">
                <InstallApp />
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}
