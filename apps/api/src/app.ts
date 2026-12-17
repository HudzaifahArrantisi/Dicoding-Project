/**
 * Definisi aplikasi Elysia, tanpa server.
 *
 * Berkas ini dipakai dua runtime:
 *   - apps/api/src/index.ts   — Bun, memanggil .listen()
 *   - apps/api/src/worker.ts  — Cloudflare Workers, mengekspor { fetch, scheduled }
 *
 * Karena itu tidak ada .listen(), warmup worker, atau process.once di sini.
 *
 * `aot: false` WAJIB. Mode aot menyusun handler lewat Function(...) pada
 * elysia/dist/compose.mjs:1183 dan 1310, dan Workers menolaknya dengan
 * "EvalError: Code generation from strings disallowed for this context".
 */

import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import { isAbsolute, relative, resolve } from "node:path";
import { eq, sql } from "drizzle-orm";
import { env } from "./env";
import { db } from "./db/client";
import { orders, partners } from "./db/schema";
import { getAuthUser, validCsrf } from "./plugins/auth";
import { isTransientDatabaseError } from "./lib/db-retry";
import { getUploadedFile, uploadsDir } from "./lib/storage";
import { authModule, meModule } from "./modules/auth";
import { stocksModule, productsModule } from "./modules/stocks";
import { ordersModule } from "./modules/orders";
import { notificationsModule } from "./modules/notifications";
import { adminNotificationModule } from "./modules/notifications/admin";
import { adminModule } from "./modules/admin";
import { analysisModule } from "./modules/analysis";
import { regionModule } from "./modules/regions";
import { assistantModule } from "./modules/assistant";
import { realtimeModule } from "./realtime";

function serverErrorDetails(error: unknown): { name: string; code?: string; message: string } {
  let detail = error;
  for (let depth = 0; depth < 4 && detail && typeof detail === "object"; depth++) {
    const cause = (detail as { cause?: unknown }).cause;
    if (!cause) break;
    detail = cause;
  }
  if (!(detail instanceof Error)) return { name: "UnknownError", message: "Penyebab tidak tersedia" };
  const code = (detail as Error & { code?: string }).code;
  const message = detail === error && detail.message.startsWith("Failed query:")
    ? "Query database gagal tanpa penyebab terlampir"
    : detail.message.slice(0, 400);
  return { name: detail.name, code, message };
}

function isAllowedOrigin(origin?: string | null): boolean {
  if (!origin) return false;
  try {
    const url = new URL(origin);
    const hostname = url.hostname;

    // 1. Matches configured WEB_ORIGIN
    if (origin === env.WEB_ORIGIN) return true;
    if (env.GRAPH_ORIGIN && origin === env.GRAPH_ORIGIN) return true;

    // 2. Localhost & Loopback
    if (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "0.0.0.0" ||
      hostname === "::1" ||
      hostname === "[::1]"
    ) {
      return true;
    }

    // 3. Local Area Network (Private IPv4, Link-Local, CGNAT/Tailscale, & mDNS/LAN hostnames)
    if (
      /^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
      /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
      /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
      /^169\.254\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
      hostname.endsWith(".local") ||
      hostname.endsWith(".lan") ||
      hostname.endsWith(".home.arpa") ||
      !hostname.includes(".")
    ) {
      return true;
    }

    // 4. Common Public Tunnel Providers (Cloudflare, ngrok, localtunnel, zrok, pinggy)
    if (
      hostname.endsWith(".trycloudflare.com") ||
      hostname.endsWith(".cloudflarestream.com") ||
      hostname.endsWith(".cfargotunnel.com") ||
      hostname.endsWith(".ngrok.app") ||
      hostname.endsWith(".ngrok-free.app") ||
      hostname.endsWith(".ngrok.io") ||
      hostname.endsWith(".loca.lt") ||
      hostname.endsWith(".zrok.io") ||
      hostname.endsWith(".pinggy.link")
    ) {
      return true;
    }

    // 5. Custom allowed origins from env if provided
    const custom = (process.env.ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (custom.includes(origin) || custom.includes(hostname)) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

const routes = new Elysia({ aot: false })
  .onRequest(({ request, set }) => {
    (request as unknown as { _startTime?: number })._startTime = performance.now();
    set.headers["X-Content-Type-Options"] = "nosniff";
    set.headers["X-Frame-Options"] = "DENY";
    set.headers["X-Permitted-Cross-Domain-Policies"] = "none";
    set.headers["Referrer-Policy"] = "no-referrer";
    if (!request.url.includes("/events")) {
      set.headers["Cache-Control"] = "no-store";
    }
  })
  .onAfterResponse(({ request, set }) => {
    const start = (request as unknown as { _startTime?: number })._startTime;
    const duration = start ? (performance.now() - start).toFixed(1) : "0.0";
    const url = new URL(request.url);
    const status = Number(set.status) || 200;
    const method = request.method;

    const statusColor =
      status >= 500
        ? `\x1b[48;2;220;38;38m\x1b[97;1m ${status} \x1b[0m`
        : status >= 400
          ? `\x1b[48;2;217;119;6m\x1b[97;1m ${status} \x1b[0m`
          : status >= 300
            ? `\x1b[48;2;2;132;199m\x1b[97;1m ${status} \x1b[0m`
            : `\x1b[48;2;22;163;74m\x1b[97;1m ${status} \x1b[0m`;

    console.log(
      `[HTTP] ${method.padEnd(6)} ${url.pathname} ${statusColor} (${duration}ms)`,
    );
  })
  .onError(({ request, error, code, set }) => {
    const url = new URL(request.url);
    console.error(`[ERROR] ${request.method} ${url.pathname} [${code}]`, serverErrorDetails(error));
    if (code === "VALIDATION" || code === "PARSE") {
      set.status = code === "VALIDATION" ? 422 : 400;
      return { error: "Data permintaan tidak valid" };
    }
    if (code === "NOT_FOUND") return;
    const temporaryDatabaseFailure = isTransientDatabaseError(error);
    set.status = temporaryDatabaseFailure ? 503 : 500;
    return { error: temporaryDatabaseFailure ? "Koneksi database sedang terganggu. Coba lagi sebentar." : "Terjadi gangguan server" };
  })
  .use(
    cors({
      origin: (request: Request) => {
        const origin = request.headers.get("origin");
        if (!origin) return true;
        return isAllowedOrigin(origin);
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "X-CSRF-Token", "X-Session-Id"],
      exposeHeaders: ["Content-Type", "Retry-After"],
    }),
  )
  .onBeforeHandle(async ({ request, headers, set }) => {
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return;
    const origin = headers.origin;
    if (origin && !isAllowedOrigin(origin)) {
      set.status = 403;
      return { error: "Origin tidak diizinkan" };
    }
    const requestPath = new URL(request.url).pathname;
    if (requestPath === "/auth/login" || requestPath === "/api/auth/login" || requestPath === "/v1/auth/login") return;
    const user = await getAuthUser(headers);
    if (!user) {
      set.status = 401;
      return { error: "Unauthorized" };
    }
    if (!validCsrf(headers, user.csrfToken)) {
      set.status = 403;
      return { error: "Sesi tidak valid" };
    }
  })
  .get("/health", () => ({ ok: true }))
  .get("/health/db", async ({ headers, set }) => {
    const user = await getAuthUser(headers);
    if (!user) {
      set.status = 401;
      return { error: "Unauthorized" };
    }
    if (user.role !== "admin") {
      set.status = 403;
      return { error: "Forbidden" };
    }
    await sql`select 1`;
    return { status: "ok" };
  })
  .get("/uploads/*", async ({ headers, params, set }) => {
    const user = await getAuthUser(headers);
    if (!user) {
      set.status = 401;
      return "Unauthorized";
    }
    const relativePath = params["*"];
    if (!/^(receipts|profiles)\/[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(relativePath)) {
      set.status = 404;
      return "File tidak ditemukan";
    }
    const uploadsRoot = uploadsDir();
    const safePath = resolve(uploadsRoot, relativePath);
    const withinUploads = relative(uploadsRoot, safePath);
    if (withinUploads.startsWith("..") || isAbsolute(withinUploads)) {
      set.status = 403;
      return "Forbidden";
    }
    const storedPath = `/uploads/${relativePath}`;
    const [owner] = relativePath.startsWith("receipts/")
      ? await db.select({ partnerId: orders.partner_id }).from(orders).where(eq(orders.receipt_photo_data_url, storedPath)).limit(1)
      : await db.select({ partnerId: partners.id }).from(partners).where(eq(partners.profile_photo, storedPath)).limit(1);
    if (!owner || (user.role !== "admin" && owner.partnerId !== user.partnerId)) {
      set.status = 404;
      return "File tidak ditemukan";
    }
    set.headers["Cache-Control"] = "private, no-store";
    set.headers["X-Content-Type-Options"] = "nosniff";
    if (typeof Bun !== "undefined" && typeof Bun.file === "function") {
      const file = Bun.file(safePath);
      if (await file.exists()) return file;
    }
    const stored = await getUploadedFile(storedPath);
    if (!stored) {
      set.status = 404;
      return "File tidak ditemukan";
    }
    return new Response(new Uint8Array(stored.content), {
      headers: { "Content-Type": stored.mimeType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  })
  .use(authModule)
  .use(meModule)
  .use(realtimeModule)
  .use(stocksModule)
  .use(productsModule)
  .use(ordersModule)
  .use(notificationsModule)
  .use(adminNotificationModule)
  .use(adminModule)
  .use(analysisModule)
  .use(regionModule)
  .use(assistantModule);

export const app = new Elysia({ aot: false })
  .use(routes)
  .use(new Elysia({ prefix: "/v1" }).use(routes));

export type App = typeof app;
