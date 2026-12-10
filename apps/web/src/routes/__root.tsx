import { useEffect } from 'react'
import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRouteWithContext,
} from '@tanstack/react-router'

import { QueryClientProvider } from '@tanstack/react-query'

import { NotFound } from '../components/not-found'
import { AuthProvider } from '../lib/auth'
import { Toaster } from '../components/ui/sonner'

import appCss from '../styles.css?url'

import type { QueryClient } from '@tanstack/react-query'

interface MyRouterContext {
  queryClient: QueryClient
}

export const Route = createRootRouteWithContext<MyRouterContext>()({
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: 'Daisuki Inventory - B2B Inventory Management',
      },
      {
        name: 'theme-color',
        content: '#141b3d',
      },
    ],
    links: [
      {
        rel: 'preconnect',
        href: 'https://fonts.googleapis.com',
      },
      {
        rel: 'preconnect',
        href: 'https://fonts.gstatic.com',
        crossOrigin: 'anonymous',
      },
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=Google+Sans:ital,opsz,wght@0,17..18,400..700;1,17..18,400..700&family=Plus+Jakarta+Sans:wght@200;300;400;500;600;700;800&display=swap',
      },
      {
        rel: 'icon',
        type: 'image/png',
        href: '/icons/Maskot%20Camilan%20Daisuki%20Ceria.png',
      },
      {
        rel: 'shortcut icon',
        type: 'image/png',
        href: '/icons/Maskot%20Camilan%20Daisuki%20Ceria.png',
      },
      {
        rel: 'apple-touch-icon',
        href: '/icons/Maskot%20Camilan%20Daisuki%20Ceria.png',
      },
      {
        rel: 'manifest',
        href: '/manifest.webmanifest',
      },
      {
        rel: 'stylesheet',
        href: appCss,
      },
    ],
  }),
  shellComponent: RootDocument,
  component: RootComponent,
  notFoundComponent: NotFound,
})

function isProtectedMediaTarget(target: EventTarget | null): boolean {
  const element =
    target instanceof Element
      ? target
      : target instanceof Node
        ? target.parentElement
        : null
  if (!element) return false
  if (element.closest('[data-allow-drag="true"]')) return false
  if (element.closest('img, picture, svg, video, canvas, [role="img"]')) {
    return true
  }
  const anchor = element.closest('a')
  if (anchor) {
    if (anchor.querySelector('img, picture, svg, canvas')) return true
    const href = anchor.getAttribute('href') ?? ''
    if (
      /\/(?:uploads|icons)\//i.test(href) ||
      /^data:image\//i.test(href) ||
      /\.(?:png|jpe?g|webp|gif|svg|avif)(?:[?#].*)?$/i.test(href)
    ) {
      return true
    }
  }
  return false
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext()

  useEffect(() => {
    const handleDragStart = (event: DragEvent) => {
      if (isProtectedMediaTarget(event.target)) {
        event.preventDefault()
        return
      }
      const selection = window.getSelection()
      if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
        const fragment = selection.getRangeAt(0).cloneContents()
        if (fragment.querySelector('img, picture, svg, video, canvas')) {
          event.preventDefault()
        }
      }
    }

    const handleWindowDragOverOrDrop = (event: DragEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('input[type="file"], [data-file-dropzone="true"]')) {
        return
      }
      event.preventDefault()
    }

    document.addEventListener('dragstart', handleDragStart, true)
    window.addEventListener('dragover', handleWindowDragOverOrDrop, true)
    window.addEventListener('drop', handleWindowDragOverOrDrop, true)

    return () => {
      document.removeEventListener('dragstart', handleDragStart, true)
      window.removeEventListener('dragover', handleWindowDragOverOrDrop, true)
      window.removeEventListener('drop', handleWindowDragOverOrDrop, true)
    }
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Outlet />
        <Toaster position="top-right" richColors />
      </AuthProvider>
    </QueryClientProvider>
  )
}

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Google+Sans:ital,opsz,wght@0,17..18,400..700;1,17..18,400..700&family=Plus+Jakarta+Sans:wght@200;300;400;500;600;700;800&display=swap"
        />
        <link rel="icon" type="image/png" href="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png" />
        <link rel="shortcut icon" type="image/png" href="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png" />
        <link rel="apple-touch-icon" href="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png" />
        <script src="/pwa.js" />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
