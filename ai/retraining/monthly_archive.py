"""Long-term monthly archive builder for Daisuki model (daisuki.pkl) and Cloudflare KV.

Aggregates ALL historical months directly from PostgreSQL (`stock_logs` + `analysis_runs` /
`analysis_run_artifacts`) so that both local Python `daisuki.pkl` and Cloudflare Workers KV
preserve real monthly sales, omzet, logs, and Naive Bayes stockout probability history beyond
the latest 7-day analysis snapshot.
"""

from __future__ import annotations

import json
import os
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

MONTH_NAMES_ID = (
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
)
RETAIL_PRICE_SEBLAK = 27_500
RETAIL_PRICE_OTHER = 25_000
OFFICIAL_PRODUCTS = (
    "Seblak Jadul Instan",
    "Basreng Daun Jeruk",
    "Makaroni Daun Jeruk",
    "Keripik Pisang Rasa Coklat",
)


def _month_label(ym: str) -> str:
    try:
        year_str, month_str = ym.split("-")
        return f"{MONTH_NAMES_ID[int(month_str) - 1]} {int(year_str)}"
    except (ValueError, IndexError):
        return ym


def _unit_price(product_name: str) -> int:
    return RETAIL_PRICE_SEBLAK if "seblak" in product_name.casefold() else RETAIL_PRICE_OTHER


def _fmt_rp(amount: int | float) -> str:
    return f"Rp{int(round(float(amount))):,}".replace(",", ".")


def _resolve_database_url(explicit: str | None = None) -> str | None:
    if explicit and explicit.strip():
        return explicit.strip()
    for key in ("DATABASE_URL", "ANALYSIS_DATABASE_URL"):
        val = (os.getenv(key) or "").strip()
        if val:
            return val
    root = Path(__file__).resolve().parents[2]
    for candidate in (root / "apps" / "api" / ".env", root / "ai" / ".env"):
        if not candidate.exists():
            continue
        for line in candidate.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, _, v = line.partition("=")
            if k.strip() == "DATABASE_URL" and v.strip():
                return v.strip().strip("'\"")
    return None


def _summarize_probabilities_by_month(run_rows: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Aggregate published Naive Bayes regional_stockout_insights.json per month (YYYY-MM)."""
    buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in run_rows:
        payload = row.get("payload")
        if not isinstance(payload, dict):
            continue
        start_date = str(row.get("start_date") or "")
        end_date = str(row.get("end_date") or "")
        if len(start_date) < 7 or len(end_date) < 7:
            continue
        months = sorted({start_date[:7], end_date[:7]})
        for ym in months:
            buckets[ym].append({
                "period": f"{start_date} sampai {end_date}",
                "published_at": str(row.get("published_at") or ""),
                "summary": payload.get("summary") or {},
                "regional_rankings": payload.get("regional_rankings") or [],
            })

    result: dict[str, dict[str, Any]] = {}
    for ym, entries in buckets.items():
        # Use the latest published run in that month as representative snapshot, plus list all covered periods.
        entries.sort(key=lambda item: item["published_at"], reverse=True)
        latest = entries[0]
        rankings = latest["regional_rankings"] if isinstance(latest["regional_rankings"], list) else []
        summary = latest["summary"] if isinstance(latest["summary"], dict) else {}

        avg_probs = [float(r.get("average_stockout_probability", 0.0)) for r in rankings if isinstance(r, dict)]
        peak_probs = [float(r.get("peak_stockout_probability", 0.0)) for r in rankings if isinstance(r, dict)]
        top_regions = [
            {
                "region": str(r.get("regency_name") or ""),
                "province": str(r.get("province_name") or ""),
                "zone": str(r.get("regional_zone") or ""),
                "peak_stockout_probability": round(float(r.get("peak_stockout_probability", 0.0)), 1),
                "average_stockout_probability": round(float(r.get("average_stockout_probability", 0.0)), 1),
            }
            for r in rankings[:5]
            if isinstance(r, dict)
        ]

        result[ym] = {
            "available": True,
            "runs_count": len(entries),
            "latest_period": latest["period"],
            "covered_periods": sorted({e["period"] for e in entries}),
            "red_zone_regions_count": int(summary.get("red_zone_regions_count", 0)),
            "yellow_zone_regions_count": int(summary.get("yellow_zone_regions_count", 0)),
            "green_zone_regions_count": int(summary.get("green_zone_regions_count", 0)),
            "high_risk_items_count": int(summary.get("high_risk_items_count", 0)),
            "total_items_analyzed": int(summary.get("total_items_analyzed", 0)),
            "average_stockout_probability": round(sum(avg_probs) / len(avg_probs), 1) if avg_probs else 0.0,
            "peak_stockout_probability": round(max(peak_probs), 1) if peak_probs else 0.0,
            "top_risk_regions": top_regions,
        }
    return result


def build_monthly_archive_from_db(database_url: str | None = None) -> list[dict[str, Any]]:
    """Build complete per-month archive entries from PostgreSQL stock_logs + analysis_runs."""
    db_url = _resolve_database_url(database_url)
    if not db_url:
        return []
    try:
        import psycopg
        from psycopg.rows import dict_row
    except ImportError:
        return []

    with psycopg.connect(db_url, row_factory=dict_row, connect_timeout=15) as conn:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT
                    to_char(sl.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS month,
                    pr.name AS product_name,
                    COALESCE(SUM(GREATEST(sl.qty_before - sl.qty_after, 0))
                        FILTER (WHERE sl.source = 'manual_update' AND sl.qty_before > sl.qty_after), 0)::int AS units_sold,
                    COUNT(*) FILTER (WHERE sl.source = 'manual_update')::int AS manual_logs,
                    COALESCE(SUM(GREATEST(sl.qty_after - sl.qty_before, 0))
                        FILTER (WHERE sl.source = 'order_received' AND sl.qty_after > sl.qty_before), 0)::int AS restock_units,
                    COUNT(*) FILTER (WHERE sl.source = 'order_received')::int AS restock_logs,
                    COUNT(*)::int AS total_logs
                FROM stock_logs sl
                JOIN products pr ON pr.id = sl.product_id
                WHERE pr.name = ANY(%s)
                GROUP BY 1, 2
                ORDER BY 1, 2
            """, (list(OFFICIAL_PRODUCTS),))
            product_rows = cur.fetchall()

            cur.execute("""
                SELECT
                    to_char(sl.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS month,
                    pa.name AS partner_name,
                    COALESCE(SUM(GREATEST(sl.qty_before - sl.qty_after, 0))
                        FILTER (WHERE sl.source = 'manual_update' AND sl.qty_before > sl.qty_after), 0)::int AS units_sold,
                    COALESCE(SUM(GREATEST(sl.qty_before - sl.qty_after, 0) *
                        CASE WHEN pr.sku = 'DSK-SB-001' THEN 27500::bigint ELSE 25000::bigint END)
                        FILTER (WHERE sl.source = 'manual_update' AND sl.qty_before > sl.qty_after), 0)::bigint AS omzet_rp,
                    COUNT(*)::int AS log_count
                FROM stock_logs sl
                JOIN partners pa ON pa.id = sl.partner_id
                JOIN products pr ON pr.id = sl.product_id
                WHERE pr.name = ANY(%s)
                GROUP BY 1, pa.id, pa.name
                ORDER BY 1, units_sold DESC, log_count DESC, pa.name
            """, (list(OFFICIAL_PRODUCTS),))
            partner_rows = cur.fetchall()

            cur.execute("""
                SELECT ar.start_date::text AS start_date, ar.end_date::text AS end_date,
                       ar.published_at::text AS published_at, ara.payload
                FROM analysis_runs ar
                JOIN analysis_run_artifacts ara ON ara.run_id = ar.id
                WHERE ar.status = 'published'
                  AND ara.file_name = 'regional_stockout_insights.json'
                  AND ara.payload IS NOT NULL
                ORDER BY ar.published_at DESC
            """)
            prob_rows = cur.fetchall()

    prob_by_month = _summarize_probabilities_by_month(prob_rows)

    products_by_month: dict[str, list[dict[str, Any]]] = defaultdict(list)
    totals_by_month: dict[str, dict[str, int]] = defaultdict(lambda: {
        "total_units_sold": 0,
        "total_omzet_rp": 0,
        "manual_log_count": 0,
        "restock_units": 0,
        "restock_log_count": 0,
        "total_log_count": 0,
    })

    for row in product_rows:
        ym = str(row["month"])
        pname = str(row["product_name"])
        units = int(row["units_sold"])
        omzet = units * _unit_price(pname)
        products_by_month[ym].append({
            "product_name": pname,
            "units_sold": units,
            "omzet_rp": omzet,
        })
        t = totals_by_month[ym]
        t["total_units_sold"] += units
        t["total_omzet_rp"] += omzet
        t["manual_log_count"] += int(row["manual_logs"])
        t["restock_units"] += int(row["restock_units"])
        t["restock_log_count"] += int(row["restock_logs"])
        t["total_log_count"] += int(row["total_logs"])

    partners_by_month: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in partner_rows:
        ym = str(row["month"])
        partners_by_month[ym].append({
            "partner_name": str(row["partner_name"]),
            "units_sold": int(row["units_sold"]),
            "omzet_rp": int(row["omzet_rp"]),
            "log_count": int(row["log_count"]),
        })

    all_months = sorted(set(totals_by_month.keys()) | set(prob_by_month.keys()))
    generated_at = datetime.now(timezone.utc).isoformat()
    archive: list[dict[str, Any]] = []

    for ym in all_months:
        t = totals_by_month[ym]
        prods = sorted(products_by_month[ym], key=lambda item: -item["units_sold"])
        parts = partners_by_month[ym]
        prob = prob_by_month.get(ym) or {
            "available": False,
            "note": f"Belum ada run analisis probabilitas stockout Naive Bayes yang diterbitkan pada {_month_label(ym)}.",
        }
        label = _month_label(ym)
        prob_text = (
            f"Probabilitas stockout Naive Bayes ({prob['latest_period']}): "
            f"Zona Merah {prob['red_zone_regions_count']}, Zona Kuning {prob['yellow_zone_regions_count']}, "
            f"Zona Hijau {prob['green_zone_regions_count']}, rata-rata {prob['average_stockout_probability']}%, "
            f"puncak {prob['peak_stockout_probability']}%."
            if prob.get("available")
            else str(prob.get("note", ""))
        )
        excerpt = (
            f"Arsip bulanan {label} ({ym}): total terjual {t['total_units_sold']} pcs, "
            f"estimasi total omzet {_fmt_rp(t['total_omzet_rp'])}, {t['manual_log_count']} log keluar, "
            f"{t['restock_units']} pcs restock masuk ({t['restock_log_count']} log), "
            f"{len(parts)} mitra aktif melapor. {prob_text}"
        )
        archive.append({
            "month": ym,
            "month_label": label,
            "generated_at": generated_at,
            "source": "model_monthly_archive",
            "total_units_sold": t["total_units_sold"],
            "total_omzet_rp": t["total_omzet_rp"],
            "manual_log_count": t["manual_log_count"],
            "restock_units": t["restock_units"],
            "restock_log_count": t["restock_log_count"],
            "total_log_count": t["total_log_count"],
            "active_partners_count": len(parts),
            "products": prods,
            "top_partners": parts[:10],
            "probability_summary": prob,
            "excerpt": excerpt,
        })
    return archive


def merge_monthly_archive(
    existing: list[dict[str, Any]] | None,
    fresh: list[dict[str, Any]] | None,
) -> list[dict[str, Any]]:
    """Merge freshly computed monthly archive with previously stored months (never loses old months)."""
    by_month: dict[str, dict[str, Any]] = {}
    for item in existing or []:
        if isinstance(item, dict) and isinstance(item.get("month"), str):
            by_month[item["month"]] = item
    for item in fresh or []:
        if isinstance(item, dict) and isinstance(item.get("month"), str):
            by_month[item["month"]] = item
    return [by_month[key] for key in sorted(by_month.keys())]
