import { Link } from '@tanstack/react-router'
import type { NotFoundRouteProps } from '@tanstack/react-router'
import { ArrowLeft, Home } from 'lucide-react'

export function NotFound(_props?: NotFoundRouteProps) {
  return (
    <main className="flex min-h-dvh w-full flex-col items-center justify-center bg-white px-6 py-12 text-center text-[#1C1A24]">
      <img
        src="/icons/404.png"
        alt="Maskot Daisuki memohon maaf"
        width={240}
        height={240}
        className="size-48 object-contain select-none sm:size-56"
      />

      <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-[#1C1A24] sm:text-3xl">
        Maaf, halaman tidak tersedia
      </h1>

      <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#6A6473]">
        Halaman yang Anda tuju tidak ditemukan atau sudah dipindahkan.
      </p>

      <div className="mt-7 flex w-full max-w-xs flex-col-reverse gap-2.5 sm:w-auto sm:max-w-none sm:flex-row sm:justify-center">
        <button
          type="button"
          onClick={() => {
            if (typeof window !== 'undefined' && window.history.length > 1) {
              window.history.back()
            }
          }}
          className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#F6F1EE] px-5 text-sm font-semibold text-[#1C1A24] transition-colors hover:bg-[#EBE3DE] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D9302A] sm:w-auto"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>Kembali</span>
        </button>

        <Link
          to="/"
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[#D9302A] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#B82520] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D9302A] sm:w-auto"
        >
          <Home className="size-4" aria-hidden="true" />
          <span>Ke Beranda</span>
        </Link>
      </div>
    </main>
  )
}
