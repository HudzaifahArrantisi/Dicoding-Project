import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
} from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { InstallApp } from '@/components/install-app'
import { MitraButton } from '@/components/mitra/ui'

export const Route = createFileRoute('/login')({ component: LoginPage })

const DEMO_ACCOUNTS = [
  { label: 'Admin Pusat', initials: 'AP', username: 'admin@daisuki.test', password: 'password123' },
  { label: 'Kopken jeruk', initials: 'KJ', username: 'mitra1', password: 'password123' },
  { label: 'Hotel Aruna', initials: 'HA', username: 'mitra2', password: 'password123' },
] as const

function LoginPage() {
  const { user, login, isLoading } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [pendingAction, setPendingAction] = useState<'form' | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isLoading && user) {
      void navigate({ to: user.role === 'admin' ? '/admin' : user.role === 'mitra' ? '/mitra' : '/analysis' })
    }
  }, [isLoading, navigate, user])

  async function finishLogin(result: Awaited<ReturnType<typeof login>>) {
    if (!result.success || !result.role) {
      const msg = result.error?.trim()
      const displayMessage =
        msg && msg !== '[object Object]'
          ? msg
          : 'Email atau password salah'
      setError(displayMessage)
      return
    }

    await navigate({ to: result.role === 'admin' ? '/admin' : result.role === 'mitra' ? '/mitra' : '/analysis' })
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setPendingAction('form')
    await finishLogin(await login(email.trim(), password))
    setPendingAction(null)
  }

  if (isLoading) {
    return (
      <main className="mitra-login-page grid min-h-dvh place-items-center px-6">
        <div
          className="flex items-center gap-3 text-sm text-[var(--mitra-ink-muted)]"
          role="status"
        >
          <Loader2 className="size-5 animate-spin text-[var(--mitra-brand)]" aria-hidden="true" />
          Memeriksa sesi login...
        </div>
      </main>
    )
  }

  return (
    <main className="mitra-login-page flex min-h-dvh flex-col overflow-x-hidden lg:grid lg:place-items-center lg:px-6 lg:py-8">
      <section className="mitra-fade-up flex min-h-dvh w-full flex-col lg:grid lg:min-h-[600px] lg:max-w-[1040px] lg:grid-cols-[0.45fr_0.55fr] lg:overflow-hidden lg:rounded-[var(--mitra-radius-panel)] lg:border lg:border-[var(--mitra-line)] lg:bg-[var(--mitra-surface)] lg:shadow-[var(--mitra-shadow-float)]">
        {/* Panel Brand (Atas di Mobile, Kiri di Desktop) */}
        <div className="mitra-login-brand-panel relative isolate flex min-h-[232px] flex-col justify-between overflow-hidden px-6 pb-12 pt-6 text-white sm:min-h-[250px] sm:px-10 sm:pb-14 sm:pt-8 lg:min-h-0 lg:p-12">
          {/* Aksen Lingkaran Dekoratif Halus */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-14 -z-10 size-52 rounded-full bg-white/[0.08] lg:size-64"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -left-16 bottom-6 -z-10 size-44 rounded-full bg-white/[0.06] lg:size-56"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-20 right-24 -z-10 hidden size-28 rounded-full bg-white/[0.09] lg:block"
          />

          {/* Logo */}
          <div className="relative z-10 flex items-center gap-2.5">
            <span className="font-display text-xl font-bold tracking-tight text-white">
              Daisuki
            </span>
            <span className="rounded-[var(--mitra-radius-pill)] border border-white/30 px-2.5 py-0.5 text-xs font-semibold text-white/95">
              Inventory
            </span>
          </div>

          {/* Tagline */}
          <div className="relative z-10 mt-6 max-w-[85%] pr-[124px] sm:pr-[140px] lg:mb-40 lg:mt-10 lg:pr-0">
            <h1 className="font-display text-[24px] font-bold leading-[1.15] tracking-tight text-white sm:text-[26px] lg:text-[36px] lg:leading-[1.1] xl:text-[38px]">
              Stok cabang dan restock, lebih mudah diikuti.
            </h1>
          </div>

          {/* Maskot Utuh di Kanan-Bawah */}
          <img
            src="/icons/logo.jpg"
            alt=""
            aria-hidden="true"
            className="mitra-login-float pointer-events-none absolute bottom-8 right-4 z-0 size-[112px] rounded-[var(--mitra-radius-card)] object-contain opacity-100 drop-shadow-[0_14px_24px_rgba(27,27,47,0.28)] sm:bottom-9 sm:right-8 sm:size-[124px] lg:bottom-6 lg:right-6 lg:size-[220px] xl:size-[240px]"
          />
        </div>

        {/* Panel Form (Sheet Putih Overlap di Mobile, Kanan di Desktop) */}
        <div className="relative z-10 -mt-6 flex flex-1 flex-col justify-center rounded-t-[var(--mitra-radius-panel)] bg-[var(--mitra-surface)] px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-7 shadow-[var(--mitra-shadow-card)] sm:px-10 sm:pt-9 lg:mt-0 lg:rounded-none lg:p-12 lg:shadow-none">
          <div className="mx-auto w-full max-w-[380px]">
            {/* Header Judul + Panduan */}
            <div className="mitra-fade-up mitra-stagger-1">
              <h2 className="font-display text-[32px] font-bold leading-tight tracking-tight text-[var(--mitra-ink)]">
                Masuk
              </h2>
              <Link
                to="/"
                search={{ tour: true }}
                className="mt-1.5 inline-flex min-h-11 items-center gap-1.5 rounded-lg text-sm font-medium text-[var(--mitra-ink-muted)] transition-colors hover:text-[var(--mitra-brand)] hover:underline underline-offset-4"
              >
                <span>Lihat Panduan Sistem</span>
                <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            </div>

            <form className="mt-5 space-y-5" onSubmit={handleSubmit}>
              {/* Akun Demo Cepat */}
              <div className="mitra-fade-up mitra-stagger-2">
                <p className="mitra-eyebrow mb-2.5">
                  akun demo cepat
                </p>
                <div className="mitra-no-scrollbar -mx-1 flex flex-nowrap gap-2 overflow-x-auto px-1 py-0.5 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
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
                        }}
                        aria-pressed={isSelected}
                        className={`mitra-press inline-flex min-h-11 shrink-0 items-center gap-2 rounded-[var(--mitra-radius-pill)] border px-3 py-1.5 text-[13px] font-semibold transition-all cursor-pointer hover:-translate-y-px hover:border-[var(--mitra-brand)] ${
                          isSelected
                            ? 'border-[var(--mitra-brand)] bg-[var(--mitra-brand-soft)] text-[var(--mitra-brand-deep)]'
                            : 'border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] text-[var(--mitra-ink)]'
                        }`}
                      >
                        <span
                          className="grid size-5 shrink-0 place-items-center rounded-full bg-[var(--mitra-brand-soft)] text-[10px] font-bold text-[var(--mitra-brand)]"
                          aria-hidden="true"
                        >
                          {account.initials}
                        </span>
                        <span className="whitespace-nowrap">{account.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="border-t border-[var(--mitra-line)]" aria-hidden="true" />

              {/* Input Email */}
              <div className="mitra-fade-up mitra-stagger-3">
                <label
                  htmlFor="email"
                  className="mb-1.5 block text-[13px] font-semibold text-[var(--mitra-ink)]"
                >
                  Email kalian
                </label>
                <div className="group relative">
                  <Mail
                    className={`pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 transition-colors ${
                      error
                        ? 'text-[var(--mitra-brand)]'
                        : 'text-[var(--mitra-ink-muted)] group-focus-within:text-[var(--mitra-brand)]'
                    }`}
                    aria-hidden="true"
                  />
                  <input
                    id="email"
                    type="text"
                    autoComplete="username"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="Email"
                    className={`mitra-login-input h-12 w-full rounded-[var(--mitra-radius-input)] border-[1.5px] bg-[var(--mitra-surface)] pl-11 pr-4 text-base text-[var(--mitra-ink)] placeholder:text-[var(--mitra-ink-muted)]/70 sm:text-sm ${
                      error
                        ? 'border-[var(--mitra-brand)]'
                        : 'border-[var(--mitra-line)]'
                    }`}
                    required
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? 'login-error' : undefined}
                  />
                </div>
              </div>

              {/* Input Kata Sandi */}
              <div className="mitra-fade-up mitra-stagger-4">
                <label
                  htmlFor="password"
                  className="mb-1.5 block text-[13px] font-semibold text-[var(--mitra-ink)]"
                >
                  Kata sandi
                </label>
                <div className="group relative">
                  <Lock
                    className={`pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 transition-colors ${
                      error
                        ? 'text-[var(--mitra-brand)]'
                        : 'text-[var(--mitra-ink-muted)] group-focus-within:text-[var(--mitra-brand)]'
                    }`}
                    aria-hidden="true"
                  />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Masukkan kata sandi"
                    className={`mitra-login-input h-12 w-full rounded-[var(--mitra-radius-input)] border-[1.5px] bg-[var(--mitra-surface)] pl-11 pr-12 text-base text-[var(--mitra-ink)] placeholder:text-[var(--mitra-ink-muted)]/70 sm:text-sm ${
                      error
                        ? 'border-[var(--mitra-brand)]'
                        : 'border-[var(--mitra-line)]'
                    }`}
                    required
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? 'login-error' : undefined}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full text-[var(--mitra-ink-muted)] transition-colors hover:bg-[var(--mitra-surface-2)] hover:text-[var(--mitra-ink)] cursor-pointer"
                    aria-label={
                      showPassword
                        ? 'Sembunyikan kata sandi'
                        : 'Tampilkan kata sandi'
                    }
                    aria-pressed={showPassword}
                  >
                    {showPassword ? (
                      <EyeOff className="size-[18px]" aria-hidden="true" />
                    ) : (
                      <Eye className="size-[18px]" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {error ? (
                <p
                  id="login-error"
                  role="alert"
                  className="flex items-center gap-2 rounded-[var(--mitra-radius-input)] border border-[var(--mitra-brand)]/25 bg-[var(--mitra-brand-soft)] px-3.5 py-2.5 text-xs font-medium leading-5 text-[var(--mitra-brand-deep)]"
                >
                  <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </p>
              ) : null}

              <div className="mitra-fade-up mitra-stagger-5">
                <MitraButton
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={pendingAction !== null}
                  className="group w-full"
                >
                  {pendingAction === 'form' ? (
                    <>
                      <Loader2
                        className="size-4 animate-spin"
                        aria-hidden="true"
                      />
                      <span>Sedang masuk...</span>
                    </>
                  ) : (
                    <>
                      <span>Masuk</span>
                      <ArrowRight
                        className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </>
                  )}
                </MitraButton>
              </div>
            </form>

            <InstallApp />
          </div>
        </div>
      </section>
    </main>
  )
}
