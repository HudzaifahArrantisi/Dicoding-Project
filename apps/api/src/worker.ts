/**
 * Entry point Cloudflare Workers.
 *
 * Memuat aplikasi asli dari ./app.ts. Berkas itu tidak lagi memanggil
 * .listen(), tidak memasang cron berbasis timer, dan tidak menjalankan warmup
 * worker Python — semuanya tetap di ./index.ts untuk runtime Bun.
 *
 * Dua hal yang membuat ini bisa berjalan:
 *   1. `aot: false` di app.ts — mode aot memakai Function() yang dilarang Workers.
 *   2. Data ai/data/ dibundel saat build lewat apps/api/scripts/bundle-data.mjs,
 *      karena Workers tidak punya filesystem.
 *
 * Cron: @elysiajs/cron memakai timer dan tidak bisa jalan di Workers.
 * Jadwalnya dipasang ulang lewat handler `scheduled` di bawah, yang memanggil
 * ulang dua fungsi yang sama.
 */

import { app } from "./app";
import { createScheduledAnalysisDraft, remindPendingAnalysisRuns } from "./lib/analysis-runs";
import { withRequestDatabase, type ModelKv, type RealtimeHubStub, type WorkersAiBinding } from "./db/client";
import { InventoryRealtimeHub } from "./realtime";

export { InventoryRealtimeHub };

/**
 * Bentuk minimal ScheduledController & DurableObjectNamespace.
 *
 * @cloudflare/workers-types belum dipasang, dan menambahkannya mengubah tipe
 * global untuk seluruh proyek. Tipe lokal ini cukup untuk properti yang
 * benar-benar dipakai.
 */
type ScheduledController = { cron: string; scheduledTime: number };
type ExecutionContextLike = { waitUntil(promise: Promise<unknown>): void };
type DurableObjectNamespaceLike = {
  idFromName(name: string): unknown;
  get(id: unknown): RealtimeHubStub;
};
type WorkerEnv = {
  DAISUKI_MODEL?: ModelKv;
  INVENTORY_REALTIME?: DurableObjectNamespaceLike;
  AI?: WorkersAiBinding;
};

function getRealtimeHubStub(env: WorkerEnv): RealtimeHubStub | undefined {
  if (!env.INVENTORY_REALTIME) return undefined;
  return env.INVENTORY_REALTIME.get(env.INVENTORY_REALTIME.idFromName("global"));
}

export default {
  fetch(request: Request, env: WorkerEnv, ctx?: ExecutionContextLike): Promise<Response> {
    const realtimeHub = getRealtimeHubStub(env);
    return withRequestDatabase(async () => app.fetch(request), {
      modelKv: env.DAISUKI_MODEL,
      realtimeHub,
      workersAi: env.AI,
      waitUntil: ctx?.waitUntil ? (promise) => ctx.waitUntil(promise) : undefined,
    });
  },

  /**
   * Pengganti @elysiajs/cron milik Bun.
   *
   * Pasang di wrangler.jsonc:
   *   "triggers": { "crons": ["0 22 * * SUN", "0 2 * * *"] }
   *
   * Waktu cron Workers mengikuti UTC, sedangkan jadwal Bun memakai Asia/Jakarta
   * (UTC+7), jadi ekspresinya digeser tujuh jam ke belakang:
   *   05.00 WIB Senin  -> 22.00 UTC Minggu
   *   09.00 WIB harian -> 02.00 UTC
   */
  async scheduled(controller: ScheduledController, env: WorkerEnv, ctx?: ExecutionContextLike): Promise<void> {
    const isReminder = controller.cron.startsWith("0 2 ");
    const job = isReminder ? "analysis-pending-reminder" : "weekly-analysis-draft";
    const realtimeHub = getRealtimeHubStub(env);
    try {
      await withRequestDatabase(
        async () => {
          if (isReminder) await remindPendingAnalysisRuns();
          else await createScheduledAnalysisDraft();
        },
        {
          modelKv: env.DAISUKI_MODEL,
          realtimeHub,
          workersAi: env.AI,
          waitUntil: ctx?.waitUntil ? (promise) => ctx.waitUntil(promise) : undefined,
        },
      );
      console.log(`[CRON] ${job} selesai`);
    } catch (error) {
      console.error(`[CRON] ${job} gagal:`, error instanceof Error ? error.message : error);
    }
  },
};
