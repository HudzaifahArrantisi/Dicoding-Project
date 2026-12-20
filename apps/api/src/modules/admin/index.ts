import { getWeeklyPipelineStatus } from "../../lib/weekly-pipeline";
import { getActiveRunId, readActiveArtifact, readArtifactForRun } from "../../lib/analysis-storage";
import { loadWeeklyAnalyticsReport } from "../../lib/weekly-analytics-report";
import { getModelSyncStatus, loadWeeklyFacts } from "../assistant/facts";
import { Elysia, t } from "elysia";
import { desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, sql as postgres } from "../../db/client";
import {
  analysisRuns,
  auditLogs,
  orders,
  orderItems,
  partners,
  products,
  restockRecommendations,
  stockLogs,
  users,
} from "../../db/schema";
import { getAuthUser } from "../../plugins/auth";
import { hashPassword } from "../../lib/password";
import { retryTransientRead } from "../../lib/db-retry";
import { resolveRegion, RegionError } from "../regions";
import { publishInventoryChange } from "../../realtime";
import {
  computeDeepNaiveBayes,
  type RawStockAnalysisRow,
  type NaiveBayesAnalysisResult,
} from "../../lib/naive-bayes-analyzer";

function parseIsoDateKey(value?: string): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString().slice(0, 10) === value ? value : null;
}

function resolveAdminDateRange(startParam?: string, endParam?: string) {
  const todayJakarta = new Date(Date.now() + 7 * 60 * 60_000);
  const todayStr = todayJakarta.toISOString().slice(0, 10);
  const todayMs = Date.parse(`${todayStr}T00:00:00Z`);
  const daysSinceMonday = (todayJakarta.getUTCDay() + 6) % 7;
  const defaultStart = new Date(todayMs - daysSinceMonday * 86_400_000).toISOString().slice(0, 10);
  const defaultEnd = new Date(todayMs + (6 - daysSinceMonday) * 86_400_000).toISOString().slice(0, 10);

  let startDate = parseIsoDateKey(startParam) ?? defaultStart;
  let endDate = parseIsoDateKey(endParam) ?? (parseIsoDateKey(startParam) ? startDate : defaultEnd);
  if (startDate > endDate) {
    const tmp = startDate;
    startDate = endDate;
    endDate = tmp;
  }

  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  const nextDayStr = new Date(endMs + 86_400_000).toISOString().slice(0, 10);

  return {
    todayStr,
    startDate,
    endDate,
    startIso: `${startDate}T00:00:00+07:00`,
    endExclusiveIso: `${nextDayStr}T00:00:00+07:00`,
  };
}

const ANALYSIS_RUN_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveRequestedInsightsRun(rawRunId?: string): Promise<
  | { ok: true; runId?: string; isActiveRun: boolean }
  | { ok: false; status: 400 | 404 | 409; error: string }
> {
  const trimmed = rawRunId?.trim();
  if (!trimmed) {
    return { ok: true, runId: undefined, isActiveRun: true };
  }
  if (!ANALYSIS_RUN_UUID_RE.test(trimmed)) {
    return { ok: false, status: 400, error: "ID run analisis tidak valid." };
  }
  const [run] = await db
    .select({ id: analysisRuns.id, status: analysisRuns.status, is_active: analysisRuns.is_active })
    .from(analysisRuns)
    .where(eq(analysisRuns.id, trimmed))
    .limit(1);
  if (!run) {
    return { ok: false, status: 404, error: "Run analisis tidak ditemukan." };
  }
  if (run.status !== "published") {
    return { ok: false, status: 409, error: "Run analisis ini belum selesai dipublikasikan." };
  }
  return { ok: true, runId: run.id, isActiveRun: run.is_active };
}

export const adminModule = new Elysia({ prefix: "/admin" })
  .get("/metrics", async ({ headers, set }) => {
    const user = await getAuthUser(headers);
    if (!user) {
      set.status = 401;
      return { error: "Unauthorized" };
    }
    if (user.role !== "admin") {
      set.status = 403;
      return { error: "Forbidden: Admin only" };
    }

    const [branchCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(partners)
      .where(eq(partners.is_active, true));

    const [pendingOrders] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(orders)
      .where(eq(orders.status, "diproses"));

    const criticalRows = await db.execute(sql`
      SELECT DISTINCT partner_id
      FROM partner_stocks
      WHERE par_level > 0 AND (current_qty::float / NULLIF(par_level, 0)::float) < 0.20
    `);

    const criticalItems = await db.execute(sql<{ count: number }>`
      SELECT count(*)::int as count
      FROM partner_stocks
      WHERE par_level > 0 AND (current_qty::float / NULLIF(par_level, 0)::float) < 0.20
    `);

    return {
      totalBranches: branchCount?.count ?? 0,
      criticalBranches: criticalRows.length,
      pendingOrders: pendingOrders?.count ?? 0,
      criticalItemsCount: Number(criticalItems[0]?.count ?? 0),
    };
  })
  .get(
    "/shipment-logs",
    async ({ headers, query, set }) => {
      const user = await getAuthUser(headers);
      if (!user) {
        set.status = 401;
        return { error: "Unauthorized" };
      }
      if (user.role !== "admin") {
        set.status = 403;
        return { error: "Forbidden: Admin only" };
      }

      const page = Math.max(1, Math.min(10_000, Math.floor(Number(query.page) || 1)));
      const pageSize = Math.max(1, Math.min(100, Math.floor(Number(query.page_size) || 20)));
      const [totalRows, rows] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(orders)
          .where(isNotNull(orders.shipped_at)),
        db
          .select({
            id: orders.id,
            order_no: orders.order_no,
            partner_name: partners.name,
            status: orders.status,
            shipped_at: orders.shipped_at,
            receipt_photo_data_url: orders.receipt_photo_data_url,
            receipt_photo_present: sql<boolean>`${orders.receipt_photo_data_url} is not null`,
          })
          .from(orders)
          .innerJoin(partners, eq(orders.partner_id, partners.id))
          .where(isNotNull(orders.shipped_at))
          .orderBy(desc(orders.shipped_at), desc(orders.id))
          .limit(pageSize)
          .offset((page - 1) * pageSize),
      ]);
      const totalRow = totalRows[0];

      const items = rows.length
        ? await db
            .select({
              order_id: orderItems.order_id,
              product_name: products.name,
              product_unit: products.unit,
              qty_approved: orderItems.qty_approved,
            })
            .from(orderItems)
            .innerJoin(products, eq(orderItems.product_id, products.id))
            .where(inArray(orderItems.order_id, rows.map((row) => row.id)))
        : [];
      const itemsByOrder = new Map<string, typeof items>();
      for (const item of items) {
        const group = itemsByOrder.get(item.order_id) ?? [];
        group.push(item);
        itemsByOrder.set(item.order_id, group);
      }

      return {
        data: rows.map((row) => ({ ...row, items: itemsByOrder.get(row.id) ?? [] })),
        total: totalRow?.count ?? 0,
        page,
        page_size: pageSize,
      };
    },
    { query: t.Object({ page: t.Optional(t.String()), page_size: t.Optional(t.String()) }) },
  )
  .get(
    "/partners",
    async ({ headers, query, set }) => {
      const user = await getAuthUser(headers);
      if (!user) {
        set.status = 401;
        return { error: "Unauthorized" };
      }

      if (user.role !== "admin") {
        set.status = 403;
        return { error: "Forbidden: Admin only" };
      }

      const page = Math.max(1, Number(query.page) || 1);
      const limit = Math.min(500, Math.max(1, Number(query.limit) || 200));
      const offset = (page - 1) * limit;
      const search = query.search?.trim() || "";
      const type = query.type?.trim() || "";

      // Ekstrak kondisi search dan type menjadi fragment SQL yang dipakai bersama
      const typeFilterClause =
        type && type !== "all" ? sql`AND p.type = ${type}::partner_type` : sql``;

      const searchFilterClause = search
        ? sql`AND (
            p.name ILIKE ${`%${search}%`} OR
            COALESCE(p.pic_name, '') ILIKE ${`%${search}%`} OR
            COALESCE(p.pic_phone, '') ILIKE ${`%${search}%`} OR
            COALESCE(p.address, '') ILIKE ${`%${search}%`} OR
            COALESCE(p.type_other, '') ILIKE ${`%${search}%`} OR
            COALESCE(p.province_name, '') ILIKE ${`%${search}%`} OR
            COALESCE(p.regency_name, '') ILIKE ${`%${search}%`} OR
            COALESCE(p.district_name, '') ILIKE ${`%${search}%`} OR
            COALESCE(p.village_name, '') ILIKE ${`%${search}%`} OR
            COALESCE(u.username, '') ILIKE ${`%${search}%`} OR
            COALESCE(u.email, '') ILIKE ${`%${search}%`}
          )`
        : sql``;

      // Single SQL round-trip query: LEFT JOIN LATERAL deterministik (ORDER BY created_at, id LIMIT 1) & COUNT(*) OVER() untuk total
      const rows = await db.execute<{
        id: string;
        name: string;
        type: string;
        type_other: string | null;
        address: string | null;
        pic_name: string | null;
        pic_phone: string | null;
        province_code: string | null;
        province_name: string | null;
        regency_code: string | null;
        regency_name: string | null;
        district_code: string | null;
        district_name: string | null;
        village_code: string | null;
        village_name: string | null;
        username: string | null;
        total_count: number;
      }>(sql`
        SELECT 
          p.id,
          p.name,
          p.type,
          p.type_other,
          p.address,
          p.pic_name,
          p.pic_phone,
          p.province_code,
          p.province_name,
          p.regency_code,
          p.regency_name,
          p.district_code,
          p.district_name,
          p.village_code,
          p.village_name,
          COALESCE(u.username, u.email) AS username,
          COUNT(*) OVER()::int AS total_count
        FROM partners p
        LEFT JOIN LATERAL (
          SELECT username, email
          FROM users
          WHERE users.partner_id = p.id
          ORDER BY users.created_at ASC, users.id ASC
          LIMIT 1
        ) u ON true
        WHERE p.is_active = true
          ${typeFilterClause}
          ${searchFilterClause}
        ORDER BY p.name ASC
        LIMIT ${limit} OFFSET ${offset}
      `);

      let total = rows.length > 0 ? rows[0].total_count : 0;

      // Handle edge case: jika page > totalPages (offset > 0 dan rows kosong), jalankan fallback count dengan kondisi identik
      if (total === 0 && offset > 0) {
        const countRows = await db.execute<{ count: number }>(sql`
          SELECT COUNT(*)::int AS count
          FROM partners p
          LEFT JOIN LATERAL (
            SELECT username, email
            FROM users
            WHERE users.partner_id = p.id
            ORDER BY users.created_at ASC, users.id ASC
            LIMIT 1
          ) u ON true
          WHERE p.is_active = true
            ${typeFilterClause}
            ${searchFilterClause}
        `);
        total = countRows[0]?.count ?? 0;
      }

      const totalPages = total > 0 ? Math.ceil(total / limit) : 0;

      const data = rows.map((row) => ({
        id: row.id,
        name: row.name,
        type: row.type,
        type_other: row.type_other,
        address: row.address,
        pic_name: row.pic_name,
        pic_phone: row.pic_phone,
        province_code: row.province_code,
        province_name: row.province_name,
        regency_code: row.regency_code,
        regency_name: row.regency_name,
        district_code: row.district_code,
        district_name: row.district_name,
        village_code: row.village_code,
        village_name: row.village_name,
        username: row.username,
      }));

      return {
        data,
        pagination: {
          page,
          limit,
          total,
          totalPages,
        },
      };
    },
    {
      query: t.Optional(
        t.Object({
          search: t.Optional(t.String()),
          type: t.Optional(t.String()),
          status: t.Optional(t.String()),
          page: t.Optional(t.Union([t.String(), t.Number()])),
          limit: t.Optional(t.Union([t.String(), t.Number()])),
        })
      ),
    }
  )
  .post(
    "/partners",
    async ({ headers, body, set }) => {
      const admin = await getAuthUser(headers);
      if (!admin) {
        set.status = 401;
        return { error: "Unauthorized" };
      }
      if (admin.role !== "admin") {
        set.status = 403;
        return { error: "Forbidden: Admin only" };
      }

      const name = body.name.trim();
      const address = body.address.trim();
      const picName = body.pic_name.trim();
      const phone = body.phone.trim();
      const username = body.username.toLowerCase().trim();
      const typeOther = body.type === "lainnya" ? body.type_other?.trim() : null;
      if (body.type === "lainnya" && (!typeOther || typeOther.length > 80)) {
        set.status = 422;
        return { error: "Isi jenis perusahaan lainnya (maksimal 80 karakter)" };
      }
      if (!name || !address || !picName || !phone || !/^[a-z0-9._-]{3,40}$/.test(username)) {
        set.status = 422;
        return { error: "Lengkapi data mitra dan gunakan username 3–40 karakter (huruf kecil, angka, titik, garis bawah, atau tanda hubung)" };
      }

      const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.username, username)).limit(1);
      if (existing) {
        set.status = 409;
        return { error: "Username sudah digunakan" };
      }

      let region;
      try {
        region = await resolveRegion({
          province_code: body.province_code,
          regency_code: body.regency_code,
          district_code: body.district_code,
          village_code: body.village_code,
        });
      } catch (error) {
        set.status = error instanceof RegionError ? error.status : 503;
        return { error: error instanceof Error ? error.message : "Wilayah belum dapat diperiksa" };
      }
      if (!region.province_code) {
        set.status = 422;
        return { error: "Lengkapi wilayah mitra" };
      }

      const passwordHash = await hashPassword(body.password);
      try {
        const partner = await db.transaction(async (tx) => {
          const [created] = await tx.insert(partners).values({
            name,
            type: body.type,
            type_other: typeOther,
            address,
            pic_name: picName,
            pic_phone: phone,
            ...region,
          }).returning();
          const accountId = crypto.randomUUID();
          await tx.insert(users).values({
            id: accountId,
            email: `${accountId}@mitra.daisuki.internal`,
            username,
            password_hash: passwordHash,
            role: "mitra",
            partner_id: created.id,
            full_name: picName,
          });
          await tx.insert(auditLogs).values({ actor_id: admin.userId, action: "partner.create", target_type: "partner", target_id: created.id });
          return created;
        });
        set.status = 201;
        publishInventoryChange({
          partnerId: partner.id,
          topics: ["partners", "stocks", "orders", "metrics"],
        });
        return { status: "ok" };
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "23505") {
          set.status = 409;
          return { error: "Username sudah digunakan" };
        }
        throw error;
      }
    },
    {
      body: t.Object({
        name: t.String({ minLength: 2, maxLength: 120 }),
        type: t.Union([t.Literal("hotel"), t.Literal("restoran"), t.Literal("kafe"), t.Literal("minimarket"), t.Literal("lainnya")]),
        type_other: t.Optional(t.String({ maxLength: 80 })),
        address: t.String({ minLength: 5, maxLength: 500 }),
        pic_name: t.String({ minLength: 2, maxLength: 120 }),
        phone: t.String({ minLength: 8, maxLength: 24 }),
        username: t.String({ minLength: 3, maxLength: 40 }),
        password: t.String({ minLength: 8, maxLength: 128 }),
        province_code: t.String({ maxLength: 20 }),
        regency_code: t.String({ maxLength: 20 }),
        district_code: t.String({ maxLength: 20 }),
        village_code: t.String({ maxLength: 20 }),
      }),
    },
  )
  .patch("/partners/:id", async ({ headers, params, body, set }) => {
    const admin = await getAuthUser(headers);
    if (!admin) { set.status = 401; return { error: "Unauthorized" }; }
    if (admin.role !== "admin") { set.status = 403; return { error: "Forbidden: Admin only" }; }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.id)) {
      set.status = 400; return { error: "ID mitra tidak valid" };
    }
    const name = body.name.trim();
    const address = body.address.trim();
    const picName = body.pic_name.trim();
    const phone = body.phone.trim();
    const typeOther = body.type === "lainnya" ? body.type_other?.trim() : null;
    if (body.type === "lainnya" && (!typeOther || typeOther.length > 80)) {
      set.status = 422; return { error: "Isi jenis perusahaan lainnya (maksimal 80 karakter)" };
    }
    if (name.length < 2 || address.length < 5 || picName.length < 2 || !/^\+?[0-9][0-9 ()-]{7,23}$/.test(phone)) {
      set.status = 422; return { error: "Periksa nama mitra, alamat, PIC, dan nomor telepon" };
    }
    let region;
    try {
      region = await resolveRegion({
        province_code: body.province_code,
        regency_code: body.regency_code,
        district_code: body.district_code,
        village_code: body.village_code,
      });
    } catch (error) {
      set.status = error instanceof RegionError ? error.status : 503;
      return { error: error instanceof Error ? error.message : "Wilayah belum dapat diperiksa" };
    }
    const updated = await db.transaction(async (tx) => {
      const [partner] = await tx.update(partners).set({
        name, type: body.type, type_other: typeOther, address, pic_name: picName, pic_phone: phone, ...region,
      }).where(eq(partners.id, params.id)).returning({ id: partners.id });
      if (!partner) return false;
      await tx.update(users).set({ full_name: picName }).where(eq(users.partner_id, params.id));
      await tx.insert(auditLogs).values({ actor_id: admin.userId, action: "partner.update", target_type: "partner", target_id: params.id });
      return true;
    });
    if (!updated) { set.status = 404; return { error: "Mitra tidak ditemukan" }; }
    publishInventoryChange({
      partnerId: params.id,
      topics: ["partners", "stocks", "orders", "metrics"],
    });
    return { status: "ok" };
  }, {
    body: t.Object({
      name: t.String({ minLength: 2, maxLength: 120 }),
      type: t.Union([t.Literal("hotel"), t.Literal("restoran"), t.Literal("kafe"), t.Literal("minimarket"), t.Literal("lainnya")]),
      type_other: t.Optional(t.String({ maxLength: 80 })),
      address: t.String({ minLength: 5, maxLength: 500 }),
      pic_name: t.String({ minLength: 2, maxLength: 120 }),
      phone: t.String({ minLength: 8, maxLength: 24 }),
      province_code: t.String({ maxLength: 20 }),
      regency_code: t.String({ maxLength: 20 }),
      district_code: t.String({ maxLength: 20 }),
      village_code: t.String({ maxLength: 20 }),
    }),
  })
  .delete("/partners/:id", async ({ headers, params, set }) => {
    const admin = await getAuthUser(headers);
    if (!admin) {
      set.status = 401;
      return { error: "Unauthorized" };
    }
    if (admin.role !== "admin") {
      set.status = 403;
      return { error: "Forbidden: Admin only" };
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.id)) {
      set.status = 400;
      return { error: "ID mitra tidak valid" };
    }
    const deleted = await db.transaction(async (tx) => {
      const [partner] = await tx.select({ id: partners.id }).from(partners).where(eq(partners.id, params.id)).limit(1);
      if (!partner) return false;
      await tx.update(partners).set({ is_active: false }).where(eq(partners.id, params.id));
      await tx.insert(auditLogs).values({ actor_id: admin.userId, action: "partner.deactivate", target_type: "partner", target_id: params.id });
      return true;
    });
    if (!deleted) {
      set.status = 404;
      return { error: "Mitra tidak ditemukan" };
    }
    publishInventoryChange({
      partnerId: params.id,
      topics: ["partners", "stocks", "orders", "metrics"],
    });
    return { status: "ok" };
  })
  .post(
    "/partners/bulk-delete",
    async ({ headers, body, set }) => {
      const admin = await getAuthUser(headers);
      if (!admin) {
        set.status = 401;
        return { error: "Unauthorized" };
      }
      if (admin.role !== "admin") {
        set.status = 403;
        return { error: "Forbidden: Admin only" };
      }
      const { ids } = body;
      if (!Array.isArray(ids) || ids.length === 0) {
        set.status = 400;
        return { error: "Pilih minimal 1 mitra untuk dihapus" };
      }
      const uuidRegex =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const validIds = ids.filter((id) => uuidRegex.test(id));
      if (validIds.length === 0) {
        set.status = 400;
        return { error: "ID mitra tidak valid" };
      }

      await db.transaction(async (tx) => {
        const deleted = await tx
          .update(partners)
          .set({ is_active: false })
          .where(inArray(partners.id, validIds))
          .returning({ id: partners.id });
        if (deleted.length) {
          await tx.insert(auditLogs).values(deleted.map((partner) => ({
            actor_id: admin.userId, action: "partner.deactivate", target_type: "partner", target_id: partner.id,
          })));
        }
      });

      for (const partnerId of validIds) {
        publishInventoryChange({
          partnerId,
          topics: ["partners", "stocks", "orders", "metrics"],
        });
      }

      return { status: "ok" };
    },
    {
      body: t.Object({
        ids: t.Array(t.String()),
      }),
    },
  )
  .get("/stock-logs", async ({ headers, set }) => {
    const user = await getAuthUser(headers);
    if (!user) {
      set.status = 401;
      return { error: "Unauthorized" };
    }
    if (user.role !== "admin") {
      set.status = 403;
      return { error: "Forbidden: Admin only" };
    }

    const rows = await db
      .select({
        id: stockLogs.id,
        partner_name: partners.name,
        product_name: products.name,
        qty_before: stockLogs.qty_before,
        qty_after: stockLogs.qty_after,
        delta: sql<number>`${stockLogs.qty_before} - ${stockLogs.qty_after}`,
        source: stockLogs.source,
        created_at: stockLogs.created_at,
      })
      .from(stockLogs)
      .innerJoin(partners, eq(stockLogs.partner_id, partners.id))
      .innerJoin(products, eq(stockLogs.product_id, products.id))
      .orderBy(desc(stockLogs.created_at))
      .limit(100);

    return { data: rows };
  })
  .get("/stock-logs/partners", async ({ headers, query, set }) => {
    const user = await getAuthUser(headers);
    if (!user) {
      set.status = 401;
      return { error: "Unauthorized" };
    }
    if (user.role !== "admin") {
      set.status = 403;
      return { error: "Forbidden: Admin only" };
    }

    const hasRange = Boolean(query.start_date || query.end_date);
    const range = hasRange ? resolveAdminDateRange(query.start_date, query.end_date) : null;

    const rows = range
      ? await db.execute(sql`
          SELECT p.id AS partner_id, p.name AS partner_name,
            COUNT(sl.id)::int AS log_count, MAX(sl.created_at) AS latest_update
          FROM partners p
          JOIN stock_logs sl ON sl.partner_id = p.id
          WHERE p.is_active = true
            AND sl.created_at >= ${range.startIso}::timestamptz
            AND sl.created_at < ${range.endExclusiveIso}::timestamptz
          GROUP BY p.id, p.name
          ORDER BY MAX(sl.created_at) DESC, p.name ASC
        `)
      : await db.execute(sql`
          SELECT p.id AS partner_id, p.name AS partner_name,
            COUNT(sl.id)::int AS log_count, MAX(sl.created_at) AS latest_update
          FROM partners p
          JOIN stock_logs sl ON sl.partner_id = p.id
          WHERE p.is_active = true
          GROUP BY p.id, p.name
          ORDER BY MAX(sl.created_at) DESC, p.name ASC
        `);

    return { data: rows };
  }, {
    query: t.Object({
      start_date: t.Optional(t.String()),
      end_date: t.Optional(t.String()),
    }),
  })
  .get("/stock-logs/export", async ({ headers, set }) => {
    const user = await getAuthUser(headers);
    if (!user) {
      set.status = 401;
      return { error: "Unauthorized" };
    }
    if (user.role !== "admin") {
      set.status = 403;
      return { error: "Forbidden: Admin only" };
    }

    const csvCell = (value: unknown) => {
      const text = value instanceof Date ? value.toISOString() : String(value ?? "");
      const safeText = /^[\s\u0000-\u001f]*[=+\-@]/.test(text) ? `'${text}` : text;
      return `"${safeText.replaceAll('"', '""')}"`;
    };
    const headersRow = [
      "log_id", "partner_id", "partner_name", "product_id", "product_name",
      "qty_before", "qty_after", "source", "created_at",
    ];
    const cursor = postgres.unsafe(`
      SELECT sl.id AS log_id, sl.partner_id, pa.name AS partner_name,
        sl.product_id, pr.name AS product_name, sl.qty_before, sl.qty_after,
        sl.source, sl.created_at
      FROM stock_logs sl
      JOIN partners pa ON pa.id = sl.partner_id
      JOIN products pr ON pr.id = sl.product_id
      ORDER BY sl.created_at DESC
    `).cursor(500)[Symbol.asyncIterator]();

    set.headers["Content-Type"] = "text/csv; charset=utf-8";
    set.headers["Content-Disposition"] = 'attachment; filename="raw_stock_logs.csv"';
    const encoder = new TextEncoder();
    let headerSent = false;
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (!headerSent) {
          headerSent = true;
          controller.enqueue(encoder.encode(`\uFEFF${headersRow.join(",")}\r\n`));
          return;
        }
        const { value, done } = await cursor.next();
        if (done) {
          controller.close();
          return;
        }
        const chunk = (value as Array<Record<string, unknown>>)
          .map((row) => `${headersRow.map((key) => csvCell(row[key])).join(",")}\r\n`)
          .join("");
        controller.enqueue(encoder.encode(chunk));
      },
      async cancel() {
        await cursor.return?.();
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="raw_stock_logs.csv"',
      },
    });
  })
  .get("/stock-logs/partners/:partnerId", async ({ headers, params, set }) => {
    const user = await getAuthUser(headers);
    if (!user) {
      set.status = 401;
      return { error: "Unauthorized" };
    }
    if (user.role !== "admin") {
      set.status = 403;
      return { error: "Forbidden: Admin only" };
    }

    const rows = await db
      .select({
        id: stockLogs.id,
        partner_id: stockLogs.partner_id,
        partner_name: partners.name,
        product_name: products.name,
        qty_before: stockLogs.qty_before,
        qty_after: stockLogs.qty_after,
        delta: sql<number>`${stockLogs.qty_before} - ${stockLogs.qty_after}`,
        source: stockLogs.source,
        created_at: stockLogs.created_at,
      })
      .from(stockLogs)
      .innerJoin(partners, eq(stockLogs.partner_id, partners.id))
      .innerJoin(products, eq(stockLogs.product_id, products.id))
      .where(eq(stockLogs.partner_id, params.partnerId))
      .orderBy(desc(stockLogs.created_at))
      .limit(500);

    return { data: rows };
  })
  .get("/weekly-details/live", async ({ headers, query, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role !== "admin") { set.status = 403; return { error: "Forbidden: Admin only" }; }
    const range = resolveAdminDateRange(query.start_date, query.end_date);
    const rows = await retryTransientRead(() => db.execute(sql`
      SELECT p.id::text AS partner_id, p.name AS partner_name,
        COALESCE(NULLIF(p.regency_name, ''), 'Tidak diketahui') AS city,
        pr.id::text AS product_id, pr.name AS product_name,
        COALESCE(ps.current_qty, 0)::int AS current_qty,
        COALESCE(logs.consumed, 0)::int AS consumed
      FROM partners p CROSS JOIN products pr
      LEFT JOIN partner_stocks ps ON ps.partner_id = p.id AND ps.product_id = pr.id
      LEFT JOIN LATERAL (
        SELECT SUM(GREATEST(sl.qty_before - sl.qty_after, 0)) AS consumed
        FROM stock_logs sl
        WHERE sl.partner_id = p.id AND sl.product_id = pr.id
          AND sl.source = 'manual_update'
          AND sl.created_at >= ${range.startIso}::timestamptz
          AND sl.created_at < ${range.endExclusiveIso}::timestamptz
      ) logs ON TRUE
      WHERE p.is_active AND pr.is_active
      ORDER BY p.name, pr.name
    `)) as unknown as Array<{ partner_id: string; partner_name: string; city: string;
      product_id: string; product_name: string; current_qty: number; consumed: number }>;
    return { data: rows.map((row) => ({ ...row, current_qty: Number(row.current_qty),
      consumed: Number(row.consumed) })) };
  }, {
    query: t.Object({
      start_date: t.Optional(t.String()),
      end_date: t.Optional(t.String()),
    }),
  })
  .get("/weekly-summary/live", async ({ headers, query, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role !== "admin") { set.status = 403; return { error: "Forbidden: Admin only" }; }
    const range = resolveAdminDateRange(query.start_date, query.end_date);
    const rows = await retryTransientRead(() => db.execute(sql<{
      day: string; partner_id: string; partner_name: string; log_count: number; consumed: number;
    }>`
      SELECT (sl.created_at AT TIME ZONE 'Asia/Jakarta')::date::text AS day,
        sl.partner_id::text AS partner_id, p.name AS partner_name,
        COUNT(*)::int AS log_count,
        COALESCE(SUM(GREATEST(sl.qty_before - sl.qty_after, 0)), 0)::int AS consumed
      FROM stock_logs sl JOIN partners p ON p.id = sl.partner_id
      WHERE sl.source = 'manual_update'
        AND sl.created_at >= ${range.startIso}::timestamptz
        AND sl.created_at < ${range.endExclusiveIso}::timestamptz
      GROUP BY day, sl.partner_id, p.name
      ORDER BY day, p.name
    `)) as unknown as Array<{
      day: string; partner_id: string; partner_name: string; log_count: number; consumed: number;
    }>;
    const byDay = new Map<string, { day: string; active_partners: number; log_count: number }>();
    const activePartners = new Set<string>();
    let totalConsumed = 0;
    for (const row of rows) {
      const day = byDay.get(row.day) ?? { day: row.day, active_partners: 0, log_count: 0 };
      day.active_partners += 1;
      day.log_count += Number(row.log_count);
      byDay.set(row.day, day);
      activePartners.add(row.partner_id);
      totalConsumed += Number(row.consumed);
    }
    const startMs = Date.parse(`${range.startDate}T00:00:00Z`);
    const effectiveEndStr =
      range.startDate <= range.todayStr && range.endDate > range.todayStr
        ? range.todayStr
        : range.endDate;
    const endMs = Date.parse(`${effectiveEndStr}T00:00:00Z`);
    const totalDays = Math.min(
      62,
      Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1),
    );
    const dailyBreakdown = Array.from({ length: totalDays }, (_, index) => {
      const day = new Date(startMs + index * 86_400_000).toISOString().slice(0, 10);
      return byDay.get(day) ?? { day, active_partners: 0, log_count: 0 };
    });
    return { data: {
      start_date: range.startDate,
      end_date: range.endDate,
      total_logs_this_week: dailyBreakdown.reduce((sum, day) => sum + day.log_count, 0),
      active_partners_count: activePartners.size,
      total_units_consumed: totalConsumed,
      daily_update_breakdown: dailyBreakdown,
      partner_daily_log_breakdown: rows.map((row) => ({ day: row.day, partner_id: row.partner_id,
        partner_name: row.partner_name, log_count: Number(row.log_count) })),
    } };
  }, {
    query: t.Object({
      start_date: t.Optional(t.String()),
      end_date: t.Optional(t.String()),
    }),
  })
  .get("/weekly-summary", async ({ headers, query, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role !== "admin") { set.status = 403; return { error: "Forbidden: Admin only" }; }
    const targetRun = await resolveRequestedInsightsRun(query.run_id);
    if (!targetRun.ok) {
      set.status = targetRun.status;
      return { error: targetRun.error };
    }
    const [report, facts] = await Promise.all([
      loadWeeklyAnalyticsReport(targetRun.runId),
      loadWeeklyFacts(targetRun.runId),
    ]);
    if (!report || facts?.metadata.source_generated_at !== report.metadata.generated_at) {
      set.status = targetRun.runId ? 404 : 503;
      return {
        error: targetRun.runId
          ? "Artefak laporan untuk periode yang dipilih belum lengkap."
          : "Laporan Data Science belum siap. Jalankan Perbarui Analisis.",
      };
    }
    return { data: {
      run_id: targetRun.runId ?? (await getActiveRunId()),
      start_date: report.metadata.start_date,
      end_date: report.metadata.end_date,
      total_logs_this_week: report.daily_reporting.reduce((total, day) => total + day.log_count, 0),
      active_partners_count: report.partners.filter((partner) => partner.active_days > 0).length,
      total_units_consumed: report.network_sales.total_sold_7d,
      daily_update_breakdown: report.daily_reporting,
      partner_daily_log_breakdown: Array.isArray(report.partner_daily_log_breakdown)
        ? report.partner_daily_log_breakdown
        : [],
    } };
  }, {
    query: t.Object({
      run_id: t.Optional(t.String()),
    }),
  })
  .get("/ai-insights", async ({ headers, query, set }) => {
    const user = await getAuthUser(headers);
    if (!user) {
      set.status = 401;
      return { error: "Unauthorized" };
    }
    if (user.role !== "admin") {
      set.status = 403;
      return { error: "Forbidden: Admin only" };
    }
    const targetRun = await resolveRequestedInsightsRun(query.run_id);
    if (!targetRun.ok) {
      set.status = targetRun.status;
      return { error: targetRun.error };
    }

    const [activeRunId, analytics, weeklyFacts, report, model, evaluation] = await Promise.all([
      getActiveRunId(),
      computeCompanyAiAnalytics(),
      loadWeeklyFacts(targetRun.runId),
      loadWeeklyAnalyticsReport(targetRun.runId),
      loadRegionalModel(targetRun.runId),
      loadModelEvaluation(targetRun.runId),
    ]);
    const selectedRunId = targetRun.runId ?? activeRunId ?? null;
    const isActiveRun = targetRun.runId ? targetRun.isActiveRun : true;
    const modelSync = await getModelSyncStatus(weeklyFacts);
    if (!report || weeklyFacts?.metadata.source_generated_at !== report.metadata.generated_at ||
      model?.source_generated_at !== report.metadata.generated_at) {
      return { data: { ...analytics,
        selected_run_id: selectedRunId,
        is_active_run: isActiveRun,
        partner_analysis: report ? { metadata: report.metadata, rows: report.partners } : undefined,
        weekly_facts: weeklyFacts, model_sync: modelSync, model_evaluation: evaluation } };
    }
    const modelRegions = new Map(model?.regional_rankings.map((region) =>
      [`${region.province_name}\u0000${region.regency_name}`, region] as const) ?? []);
    const regionalActivity = {
      period_days: report.metadata.period_days,
      model_generated_at: model?.generated_at ?? null,
      regions: report.regions.map((region) => {
        const scored = modelRegions.get(`${region.province_name}\u0000${region.regency_name}`);
        const partnersInRegion = report.partners.filter((partner) =>
          partner.province_name === region.province_name && partner.regency_name === region.regency_name);
        return {
          province_name: region.province_name, regency_name: region.regency_name,
          regional_zone: scored?.regional_zone ?? "BELUM_DIANALISIS",
          recommended_action: scored?.recommended_action ?? null,
          primary_risk_driver: scored?.primary_risk_driver ?? null,
          peak_stockout_probability: scored?.peak_stockout_probability ?? 0,
          average_stockout_probability: scored?.average_stockout_probability ?? 0,
          critical_logs: partnersInRegion.reduce((total, p) => total + p.critical_frequency, 0),
          stockout_logs: partnersInRegion.reduce((total, p) => total + p.stockout_events, 0),
          restock_requests: region.restock_frequency,
          partners: partnersInRegion.map((partner) => {
            const risk = scored?.partners.find((item) => item.partner_id === partner.partner_id);
            return { partner_id: partner.partner_id, partner_name: partner.partner_name,
              critical_logs: partner.critical_frequency, stockout_logs: partner.stockout_events,
              restock_requests: partner.restock_requests, weekly_units: partner.weekly_units,
              zone: risk?.zone ?? "BELUM_DIANALISIS",
              max_stockout_probability: risk?.max_stockout_probability ?? 0,
              average_stockout_probability: risk?.average_stockout_probability ?? 0,
              urgent_items: risk?.urgent_items ?? [], suggested_products: [] };
          }),
        };
      }),
    };
    const fastMoving = report.risk_records.map((item) => ({
      partner_id: item.partner_id, partner_name: item.partner_name, partner_type: item.partner_type,
      product_id: item.product_id, product_name: item.product_name, product_sku: item.product_sku,
      current_qty: item.current_qty, par_level: item.par_level,
      weekly_consumption: item.units_7d, daily_velocity: item.daily_velocity,
      critical_frequency: item.critical_events, turnover_rate: item.turnover_rate,
      suggested_par_level: item.rop, par_delta: Math.max(0, item.rop - item.par_level),
      reason: "Perhitungan Data Science dari laporan mingguan",
    })).sort((a, b) => b.weekly_consumption - a.weekly_consumption);
    return { data: { ...analytics, fast_moving_products: fastMoving,
      selected_run_id: selectedRunId,
      is_active_run: isActiveRun,
      partner_analysis: { metadata: report.metadata, rows: report.partners },
      regional_activity: regionalActivity, weekly_facts: weeklyFacts, model_sync: modelSync, model_evaluation: evaluation } };
  }, {
    query: t.Object({
      run_id: t.Optional(t.String()),
    }),
  })
  .get("/ai-insights/run", async ({ headers, set }) => {
    const user = await getAuthUser(headers);
    if (!user) {
      set.status = 401;
      return { error: "Unauthorized" };
    }
    if (user.role !== "admin") {
      set.status = 403;
      return { error: "Forbidden: Admin only" };
    }
    return getWeeklyPipelineStatus();
  })
  .post("/ai-insights/run", async ({ headers, set }) => {
    const user = await getAuthUser(headers);
    if (!user) {
      set.status = 401;
      return { error: "Unauthorized" };
    }
    if (user.role !== "admin") {
      set.status = 403;
      return { error: "Forbidden: Admin only" };
    }

    set.status = 409;
    return { error: "Gunakan alur laporan Data Science di /analysis/runs" };
  });

type RegionalModel = {
  generated_at: string;
  source_generated_at?: string;
  algorithm?: string;
  model_version?: string;
  regional_rankings: Array<{
    province_name: string;
    regency_name: string;
    total_partners?: number;
    critical_partners_count?: number;
    warning_partners_count?: number;
    average_stockout_probability?: number;
    peak_stockout_probability?: number;
    regional_zone: "ZONA_MERAH" | "ZONA_KUNING" | "ZONA_HIJAU";
    primary_risk_driver?: string;
    recommended_action: string;
    partners: Array<{
      partner_id: string;
      partner_name?: string;
      max_stockout_probability?: number;
      average_stockout_probability?: number;
      zone: "ZONA_MERAH" | "ZONA_KUNING" | "ZONA_HIJAU";
      urgent_items?: Array<{
        product_name: string;
        stockout_probability: number;
      }>;
      fast_moving_products?: Array<{
        product_name: string;
        suggested_par_level: number;
      }>;
    }>;
  }>;
};

async function loadRegionalModel(runId?: string): Promise<RegionalModel | null> {
  try {
    const raw = runId ? await readArtifactForRun(runId, "regional") : await readActiveArtifact("regional");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !("regional_rankings" in parsed) ||
        !Array.isArray(parsed.regional_rankings)) {
      throw new Error("Format hasil model wilayah tidak valid");
    }
    return parsed as RegionalModel;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function loadModelEvaluation(runId?: string): Promise<{ source_run_id: string; calibrated: boolean; decision: string; evaluation_samples: number; evaluation_events: number } | null> {
  try {
    const raw = runId ? await readArtifactForRun(runId, "evaluation") : await readActiveArtifact("evaluation");
    return JSON.parse(raw);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function getRegionalActivity(naiveBayesResult?: NaiveBayesAnalysisResult) {
  const [model, rows] = await Promise.all([
    loadRegionalModel(),
    retryTransientRead(() =>
      db.execute(sql<{
        partner_id: string;
        partner_name: string;
        province_name: string;
        regency_name: string;
        critical_logs: number;
        stockout_logs: number;
        restock_requests: number;
        weekly_units: number;
      }>`
        WITH stockout AS (
          SELECT sl.partner_id,
            COUNT(*) FILTER (WHERE sl.qty_after <= GREATEST(10, ps.par_level * 0.2))::int AS critical_logs,
            COUNT(*) FILTER (WHERE sl.qty_after = 0)::int AS stockout_logs
          FROM stock_logs sl
          JOIN partner_stocks ps ON ps.partner_id = sl.partner_id AND ps.product_id = sl.product_id
          WHERE sl.created_at >= NOW() - INTERVAL '60 days'
          GROUP BY sl.partner_id
        ), restock AS (
          SELECT partner_id, COUNT(*)::int AS restock_requests
          FROM orders
          WHERE status <> 'dibatalkan' AND created_at >= NOW() - INTERVAL '60 days'
          GROUP BY partner_id
        ), sales AS (
          SELECT partner_id,
            SUM(qty_before - qty_after)::int AS weekly_units
          FROM stock_logs
          WHERE source = 'manual_update'
            AND qty_before > qty_after
            AND created_at >= NOW() - INTERVAL '7 days'
          GROUP BY partner_id
        )
        SELECT p.id::text AS partner_id, p.name AS partner_name,
          COALESCE(NULLIF(p.province_name, ''), 'Tidak diketahui') AS province_name,
          COALESCE(NULLIF(p.regency_name, ''), 'Tidak diketahui') AS regency_name,
          COALESCE(s.critical_logs, 0)::int AS critical_logs,
          COALESCE(s.stockout_logs, 0)::int AS stockout_logs,
          COALESCE(r.restock_requests, 0)::int AS restock_requests,
          COALESCE(sa.weekly_units, 0)::int AS weekly_units
        FROM partners p
        LEFT JOIN stockout s ON s.partner_id = p.id
        LEFT JOIN restock r ON r.partner_id = p.id
        LEFT JOIN sales sa ON sa.partner_id = p.id
        WHERE p.is_active = true
      `),
    ),
  ]);

  const modelRegions = new Map<string, RegionalModel["regional_rankings"][number]>(
    model?.regional_rankings.map((region) =>
      [`${region.province_name}\u0000${region.regency_name}`, region] as const
    ) ?? []
  );

  const nbHotspots = new Map<string, NaiveBayesAnalysisResult["regional_hotspots"][number]>(
    naiveBayesResult?.regional_hotspots.map((h) =>
      [`${h.province_name}\u0000${h.regency_name}`, h] as const
    ) ?? []
  );

  const regions = new Map<string, {
    province_name: string;
    regency_name: string;
    regional_zone: string;
    recommended_action: string | null;
    primary_risk_driver: string | null;
    peak_stockout_probability: number;
    average_stockout_probability: number;
    critical_logs: number;
    stockout_logs: number;
    restock_requests: number;
    partners: Array<{
      partner_id: string;
      partner_name: string;
      critical_logs: number;
      stockout_logs: number;
      restock_requests: number;
      weekly_units: number;
      zone: string;
      max_stockout_probability: number;
      average_stockout_probability: number;
      urgent_items: Array<{ product_name: string; stockout_probability: number }>;
      suggested_products: Array<{ product_name: string; suggested_par_level: number }>;
    }>;
  }>();

  for (const row of rows) {
    const provinceName = String(row.province_name);
    const regencyName = String(row.regency_name);
    const key = `${provinceName}\u0000${regencyName}`;
    const modelRegion = modelRegions.get(key);
    const nbHotspot = nbHotspots.get(key);

    let region = regions.get(key);
    if (!region) {
      const zoneDetermined =
        regencyName === "Tidak diketahui"
          ? "PERLU_LOKASI"
          : nbHotspot?.zone ?? modelRegion?.regional_zone ?? "BELUM_DIANALISIS";

      const actionDetermined =
        regencyName === "Tidak diketahui"
          ? "Lengkapi kabupaten/kota pada profil mitra sebelum menentukan alokasi per wilayah. Prioritaskan cabang dengan log stok kritis terbanyak."
          : nbHotspot?.recommended_action ?? modelRegion?.recommended_action ?? null;

      region = {
        province_name: provinceName,
        regency_name: regencyName,
        regional_zone: zoneDetermined,
        recommended_action: actionDetermined,
        primary_risk_driver: nbHotspot?.primary_risk_driver ?? modelRegion?.primary_risk_driver ?? null,
        peak_stockout_probability: nbHotspot?.peak_stockout_probability ?? modelRegion?.peak_stockout_probability ?? 0,
        average_stockout_probability: nbHotspot?.average_stockout_probability ?? modelRegion?.average_stockout_probability ?? 0,
        critical_logs: 0,
        stockout_logs: 0,
        restock_requests: 0,
        partners: [],
      };
      regions.set(key, region);
    }

    const currentRegion = region;
    const modelPartner = modelRegion?.partners.find((partner) => partner.partner_id === row.partner_id);
    const nbPartner = nbHotspot?.partners.find((partner) => partner.partner_id === row.partner_id);

    currentRegion.critical_logs += Number(row.critical_logs);
    currentRegion.stockout_logs += Number(row.stockout_logs);
    currentRegion.restock_requests += Number(row.restock_requests);

    const partnerZone =
      nbPartner?.zone ?? modelPartner?.zone ?? "BELUM_DIANALISIS";

    currentRegion.partners.push({
      partner_id: String(row.partner_id),
      partner_name: String(row.partner_name),
      critical_logs: Number(row.critical_logs),
      stockout_logs: Number(row.stockout_logs),
      restock_requests: Number(row.restock_requests),
      weekly_units: Number(row.weekly_units),
      zone: partnerZone,
      max_stockout_probability: nbPartner?.max_stockout_probability ?? modelPartner?.max_stockout_probability ?? 0,
      average_stockout_probability: nbPartner?.average_stockout_probability ?? modelPartner?.average_stockout_probability ?? 0,
      urgent_items: nbPartner?.urgent_items ?? modelPartner?.urgent_items ?? [],
      suggested_products: modelPartner?.fast_moving_products ?? [],
    });
  }

  return {
    period_days: 60,
    model_generated_at: model?.generated_at ?? new Date().toISOString(),
    regions: [...regions.values()]
      .map((region) => ({
        ...region,
        partners: region.partners.sort(
          (a, b) =>
            b.max_stockout_probability - a.max_stockout_probability ||
            b.critical_logs - a.critical_logs ||
            b.restock_requests - a.restock_requests
        ),
      }))
      .sort(
        (a, b) =>
          b.peak_stockout_probability - a.peak_stockout_probability ||
          b.critical_logs - a.critical_logs ||
          b.restock_requests - a.restock_requests
      ),
  };
}

let cachedCompanyAnalytics: { expiresAt: number; value: Awaited<ReturnType<typeof computeCompanyAiAnalyticsUncached>> } | null = null;
let inflightCompanyAnalytics: Promise<Awaited<ReturnType<typeof computeCompanyAiAnalyticsUncached>>> | null = null;
const allowCrossRequestInflightPromise = typeof Bun !== "undefined";

async function computeCompanyAiAnalytics() {
  if (cachedCompanyAnalytics && cachedCompanyAnalytics.expiresAt > Date.now()) {
    return cachedCompanyAnalytics.value;
  }
  // Di Cloudflare Workers, dilarang keras berbagi Promise in-flight antar request
  // (memicu error 500 handle_cross_request_promise_resolution jika request pertama selesai/terputus).
  if (!allowCrossRequestInflightPromise) {
    try {
      const result = await computeCompanyAiAnalyticsUncached();
      cachedCompanyAnalytics = { expiresAt: Date.now() + 15_000, value: result };
      return result;
    } catch (error) {
      if (cachedCompanyAnalytics) return cachedCompanyAnalytics.value;
      throw error;
    }
  }
  if (inflightCompanyAnalytics) {
    return inflightCompanyAnalytics;
  }
  inflightCompanyAnalytics = computeCompanyAiAnalyticsUncached()
    .then((result) => {
      cachedCompanyAnalytics = { expiresAt: Date.now() + 15_000, value: result };
      return result;
    })
    .catch((error) => {
      if (cachedCompanyAnalytics) {
        return cachedCompanyAnalytics.value;
      }
      throw error;
    })
    .finally(() => {
      inflightCompanyAnalytics = null;
    });
  return inflightCompanyAnalytics;
}

async function computeCompanyAiAnalyticsUncached() {
  const [frequentStockouts, recommendations, [salesSummary], branchStockDetails] = await Promise.all([
    // 1. Existing frequentStockouts for backwards-compatibility
    retryTransientRead(() =>
      db.execute(sql`
        SELECT ps.partner_id, pa.name AS partner_name, ps.product_id,
          pr.name AS product_name, ps.current_qty, ps.par_level,
          COUNT(*) FILTER (WHERE sl.qty_after <= GREATEST(10, ps.par_level * 0.2))::int AS critical_log_count
        FROM partner_stocks ps
        JOIN partners pa ON pa.id = ps.partner_id AND pa.is_active = true
        JOIN products pr ON pr.id = ps.product_id AND pr.is_active = true
        LEFT JOIN stock_logs sl ON sl.partner_id = ps.partner_id
          AND sl.product_id = ps.product_id
          AND sl.created_at >= NOW() - INTERVAL '30 days'
        GROUP BY ps.partner_id, pa.name, ps.product_id, pr.name, ps.current_qty, ps.par_level
        HAVING ps.current_qty < ps.par_level * 0.2
          OR (COUNT(*) FILTER (WHERE sl.qty_after <= GREATEST(10, ps.par_level * 0.2))) > 0
        ORDER BY critical_log_count DESC, ps.current_qty ASC
        LIMIT 100
      `),
    ),

    // 2. Existing recommendations
    retryTransientRead(() =>
      db
        .select({
          partner_id: restockRecommendations.partner_id,
          partner_name: partners.name,
          product_id: restockRecommendations.product_id,
          product_name: products.name,
          forecast_qty: restockRecommendations.forecast_qty,
          suggested_qty: restockRecommendations.suggested_qty,
          days_of_cover: restockRecommendations.days_of_cover,
          model_version: restockRecommendations.model_version,
          metadata: restockRecommendations.metadata,
          generated_at: restockRecommendations.generated_at,
        })
        .from(restockRecommendations)
        .innerJoin(partners, eq(restockRecommendations.partner_id, partners.id))
        .innerJoin(products, eq(restockRecommendations.product_id, products.id))
        .orderBy(desc(restockRecommendations.generated_at))
        .limit(200),
    ),

    // 3. Overall 3-Pillar Aggregates (Sales & Restock Fulfillment)
    retryTransientRead(() =>
      db.execute(sql<{
        total_7d: number;
        total_prev_7d: number;
        fulfillment_rate: number;
      }>`
        SELECT
          COALESCE((
            SELECT SUM(qty_before - qty_after)
            FROM stock_logs
            WHERE source = 'manual_update'
              AND created_at >= NOW() - INTERVAL '7 days'
              AND qty_before > qty_after
          ), 0)::int as total_7d,
          COALESCE((
            SELECT SUM(qty_before - qty_after)
            FROM stock_logs
            WHERE source = 'manual_update'
              AND created_at >= NOW() - INTERVAL '14 days'
              AND created_at < NOW() - INTERVAL '7 days'
              AND qty_before > qty_after
          ), 0)::int as total_prev_7d,
          COALESCE((
            SELECT (SUM(oi.qty_approved)::float / NULLIF(SUM(oi.qty_requested), 0)::float) * 100
            FROM order_items oi
            JOIN orders o ON o.id = oi.order_id
            WHERE o.created_at >= NOW() - INTERVAL '30 days'
              AND o.status::text IN ('disetujui', 'dipacking', 'dalam_pengiriman', 'selesai')
          ), 100.0)::float as fulfillment_rate
      `),
    ),

    // 4. Detailed Branch Stocks & Consumption Velocity
    retryTransientRead(() =>
      db.execute<{
        partner_id: string;
        partner_name: string;
        partner_type: string;
        product_id: string;
        product_name: string;
        product_sku: string;
        current_qty: number;
        par_level: number;
        weekly_consumption: number;
        critical_frequency: number;
        has_active_order: boolean;
      }>(sql`
        WITH sales_7d AS (
          SELECT partner_id, product_id,
            COALESCE(SUM(qty_before - qty_after), 0)::int as sold_7d
          FROM stock_logs
          WHERE source = 'manual_update'
            AND created_at >= NOW() - INTERVAL '7 days'
            AND qty_before > qty_after
          GROUP BY partner_id, product_id
        ),
        crit_logs AS (
          SELECT ps.partner_id, ps.product_id,
            COUNT(sl.id)::int as critical_count
          FROM partner_stocks ps
          LEFT JOIN stock_logs sl ON sl.partner_id = ps.partner_id
            AND sl.product_id = ps.product_id
            AND sl.created_at >= NOW() - INTERVAL '30 days'
            AND sl.qty_after <= GREATEST(10, ps.par_level * 0.2)
          GROUP BY ps.partner_id, ps.product_id
        ),
        active_orders AS (
          SELECT DISTINCT partner_id
          FROM orders
          WHERE status::text IN ('ditunda', 'diproses', 'disetujui', 'dipacking', 'dalam_pengiriman')
        )
        SELECT ps.partner_id, pa.name as partner_name, pa.type as partner_type,
          ps.product_id, pr.name as product_name, pr.sku as product_sku,
          ps.current_qty, ps.par_level,
          COALESCE(s7.sold_7d, 0)::int as weekly_consumption,
          COALESCE(cl.critical_count, 0)::int as critical_frequency,
          (ao.partner_id IS NOT NULL) as has_active_order
        FROM partner_stocks ps
        JOIN partners pa ON pa.id = ps.partner_id AND pa.is_active = true
        JOIN products pr ON pr.id = ps.product_id AND pr.is_active = true
        LEFT JOIN sales_7d s7 ON s7.partner_id = ps.partner_id AND s7.product_id = ps.product_id
        LEFT JOIN crit_logs cl ON cl.partner_id = ps.partner_id AND cl.product_id = ps.product_id
        LEFT JOIN active_orders ao ON ao.partner_id = ps.partner_id
      `),
    ),
  ]);

  const totalSales7d = Number(salesSummary?.total_7d ?? 0);
  const totalSalesPrev7d = Number(salesSummary?.total_prev_7d ?? 0);
  const fulfillmentRate = Number(Number(salesSummary?.fulfillment_rate ?? 100).toFixed(1));
  const salesGrowthPct = totalSalesPrev7d > 0
    ? Number((((totalSales7d - totalSalesPrev7d) / totalSalesPrev7d) * 100).toFixed(1))
    : 0;

  const fastMovingProducts: Array<{
    partner_id: string;
    partner_name: string;
    partner_type: string;
    product_id: string;
    product_name: string;
    product_sku: string;
    current_qty: number;
    par_level: number;
    weekly_consumption: number;
    daily_velocity: number;
    critical_frequency: number;
    turnover_rate: number;
    suggested_par_level: number;
    par_delta: number;
    reason: string;
  }> = [];

  const stockoutDeficitAnalysis: Array<{
    partner_id: string;
    partner_name: string;
    partner_type: string;
    product_id: string;
    product_name: string;
    current_qty: number;
    par_level: number;
    days_of_cover: number;
    critical_frequency: number;
    root_cause: 'UNDER_CAPACITY' | 'LATE_REORDER' | 'SUPPLY_DEFICIT';
    root_cause_label: string;
    risk_level: 'DARURAT' | 'WASPADA';
    action_recommendation: string;
  }> = [];

  for (const row of branchStockDetails) {
    const currentQty = Number(row.current_qty);
    const parLevel = Number(row.par_level);
    const weeklyConsumption = Number(row.weekly_consumption);
    const dailyVelocity = Number((weeklyConsumption / 7).toFixed(2));
    const critFreq = Number(row.critical_frequency);
    const turnoverRate = parLevel > 0 ? Number(((weeklyConsumption / parLevel) * 100).toFixed(1)) : 0;
    const daysOfCover = dailyVelocity > 0 ? Number((currentQty / dailyVelocity).toFixed(1)) : (currentQty > 0 ? 99 : 0);

    // Hitung Par Level Dinamis AI dari lead time dan safety stock.
    const safetyStock = Math.max(5, Math.round(dailyVelocity * 2));
    const suggestedPar = Math.max(1, Math.ceil(dailyVelocity * 6 + safetyStock));
    const parDelta = suggestedPar - parLevel;

    // Deteksi Fast Moving (Kritis = Laris)
    const isFastMoving = (turnoverRate >= 50 || critFreq >= 2) && dailyVelocity >= 1;
    if (isFastMoving || parDelta > 0) {
      fastMovingProducts.push({
        partner_id: row.partner_id,
        partner_name: row.partner_name,
        partner_type: row.partner_type,
        product_id: row.product_id,
        product_name: row.product_name,
        product_sku: row.product_sku,
        current_qty: currentQty,
        par_level: parLevel,
        weekly_consumption: weeklyConsumption,
        daily_velocity: dailyVelocity,
        critical_frequency: critFreq,
        turnover_rate: turnoverRate,
        suggested_par_level: suggestedPar,
        par_delta: parDelta,
        reason: parDelta > 0
          ? `Barang sangat laku (terjual ${weeklyConsumption} pcs/minggu). Tingkatkan pasokan restok karena ${critFreq}x berstatus kritis. Saran pasokan: ${suggestedPar} pcs.`
          : `Perputaran barang cepat (terjual ${weeklyConsumption} pcs/minggu).`,
      });
    }

    // Deteksi Defisit & Rawan Kehabisan Stok
    const isAtRisk = currentQty <= Math.max(10, parLevel * 0.2) || daysOfCover < 3 || critFreq >= 2;
    if (isAtRisk) {
      let rootCause: 'UNDER_CAPACITY' | 'LATE_REORDER' | 'SUPPLY_DEFICIT' = 'SUPPLY_DEFICIT';
      let rootCauseLabel = 'Fluktuasi Pasokan & Kebutuhan Darurat';
      let actionRec = 'Prioritaskan suplai darurat dari stok gudang pusat.';

      if (parLevel < Math.round(dailyVelocity * 6)) {
        rootCause = 'UNDER_CAPACITY';
        rootCauseLabel = 'Laju Penjualan Cepat (Tingkat Konsumsi Tinggi)';
        actionRec = `Laju penjualan sangat cepat (~${dailyVelocity} pcs/hari). Tambahkan suplai pesanan restok hingga minimal ${suggestedPar} pcs.`;
      } else if (!row.has_active_order && daysOfCover < 3) {
        rootCause = 'LATE_REORDER';
        rootCauseLabel = 'Keterlambatan Pesan Restok';
        actionRec = 'Stok mendekati habis dan belum ada pesanan aktif. Hubungi PIC cabang untuk segera order restok.';
      }

      stockoutDeficitAnalysis.push({
        partner_id: row.partner_id,
        partner_name: row.partner_name,
        partner_type: row.partner_type,
        product_id: row.product_id,
        product_name: row.product_name,
        current_qty: currentQty,
        par_level: parLevel,
        days_of_cover: daysOfCover,
        critical_frequency: critFreq,
        root_cause: rootCause,
        root_cause_label: rootCauseLabel,
        risk_level: (daysOfCover < 2 || currentQty <= 5) ? 'DARURAT' : 'WASPADA',
        action_recommendation: actionRec,
      });
    }
  }

  fastMovingProducts.sort((a, b) => b.par_delta - a.par_delta || b.critical_frequency - a.critical_frequency || b.weekly_consumption - a.weekly_consumption);
  stockoutDeficitAnalysis.sort((a, b) => (a.risk_level === 'DARURAT' ? -1 : 1) - (b.risk_level === 'DARURAT' ? -1 : 1) || a.days_of_cover - b.days_of_cover);

  const [factoryRows, topPerformers, hotspotRegions, rawStockRows] = await Promise.all([
    // 5. Factory Procurement Forecast
    retryTransientRead(() =>
      db.execute(sql<{
        product_id: string;
        product_name: string;
        product_sku: string;
        central_stock: number;
        weekly_demand: number;
      }>`
        SELECT pr.id as product_id, pr.name as product_name, pr.sku as product_sku,
          pr.central_stock,
          COALESCE(SUM(sl.qty_before - sl.qty_after), 0)::int as weekly_demand
        FROM products pr
        LEFT JOIN stock_logs sl ON sl.product_id = pr.id
          AND sl.source = 'manual_update'
          AND sl.created_at >= NOW() - INTERVAL '7 days'
          AND sl.qty_before > sl.qty_after
        WHERE pr.is_active = true
        GROUP BY pr.id, pr.name, pr.sku, pr.central_stock
        ORDER BY pr.name ASC
      `),
    ),
    retryTransientRead(() =>
      db.execute(sql<{ partner_name: string; region: string; weekly_units: number }>`
        SELECT p.name AS partner_name, COALESCE(p.regency_name, 'Tidak diketahui') AS region,
               SUM(GREATEST(0, sl.qty_before-sl.qty_after))::int AS weekly_units
        FROM stock_logs sl JOIN partners p ON p.id=sl.partner_id
        WHERE sl.source='manual_update' AND sl.created_at >= now()-interval '7 days'
        GROUP BY p.id ORDER BY weekly_units DESC LIMIT 5
      `),
    ),
    retryTransientRead(() =>
      db.execute(sql<{ region: string; deficit_units: number; partner_count: number }>`
        SELECT COALESCE(p.regency_name, 'Tidak diketahui') AS region,
               SUM(GREATEST(0, r.suggested_qty))::int AS deficit_units,
               COUNT(DISTINCT p.id)::int AS partner_count
        FROM restock_recommendations r JOIN partners p ON p.id=r.partner_id
        GROUP BY region ORDER BY deficit_units DESC LIMIT 3
      `),
    ),
    // 7. Real-Time Deep Multi-Factor Naive Bayes Stockout Analytics
    retryTransientRead(() =>
      db.execute(sql<RawStockAnalysisRow>`
        WITH recent_7d AS (
          SELECT partner_id, product_id,
            COALESCE(SUM(qty_before - qty_after), 0)::float / 7.0 AS adu_7d
          FROM stock_logs
          WHERE source = 'manual_update'
            AND qty_before > qty_after
            AND created_at >= NOW() - INTERVAL '7 days'
          GROUP BY partner_id, product_id
        ),
        historical_30d AS (
          SELECT partner_id, product_id,
            COALESCE(SUM(qty_before - qty_after), 0)::float / 23.0 AS adu_prev,
            COUNT(CASE WHEN qty_after <= 10 THEN 1 END)::int AS crit_count,
            COUNT(CASE WHEN qty_after = 0 THEN 1 END)::int AS zero_count
          FROM stock_logs
          WHERE source = 'manual_update'
            AND qty_before > qty_after
            AND created_at >= NOW() - INTERVAL '30 days'
            AND created_at < NOW() - INTERVAL '7 days'
          GROUP BY partner_id, product_id
        ),
        active_orders AS (
          SELECT DISTINCT o.partner_id, oi.product_id
          FROM orders o
          JOIN order_items oi ON oi.order_id = o.id
          WHERE o.status::text IN ('ditunda', 'diproses', 'disetujui', 'dipacking', 'dalam_pengiriman')
        )
        SELECT
          p.id::text AS partner_id,
          p.name AS partner_name,
          p.type::text AS partner_type,
          COALESCE(NULLIF(p.province_name, ''), 'Tidak diketahui') AS province_name,
          COALESCE(NULLIF(p.regency_name, ''), 'Tidak diketahui') AS regency_name,
          pr.id::text AS product_id,
          pr.name AS product_name,
          pr.sku AS product_sku,
          ps.current_qty::int AS current_qty,
          COALESCE(r7.adu_7d, 0.0)::float AS daily_velocity,
          COALESCE(h30.adu_prev, 0.0)::float AS prev_velocity,
          COALESCE(h30.crit_count, 0)::int AS critical_events,
          COALESCE(h30.zero_count, 0)::int AS zero_stock_events,
          CASE WHEN ao.product_id IS NOT NULL THEN 1 ELSE 0 END AS has_active_order
        FROM partners p
        JOIN partner_stocks ps ON ps.partner_id = p.id
        JOIN products pr ON pr.id = ps.product_id AND pr.is_active = true
        LEFT JOIN recent_7d r7 ON r7.partner_id = p.id AND r7.product_id = ps.product_id
        LEFT JOIN historical_30d h30 ON h30.partner_id = p.id AND h30.product_id = ps.product_id
        LEFT JOIN active_orders ao ON ao.partner_id = p.id AND ao.product_id = ps.product_id
        WHERE p.is_active = true
      `),
    ),
  ]);

  let totalCentralStock = 0;
  let totalWeeklyDemandAll = 0;

  const factoryProcurementForecast = factoryRows.map((row) => {
    const cStock = Number(row.central_stock);
    const wDemand = Number(row.weekly_demand);
    totalCentralStock += cStock;
    totalWeeklyDemandAll += wDemand;

    const dailyDem = wDemand > 0 ? wDemand / 7 : 0.5;
    const runoutDays = Number((cStock / dailyDem).toFixed(1));

    // Target buffer: Lead time pabrik 7 hari + 14 hari cadangan = 21 hari
    const targetBuffer = Math.round(dailyDem * 21);
    let suggestedBatch = Math.max(0, targetBuffer - cStock);
    if (suggestedBatch > 0) {
      suggestedBatch = Math.ceil(suggestedBatch / 50) * 50;
    }

    const urgency: 'CRITICAL' | 'WARNING' | 'HEALTHY' =
      runoutDays <= 7 ? 'CRITICAL' : runoutDays <= 14 ? 'WARNING' : 'HEALTHY';

    return {
      product_id: row.product_id,
      product_name: row.product_name,
      product_sku: row.product_sku,
      central_stock: cStock,
      total_partner_demand_weekly: wDemand,
      estimated_runout_days: runoutDays,
      suggested_factory_batch_order: suggestedBatch,
      urgency,
    };
  });

  factoryProcurementForecast.sort((a, b) => {
    const uA = a.urgency === 'CRITICAL' ? 0 : a.urgency === 'WARNING' ? 1 : 2;
    const uB = b.urgency === 'CRITICAL' ? 0 : b.urgency === 'WARNING' ? 1 : 2;
    return uA - uB || a.estimated_runout_days - b.estimated_runout_days;
  });

  const dailyDemandAll = totalWeeklyDemandAll > 0 ? totalWeeklyDemandAll / 7 : 1;
  const centralStockHealthDays = Number((totalCentralStock / dailyDemandAll).toFixed(1));

  // 6. AI Digest
  const topFast = fastMovingProducts[0];
  const criticalProcure = factoryProcurementForecast.filter(f => f.urgency === 'CRITICAL');

  const procurementText = criticalProcure.length > 0
    ? `Perhatian: ${criticalProcure.length} produk (${criticalProcure.slice(0, 2).map(p => p.product_name).join(', ')}) memiliki stok gudang pusat ≤ 7 hari. Segera order batch produksi pabrik.`
    : `Kesiapan stok gudang pusat dalam kondisi sehat (daya tahan rata-rata ${centralStockHealthDays} hari).`;

  const aiDigest = {
    headline: `Perkembangan Bisnis: ${totalSales7d} pcs Terjual Minggu Ini (${salesGrowthPct >= 0 ? '+' : ''}${salesGrowthPct}%)`,
    sales_insight: topFast
      ? `Produk berstatus sering kritis terbukti merupakan produk paling laris. Contoh: ${topFast.product_name} di ${topFast.partner_name} mencatatkan penjualan ${topFast.weekly_consumption} pcs/minggu. Tinjau kembali buffer minimal dan jadwal pasokannya.`
      : `Konsumsi produk di seluruh mitra terpantau stabil.`,
    restock_insight: `Tingkat pemenuhan pesanan restok jaringan mencapai ${fulfillmentRate}% dari seluruh permohonan cabang.`,
    procurement_insight: procurementText,
    generated_at: new Date().toISOString(),
  };

  const naiveBayesResult = computeDeepNaiveBayes(rawStockRows as unknown as RawStockAnalysisRow[]);
  const regionalActivity = await getRegionalActivity(naiveBayesResult);

  return {
    engine_status: {
      is_active: true,
      last_run_at: recommendations[0]?.generated_at ?? new Date().toISOString(),
      version: 'v2.0-ai-company-analytics',
    },
    kpi_summary: {
      weekly_sales_units: totalSales7d,
      sales_growth_percentage: salesGrowthPct,
      restock_fulfillment_rate: fulfillmentRate,
      central_stock_health_days: centralStockHealthDays,
      critical_high_turnover_count: fastMovingProducts.length,
      stockout_risk_count: stockoutDeficitAnalysis.length,
    },
    fast_moving_products: fastMovingProducts.slice(0, 30),
    stockout_deficit_analysis: stockoutDeficitAnalysis.slice(0, 30),
    factory_procurement_forecast: factoryProcurementForecast,
    frequent_stockouts: frequentStockouts,
    recommendations,
    market_hotspots: { top_performers: topPerformers, regions: hotspotRegions },
    regional_activity: regionalActivity,
    naive_bayes_analysis: naiveBayesResult,
    ai_digest: aiDigest,
  };
}
