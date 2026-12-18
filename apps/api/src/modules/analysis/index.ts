import { Elysia, t } from "elysia";
import { readFile } from "node:fs/promises";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../../db/client";
import { analysisRuns, auditLogs, users } from "../../db/schema";
import { getAuthUser } from "../../plugins/auth";
import { hashPassword } from "../../lib/password";
import { dataScienceRunDir } from "../../lib/analysis-artifacts";
import { approveAnalysisRun, createAnalysisDraft, listAnalysisRuns, processAnalysisRun, rollbackAnalysisRun } from "../../lib/analysis-runs";
import { deleteAdminRawReference, getActiveRunId, listRawReferences, loadArtifact, readActiveDataScienceArtifact, saveRawReference } from "../../lib/analysis-storage";

function validPeriod(start: string, end: string): boolean {
  const pattern = /^\d{4}-\d{2}-\d{2}$/;
  const first = new Date(start + "T00:00:00Z");
  const last = new Date(end + "T00:00:00Z");
  if (!pattern.test(start) || !pattern.test(end) || !Number.isFinite(first.getTime()) ||
    !Number.isFinite(last.getTime()) || first.toISOString().slice(0, 10) !== start ||
    last.toISOString().slice(0, 10) !== end) return false;
  const days = (last.getTime() - first.getTime()) / 86_400_000;
  const todayJakarta = new Date(Date.now() + 7 * 60 * 60_000).toISOString().slice(0, 10);
  return days >= 0 && days <= 30 && end <= todayJakarta;
}

export const analysisModule = new Elysia({ prefix: "/analysis" })
  .get("/raw-references", async ({ headers, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role !== "admin") { set.status = 403; return { error: "Hanya Admin dapat melihat referensi mentah" }; }
    return { files: await listRawReferences() };
  })
  .post("/raw-references", async ({ headers, body, request, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role !== "admin") { set.status = 403; return { error: "Hanya Admin dapat mengunggah referensi mentah" }; }
    const declaredSize = Number(headers["content-length"] ?? 0);
    if (declaredSize > 11 * 1024 * 1024) { set.status = 413; return { error: "Ukuran unggahan melebihi 10 MB" }; }
    if (!headers["content-type"]?.startsWith("multipart/form-data")) {
      set.status = 415; return { error: "Gunakan unggahan multipart/form-data" };
    }
    const parsedFile =
      body && typeof body === "object" && "file" in body
        ? (body as Record<string, unknown>).file
        : undefined;
    const file = parsedFile instanceof File
      ? parsedFile
      : request.bodyUsed
        ? null
        : (await request.formData()).get("file");
    if (!(file instanceof File)) { set.status = 422; return { error: "Pilih satu file untuk diunggah" }; }
    try {
      const saved = await saveRawReference(file, user.userId);
      await db.insert(auditLogs).values({ actor_id: user.userId, action: "raw_reference_uploaded",
        target_type: "raw_reference", target_id: saved.id });
      set.status = 201;
      return { file: saved };
    } catch (error) {
      if (error instanceof SyntaxError || error instanceof TypeError ||
        (error instanceof Error && /file|PDF|DOCX|JSON|UTF-8|MB/.test(error.message))) {
        set.status = 422;
        return { error: error instanceof Error ? error.message : "File tidak valid" };
      }
      throw error;
    }
  })
  .delete("/raw-references/:id", async ({ headers, params, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role !== "admin") { set.status = 403; return { error: "Hanya Admin dapat menghapus referensi mentah" }; }
    const deleted = await deleteAdminRawReference(params.id, user.userId);
    if (!deleted) { set.status = 404; return { error: "Unggahan Admin tidak ditemukan" }; }
    return { deleted: true, id: deleted.id };
  }, { params: t.Object({ id: t.String({ format: "uuid" }) }) })
  .get("/weekly-absorption-matrix", async ({ headers, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role === "mitra") { set.status = 403; return { error: "Forbidden" }; }
    const content = await readActiveDataScienceArtifact("weekly_absorption_matrix.json");
    if (!content) { set.status = 404; return { error: "Matriks penyerapan produk mingguan belum tersedia" }; }
    return JSON.parse(content);
  })
  .get("/operational-insight", async ({ headers, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role === "mitra") { set.status = 403; return { error: "Forbidden" }; }
    const content = await readActiveDataScienceArtifact("operational_insight.json");
    if (!content) { set.status = 404; return { error: "Ringkasan operational insight belum tersedia" }; }
    return JSON.parse(content);
  })
  .get("/partner-clustering-evaluation", async ({ headers, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role === "mitra") { set.status = 403; return { error: "Forbidden" }; }
    const content = await readActiveDataScienceArtifact("partner_clustering_evaluation.json");
    if (!content) { set.status = 404; return { error: "Evaluasi clustering mitra belum tersedia" }; }
    return JSON.parse(content);
  })
  .get("/runs", async ({ headers, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role === "mitra") { set.status = 403; return { error: "Forbidden" }; }
    return { runs: await listAnalysisRuns(), active_run_id: await getActiveRunId() };
  })
  .get("/graph/status", async ({ headers, set }) => {
    const [user, runs, activeRunId] = await Promise.all([
      getAuthUser(headers),
      db.select({
        id: analysisRuns.id,
        start_date: analysisRuns.start_date,
        end_date: analysisRuns.end_date,
        status: analysisRuns.status,
        created_at: analysisRuns.created_at,
        published_at: analysisRuns.published_at,
        current_step: analysisRuns.current_step,
        steps: analysisRuns.steps,
        is_active: analysisRuns.is_active,
      }).from(analysisRuns).orderBy(desc(analysisRuns.created_at)).limit(30),
      getActiveRunId(),
    ]);
    set.headers["Cache-Control"] = "no-store";
    return {
      server_time: new Date().toISOString(),
      active_run_id: activeRunId,
      runs,
      viewer_role: user && ["admin", "data_science", "ai_engineer"].includes(user.role) ? user.role : null,
    };
  })
  .get("/runs/:id/artifacts", async ({ headers, params, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role === "mitra") { set.status = 403; return { error: "Forbidden" }; }
    const [run] = await db.select({ status: analysisRuns.status, manifest: analysisRuns.manifest })
      .from(analysisRuns).where(eq(analysisRuns.id, params.id)).limit(1);
    if (!run) { set.status = 404; return { error: "Run tidak ditemukan" }; }
    const directory = dataScienceRunDir(params.id);
    try {
      const readOptional = async (name: string): Promise<string | null> => {
        try {
          const stored = await loadArtifact(params.id, name);
          return stored ? stored.toString("utf8") : await readFile(`${directory}/${name}`, "utf8");
        } catch {
          return null;
        }
      };
      const manifestRaw = await readOptional("manifest.json");
      const allDataRaw = await readOptional("category_all_data.json");
      const legacyJsonRaw = allDataRaw ? null : await readOptional("weekly_analytics_summary.json");
      const primaryJsonRaw = allDataRaw ?? legacyJsonRaw;
      const csvRaw = (await readOptional("category_all_data_clean.csv")) ?? (await readOptional("cleaned_inventory_summary.csv"));
      const markdown = (await readOptional("weekly_analytics_report.md")) ?? "";
      const logsCsvRaw = await readOptional("cleaned_stock_logs.csv");
      if (!manifestRaw || !primaryJsonRaw || !csvRaw) {
        set.status = 404;
        return { error: "Artefak laporan belum tersedia" };
      }
      const parsedJson = JSON.parse(primaryJsonRaw) as Record<string, unknown>;
      const meta = (parsedJson.metadata ?? {}) as Record<string, unknown>;
      const startDate = String(parsedJson.start_date ?? meta.start_date ?? "");
      const endDate = String(parsedJson.end_date ?? meta.end_date ?? "");
      const generatedAt = String(parsedJson.generated_at ?? meta.generated_at ?? "");
      const loadCategory = async (key: "products" | "partners" | "regions" | "reporting") => {
        const stored = await readOptional(`category_${key}.json`);
        if (stored) return JSON.parse(stored);
        return {
          category: key,
          generated_at: generatedAt,
          start_date: startDate,
          end_date: endDate,
          items: Array.isArray(parsedJson[key]) ? parsedJson[key] : [],
        };
      };
      const [products, partners, regions, reporting] = await Promise.all([
        loadCategory("products"),
        loadCategory("partners"),
        loadCategory("regions"),
        loadCategory("reporting"),
      ]);
      const allDataCategory = allDataRaw
        ? JSON.parse(allDataRaw)
        : Array.isArray(parsedJson.all_data)
          ? { category: "all_data", start_date: startDate, end_date: endDate, items: parsedJson.all_data }
          : undefined;
      return {
        status: run.status,
        manifest: JSON.parse(manifestRaw),
        json: parsedJson,
        csv_preview: csvRaw.split(/\r?\n/).slice(0, 16).join("\n"),
        logs_csv_preview: logsCsvRaw ? logsCsvRaw.split(/\r?\n/).slice(0, 16).join("\n") : null,
        markdown,
        categories: {
          products,
          partners,
          regions,
          reporting,
          ...(allDataCategory ? { all_data: allDataCategory } : {}),
        },
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") { set.status = 404; return { error: "Artefak laporan belum tersedia" }; }
      throw error;
    }
  }, { params: t.Object({ id: t.String({ format: "uuid" }) }) })
  .post("/runs", async ({ headers, body, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role !== "data_science" && user.role !== "admin") { set.status = 403; return { error: "Hanya Admin atau Data Science dapat membuat laporan" }; }
    if (!validPeriod(body.start_date, body.end_date)) {
      set.status = 422; return { error: "Periode harus tanggal valid, maksimal 31 hari, dan tidak boleh di masa depan" };
    }
    const [activeSamePeriod] = await db.select({ id: analysisRuns.id, status: analysisRuns.status })
      .from(analysisRuns)
      .where(and(
        eq(analysisRuns.start_date, body.start_date),
        eq(analysisRuns.end_date, body.end_date),
        inArray(analysisRuns.status, ["creating", "processing"]),
      )).limit(1);
    if (activeSamePeriod) {
      set.status = 409;
      return { error: "Analisis untuk periode ini masih berjalan. Tunggu sampai selesai." };
    }
    const id = await createAnalysisDraft(body.start_date, body.end_date, user.userId, { async: true });
    set.status = 202;
    return { id, status: "creating" };
  }, { body: t.Object({ start_date: t.String(), end_date: t.String() }) })
  .post("/runs/:id/approve", async ({ headers, params, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role !== "admin") { set.status = 403; return { error: "Hanya Admin dapat menyetujui laporan" }; }
    const run = await approveAnalysisRun(params.id, user.userId);
    if (!run) { set.status = 409; return { error: "Run tidak berstatus draft" }; }
    return { id: run.id, status: run.status };
  }, { params: t.Object({ id: t.String({ format: "uuid" }) }) })
  .post("/runs/:id/reject", async ({ headers, params, body, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role !== "admin") { set.status = 403; return { error: "Hanya Admin dapat menolak laporan" }; }
    const [run] = await db.update(analysisRuns).set({ status: "rejected", error: body.reason })
      .where(and(eq(analysisRuns.id, params.id), inArray(analysisRuns.status, ["draft", "approved"]))).returning();
    if (!run) { set.status = 409; return { error: "Run tidak dapat ditolak" }; }
    await db.insert(auditLogs).values({ actor_id: user.userId, action: "analysis_rejected",
      target_type: "analysis_run", target_id: params.id });
    return { id: run.id, status: run.status };
  }, { params: t.Object({ id: t.String({ format: "uuid" }) }), body: t.Object({ reason: t.String({ minLength: 3, maxLength: 500 }) }) })
  .post("/runs/:id/process", async ({ headers, params, body, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role !== "ai_engineer" && user.role !== "admin") { set.status = 403; return { error: "Hanya Admin atau AI Engineer dapat memproses laporan" }; }
    const [run] = await db.select({
      status: analysisRuns.status,
      manifest: analysisRuns.manifest,
      approved_by: analysisRuns.approved_by,
      error: analysisRuns.error,
    }).from(analysisRuns).where(eq(analysisRuns.id, params.id)).limit(1);
    if (!run) { set.status = 404; return { error: "Run analisis tidak ditemukan" }; }
    if (run.status === "draft") {
      if (user.role !== "admin") { set.status = 409; return { error: "Run belum disetujui Admin" }; }
      await approveAnalysisRun(params.id, user.userId);
    } else if (run.status === "failed") {
      if (!run.manifest) {
        set.status = 409;
        return { error: "Draft analisis gagal dibuat sebelumnya. Silakan buat analisis baru." };
      }
      if (user.role !== "admin" && !run.approved_by) {
        set.status = 409;
        return { error: "Run belum disetujui Admin" };
      }
      await db.update(analysisRuns).set({
        status: "approved",
        approved_by: run.approved_by ?? user.userId,
        approved_at: new Date(),
        error: null,
        current_step: null,
      }).where(and(eq(analysisRuns.id, params.id), eq(analysisRuns.status, "failed")));
    } else if (run.status === "processing") {
      set.status = 409;
      return { error: "Analisis AI untuk run ini sedang berjalan" };
    } else if (run.status === "published") {
      set.status = 409;
      return { error: "Run analisis ini sudah selesai dipublikasikan" };
    } else if (run.status === "creating") {
      set.status = 409;
      return { error: "Laporan Data Science masih dibuat. Tunggu hingga selesai." };
    } else if (run.status === "rejected") {
      set.status = 409;
      return { error: "Run analisis ini telah ditolak" };
    } else if (run.status !== "approved") {
      set.status = 409;
      return { error: `Status run (${run.status}) tidak dapat diproses` };
    }
    try {
      await processAnalysisRun(params.id, user.userId, body?.training_source);
    } catch (error) {
      console.error("[ANALYSIS] Gagal memulai proses analisis:", error instanceof Error ? error.message : error);
      set.status = 502;
      return { error: "Layanan analisis & training sedang tidak dapat diproses. Silakan coba lagi sebentar." };
    }
    set.status = 202;
    return { id: params.id, status: "processing" };
  }, { params: t.Object({ id: t.String({ format: "uuid" }) }),
    body: t.Optional(t.Object({ training_source: t.Optional(t.Union([t.Literal("analysis"), t.Literal("raw_references")])) })) })
  .post("/runs/:id/rollback", async ({ headers, params, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role !== "admin") { set.status = 403; return { error: "Hanya Admin dapat mengembalikan hasil" }; }
    if (!await rollbackAnalysisRun(params.id, user.userId)) {
      set.status = 409; return { error: "Run belum pernah dipublikasikan" };
    }
    return { id: params.id, status: "published", is_active: true };
  }, { params: t.Object({ id: t.String({ format: "uuid" }) }) })
  .post("/team-users", async ({ headers, body, set }) => {
    const user = await getAuthUser(headers);
    if (!user) { set.status = 401; return { error: "Unauthorized" }; }
    if (user.role !== "admin") { set.status = 403; return { error: "Hanya Admin dapat membuat akun tim" }; }
    const hash = await hashPassword(body.password);
    const [created] = await db.insert(users).values({
      email: body.email.toLowerCase().trim(), full_name: body.full_name.trim(),
      password_hash: hash, role: body.role, partner_id: null,
    }).onConflictDoNothing({ target: users.email }).returning({ id: users.id, email: users.email, role: users.role });
    if (!created) { set.status = 409; return { error: "Email sudah digunakan" }; }
    await db.insert(auditLogs).values({ actor_id: user.userId, action: "analysis_team_user_created",
      target_type: "user", target_id: created.id });
    set.status = 201;
    return created;
  }, { body: t.Object({
    email: t.String({ format: "email" }), full_name: t.String({ minLength: 2, maxLength: 120 }),
    password: t.String({ minLength: 12, maxLength: 128 }),
    role: t.Union([t.Literal("data_science"), t.Literal("ai_engineer")]),
  }) });
