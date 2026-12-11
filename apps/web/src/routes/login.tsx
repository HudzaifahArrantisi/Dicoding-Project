import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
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
import { InstallApp } from '@/components/install-app'

export const Route = createFileRoute('/login')({ component: LoginPage })

const DEMO_ACCOUNTS = [
  { label: 'Admin Pusat', initials: 'AP', username: 'admin@daisuki.test', password: 'password123' },
  { label: 'Cijeruk', initials: 'KJ', username: 'mitra01-d', password: 'password123' },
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
  const [errorShakeKey, setErrorShakeKey] = useState(0)
  const [autofillPulseKey, setAutofillPulseKey] = useState(0)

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

  async function finishLogin(result: Awaited<ReturnType<typeof login>>) {
    if (!result.success || !result.role) {
      const msg = result.error?.trim()
      const displayMessage =
        msg && msg !== '[object Object]'
          ? msg
          : 'Email atau password salah'
      setError(displayMessage)
      setErrorShakeKey((k) => k + 1)
      return
    }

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
    await finishLogin(await login(email.trim(), password))
    setPendingAction(null)
  }

  if (isLoading) {
    return (
      <main className="mitra-login-page grid min-h-dvh place-items-center px-6">
        <div
          className="flex items-center gap-3 text-sm font-medium text-[#6A6473]"
          role="status"
        >
          <Loader2 className="size-5 animate-spin text-[#D9302A]" aria-hidden="true" />
          Memeriksa sesi login...
        </div>
      </main>
    )
  }

  return (
    <main className="mitra-login-page flex min-h-dvh flex-col justify-between overflow-x-hidden px-4 py-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-8 lg:grid lg:place-items-center lg:px-8 lg:py-10">
      {/* Header Ringkas Mobile (< 1024px) */}
      <header className="login-reveal mx-auto mb-5 flex w-full max-w-[440px] items-center justify-between gap-3 lg:hidden">
        <div className="flex items-center gap-2.5">
          <div className="grid size-9 shrink-0 place-items-center rounded-[12px] border border-[#EBE3DE] bg-white p-1 shadow-[0_1px_2px_rgba(28,26,36,0.04)]">
            <img
              src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
              alt=""
              aria-hidden="true"
              className="size-full object-contain"
            />
          </div>
          <div className="min-w-0">
            <p className="truncate text-[15px] leading-tight font-bold tracking-[-0.015em] text-[#1C1A24]">
              Daisuki
            </p>
            <p className="truncate text-[12px] leading-tight font-medium text-[#6A6473]">
              Inventory B2B
            </p>
          </div>
        </div>
        <Link
          to="/"
          search={{ tour: true }}
          className="inline-flex min-h-10 items-center gap-1 rounded-full border border-[#EBE3DE] bg-white px-3.5 text-[12px] font-semibold text-[#1C1A24] transition-colors hover:border-[#D9302A]/40 hover:text-[#D9302A]"
        >
          <span>Panduan</span>
          <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
        </Link>
      </header>

      {/* Kartu Utama (Single Clean Card di Mobile, Editorial Split Card di Desktop) */}
      <section className="login-reveal mx-auto w-full max-w-[440px] overflow-hidden rounded-[22px] border border-[#EBE3DE] bg-white shadow-[0_12px_36px_-18px_rgba(28,26,36,0.12)] lg:grid lg:min-h-[600px] lg:max-w-[940px] lg:grid-cols-[0.44fr_0.56fr] lg:rounded-[26px]">
        {/* Panel Kiri Editorial (Desktop >= 1024px) */}
        <aside className="hidden flex-col justify-between border-r border-[#EBE3DE] bg-[#F6F1EE] p-10 lg:flex">
          {/* Brand Mark */}
          <div className="flex items-center gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-[12px] border border-[#EBE3DE] bg-white p-1.5 shadow-[0_1px_2px_rgba(28,26,36,0.05)]">
              <img
                src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                alt=""
                aria-hidden="true"
                className="size-full object-contain"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[18px] font-bold tracking-[-0.02em] text-[#1C1A24]">
                Daisuki
              </span>
              <span className="rounded-full border border-[#EBE3DE] bg-white px-2.5 py-0.5 text-[12px] font-semibold text-[#6A6473]">
                Inventory
              </span>
            </div>
          </div>

          {/* Copy + Ilustrasi Maskot Rapi Tanpa Overlap */}
          <div className="my-auto py-8">
            <h1 className="text-[28px] leading-[1.22] font-bold tracking-[-0.025em] text-[#1C1A24]">
              Stok cabang dan restock, lebih mudah diikuti.
            </h1>
            <p className="mt-3 text-[14px] leading-[1.6] text-[#6A6473]">
              Catat stok fisik harian, pantau gudang pusat, dan kelola persetujuan restock dalam satu ruang kerja.
            </p>

            <div className="mt-7 flex items-center justify-center rounded-[20px] border border-[#EBE3DE] bg-white/80 px-6 py-6">
              <img
                src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                alt="Maskot Daisuki Inventory"
                className="mitra-login-float size-[156px] object-contain"
              />
            </div>
          </div>

          {/* Footer Meta Ringkas */}
          <div className="flex items-center gap-2 text-[12px] font-medium text-[#6A6473]">
            <span className="size-1.5 rounded-full bg-[#12805C]" aria-hidden="true" />
            <span>4 produk resmi</span>
            <span aria-hidden="true">·</span>
            <span>Realtime WIB</span>
            <span aria-hidden="true">·</span>
            <span>Admin &amp; Mitra</span>
          </div>
        </aside>

        {/* Panel Form Login */}
        <div className="flex flex-col justify-center bg-white p-5 sm:p-8 lg:p-11">
          <div className="mx-auto w-full max-w-[380px]">
            {/* Header Judul */}
            <div className="login-reveal login-delay-1">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-[24px] leading-[32px] font-bold tracking-[-0.02em] text-[#1C1A24] sm:text-[26px]">
                  Masuk
                </h2>
                <Link
                  to="/"
                  search={{ tour: true }}
                  className="hidden items-center gap-1 text-[13px] font-medium text-[#6A6473] transition-colors hover:text-[#D9302A] lg:inline-flex"
                >
                  <span>Panduan sistem</span>
                  <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
                </Link>
              </div>
              <p className="mt-1 text-[14px] leading-[20px] text-[#6A6473]">
                Gunakan akun Admin pusat atau Mitra cabang Anda.
              </p>
            </div>

            <form
              className="mt-6 space-y-4"
              onSubmit={handleSubmit}
            >
              {/* Akun Demo Cepat */}
              <div className="login-reveal login-delay-2">
                <p className="mb-2 text-[12px] font-medium text-[#6A6473]">
                  Akun demo cepat
                </p>
                <div className="mitra-no-scrollbar -mx-1 flex flex-nowrap gap-2 overflow-x-auto px-1 py-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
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
                        className={`inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-all duration-150 ease-out active:scale-[0.97] ${
                          isSelected
                            ? 'border-[#1C1A24] bg-[#1C1A24] text-white shadow-[0_4px_12px_-6px_rgba(28,26,36,0.45)]'
                            : 'border-[#EBE3DE] bg-[#FAF6F3] text-[#1C1A24] hover:border-[#D5C9C0] hover:bg-[#F6F1EE]'
                        }`}
                      >
                        <span
                          className={`grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold transition-colors ${
                            isSelected
                              ? 'bg-white/20 text-white'
                              : 'bg-white text-[#D9302A]'
                          }`}
                          aria-hidden="true"
                        >
                          {isSelected ? (
                            <Check className="size-3" strokeWidth={2.75} />
                          ) : (
                            account.initials
                          )}
                        </span>
                        <span className="whitespace-nowrap">{account.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="border-t border-[#EBE3DE]" aria-hidden="true" />

              {/* Input Email */}
              <div className="login-reveal login-delay-3">
                <label
                  htmlFor="email"
                  className="mb-1.5 block text-[13px] font-medium text-[#1C1A24]"
                >
                  Email atau username
                </label>
                <div
                  key={`email-wrap-${autofillPulseKey}`}
                  className={`login-field-wrap group relative ${
                    error ? 'login-error-shake' : ''
                  }`}
                >
                  <Mail
                    className={`login-field-icon pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 ${
                      error
                        ? 'text-[#B42318]'
                        : 'text-[#6A6473] group-focus-within:text-[#D9302A]'
                    }`}
                    aria-hidden="true"
                  />
                  <input
                    id="email"
                    type="text"
                    autoComplete="username"
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value)
                      if (error) setError(null)
                    }}
                    placeholder="nama@daisuki.test"
                    className={`mitra-login-input h-12 w-full rounded-[12px] border bg-[#FAF6F3]/45 pl-11 pr-4 text-[16px] text-[#1C1A24] placeholder:text-[#6A6473]/65 sm:text-[14px] ${
                      autofillPulseKey > 0 ? 'login-input-flash' : ''
                    } ${
                      error
                        ? 'border-[#B42318] bg-[#FEECEA]/30'
                        : 'border-[#EBE3DE]'
                    }`}
                    required
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? 'login-error' : undefined}
                  />
                </div>
              </div>

              {/* Input Kata Sandi */}
              <div className="login-reveal login-delay-4">
                <label
                  htmlFor="password"
                  className="mb-1.5 block text-[13px] font-medium text-[#1C1A24]"
                >
                  Kata sandi
                </label>
                <div
                  key={`pass-wrap-${autofillPulseKey}`}
                  className={`login-field-wrap group relative ${
                    error ? 'login-error-shake' : ''
                  }`}
                >
                  <Lock
                    className={`login-field-icon pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 ${
                      error
                        ? 'text-[#B42318]'
                        : 'text-[#6A6473] group-focus-within:text-[#D9302A]'
                    }`}
                    aria-hidden="true"
                  />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value)
                      if (error) setError(null)
                    }}
                    placeholder="Masukkan kata sandi"
                    className={`mitra-login-input h-12 w-full rounded-[12px] border bg-[#FAF6F3]/45 pl-11 pr-12 text-[16px] text-[#1C1A24] placeholder:text-[#6A6473]/65 sm:text-[14px] ${
                      autofillPulseKey > 0 ? 'login-input-flash' : ''
                    } ${
                      error
                        ? 'border-[#B42318] bg-[#FEECEA]/30'
                        : 'border-[#EBE3DE]'
                    }`}
                    required
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? 'login-error' : undefined}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    className="absolute right-1.5 top-1/2 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-[10px] text-[#6A6473] transition-all duration-150 hover:bg-[#F6F1EE] hover:text-[#1C1A24] active:scale-90"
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
                  key={errorShakeKey}
                  id="login-error"
                  role="alert"
                  className="login-error-shake flex items-center gap-2 rounded-[12px] border border-[#B42318]/20 bg-[#FEECEA] px-3.5 py-2.5 text-[12px] leading-5 font-medium text-[#B42318]"
                >
                  <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </p>
              ) : null}

              {/* Tombol Masuk dengan Animasi Smooth */}
              <div className="login-reveal login-delay-5 pt-1">
                <button
                  type="submit"
                  disabled={pendingAction !== null}
                  className="login-submit-btn group inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] bg-[#D9302A] px-5 text-[14px] font-semibold text-white shadow-[0_6px_16px_-8px_rgba(217,48,42,0.5)] disabled:cursor-wait disabled:opacity-65"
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
                        className="size-4 transition-transform duration-200 ease-out group-hover:translate-x-1"
                        aria-hidden="true"
                      />
                    </>
                  )}
                </button>
              </div>
            </form>

            <InstallApp />
          </div>
        </div>
      </section>

      {/* Footer Ringkas Mobile */}
      <p className="mx-auto mt-5 text-center text-[12px] text-[#6A6473] lg:hidden">
        Daisuki Inventory · Sistem stok &amp; restock B2B
      </p>
    </main>
  )
}
