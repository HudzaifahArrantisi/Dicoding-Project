import { stat } from "node:fs/promises";
import { activeArtifact, activeRunId } from "../../lib/analysis-artifacts";
import { getStoredModelTimestamp, readActiveArtifact, readArtifactForRun } from "../../lib/analysis-storage";

export interface WeeklyFacts {
  metadata: { generated_at: string; period_days: number; model_version: string; start_date?: string; end_date?: string; source_run_id?: string; source_generated_at?: string; regional_generated_at?: string };
  central_warehouse: { total_stock_units: number; products: Array<{ id: string; name: string; sku: string; central_stock: number; category: string }> };
  network_sales: {
    total_sold_7d: number; total_sold_prev_7d: number; sales_growth_percentage: number | null;
    restock_fulfillment_rate: number | null; central_stock_health_days: number | null;
    requested_restock_units: number; approved_restock_units: number;
  };
  top_performers_partners: Array<{ rank: number; partner_name: string; region: string; weekly_units: number; percentage: number }>;
  top_log_partners?: Array<{ rank: number; partner_name: string; region: string; log_count: number; manual_report_count: number }>;
  top_selling_products: Array<{ rank: number; product_name: string; category: string; weekly_units: number; share_pct: number }>;
  top_selling_categories: Array<{ category: string; weekly_units: number; share_pct: number }>;
  regional_hotspots: Array<{ region: string; province: string; status: string; active_partners: number; weekly_units: number; stockout_probability: number; urgency: string; recommended_action: string }>;
}

export async function loadWeeklyFacts(runId?: string): Promise<WeeklyFacts | null> {
  try {
    const raw = runId ? await readArtifactForRun(runId, "facts") : await readActiveArtifact("facts");
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") throw new Error("Snapshot fakta bukan objek");
    const facts = value as WeeklyFacts;
    if (!facts.metadata?.generated_at || !Number.isFinite(Date.parse(facts.metadata.generated_at)) ||
      !Array.isArray(facts.central_warehouse?.products) ||
      !Number.isFinite(facts.central_warehouse.total_stock_units) ||
      !Array.isArray(facts.top_selling_products) || !Array.isArray(facts.top_performers_partners) ||
      !Array.isArray(facts.regional_hotspots)) throw new Error("Format snapshot fakta tidak valid");
    return facts;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function getModelSyncStatus(facts: WeeklyFacts | null) {
  if (typeof Bun === "undefined") {
    const trainedAt = await getStoredModelTimestamp();
    return { trained_at: trainedAt?.toISOString() ?? null,
      synchronized: Boolean(facts && trainedAt && trainedAt.getTime() >= Date.parse(facts.metadata.generated_at)) };
  }
  try {
    const model = await stat(activeRunId() ? activeArtifact("model") : process.env.DAISUKI_MODEL_PATH || activeArtifact("model"));
    return { trained_at: model.mtime.toISOString(), synchronized: Boolean(facts && model.mtimeMs >= Date.parse(facts.metadata.generated_at)) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      const trainedAt = await getStoredModelTimestamp();
      return { trained_at: trainedAt?.toISOString() ?? null,
        synchronized: Boolean(facts && trainedAt && trainedAt.getTime() >= Date.parse(facts.metadata.generated_at)) };
    }
    throw error;
  }
}
