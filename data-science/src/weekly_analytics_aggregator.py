"""Extract one dated operational snapshot for the AI workspace."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import os
import shutil
import uuid
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from statistics import pstdev
from zoneinfo import ZoneInfo

import psycopg
from psycopg.rows import dict_row

ROOT = Path(__file__).resolve().parents[2]
REPORTS = ROOT / "data-science" / "reports"
CATALOG = ROOT / "ai" / "data" / "mainbrain" / "corporate_knowledge" / "business_rules.json"
JAKARTA = ZoneInfo("Asia/Jakarta")
CSV_COLUMNS = ["partner_id", "partner_name", "partner_type", "province_name", "regency_name",
               "product_id", "product_name", "product_sku", "current_qty", "par_level",
               "weekly_consumption", "adu", "safety_stock", "rop", "days_of_cover",
               "is_critical", "prev_velocity", "critical_events", "zero_stock_events", "has_active_order"]
LOG_CSV_COLUMNS = [
    "id_mitra", "nama_mitra", "tipe_mitra", "alamat", "nama_pic", "no_hp_pic",
    "provinsi", "kabupaten_kota", "kecamatan", "kelurahan_desa",
    "minggu_ke", "tanggal", "hari", "jam_wib", "jam", "menit",
    "product_id", "produk", "stok_awal", "stok_akhir", "perubahan",
    "keluar_pcs", "is_minus", "harga_satuan_rp", "omzet_rp", "sumber",
]
CATEGORY_FILES = {
    "products": "category_products.json",
    "partners": "category_partners.json",
    "regions": "category_regions.json",
    "reporting": "category_reporting.json",
    "all_data": "category_all_data.json",
}
MONTH_NAMES_ID = (
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
)
DAY_NAMES_ID = ("Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu")


def database_url() -> str:
    for path in (ROOT / "data-science" / ".env", ROOT / "ai" / ".env", ROOT / "apps" / "api" / ".env"):
        if path.is_file():
            for line in path.read_text(encoding="utf-8").splitlines():
                key, separator, value = line.partition("=")
                if separator and key.strip() == "DATABASE_URL":
                    os.environ.setdefault("DATABASE_URL", value.strip().strip("'\""))
    value = os.getenv("DATABASE_URL", "")
    if not value or "<host" in value or "<user" in value:
        raise RuntimeError("DATABASE_URL read-only belum dikonfigurasi")
    return value


def fetch_rows(start: datetime, end: datetime, as_of: datetime | None = None) -> tuple[list[dict], list[dict], list[dict], list[dict], list[dict]]:
    upper_bound = min(end, as_of) if as_of else end
    with psycopg.connect(database_url(), row_factory=dict_row, connect_timeout=10) as connection:
        with connection.cursor() as cursor:
            cursor.execute("SET TRANSACTION READ ONLY")
            cursor.execute("SELECT id::text AS id, name, sku, central_stock FROM products WHERE is_active")
            products = cursor.fetchall()
            cursor.execute("""SELECT p.id::text AS partner_id, p.name AS partner_name,
                p.type::text AS partner_type,
                coalesce(nullif(p.address, ''), '') AS address,
                coalesce(nullif(p.pic_name, ''), '') AS pic_name,
                coalesce(nullif(p.pic_phone, ''), '') AS pic_phone,
                coalesce(nullif(p.province_name, ''), 'Tidak diketahui') AS province_name,
                coalesce(nullif(p.regency_name, ''), 'Tidak diketahui') AS regency_name,
                coalesce(nullif(p.district_name, ''), '') AS district_name,
                coalesce(nullif(p.village_name, ''), '') AS village_name,
                p.created_at AS joined_at,
                pr.id::text AS product_id, pr.name AS product_name, pr.sku AS product_sku,
                coalesce(next_change.qty_before, ps.current_qty, 0) AS current_qty,
                coalesce(ps.par_level, 0) AS par_level, ps.updated_at
                FROM partners p CROSS JOIN products pr
                LEFT JOIN partner_stocks ps ON ps.partner_id=p.id AND ps.product_id=pr.id
                LEFT JOIN LATERAL (
                    SELECT sl.qty_before FROM stock_logs sl
                    WHERE sl.partner_id=p.id AND sl.product_id=pr.id AND sl.created_at >= %s
                    ORDER BY sl.created_at, sl.id LIMIT 1
                ) next_change ON TRUE
                WHERE p.is_active AND pr.is_active""", (upper_bound,))
            stocks = cursor.fetchall()
            cursor.execute("""SELECT sl.partner_id::text AS partner_id, sl.product_id::text AS product_id,
                sl.qty_before, sl.qty_after, sl.source::text AS source, sl.created_at
                FROM stock_logs sl WHERE sl.source='manual_update' AND sl.created_at >= %s AND sl.created_at < %s
                ORDER BY sl.created_at, sl.id""",
                (start, upper_bound))
            logs = cursor.fetchall()
            cursor.execute("""SELECT o.id::text AS order_id, o.partner_id::text AS partner_id,
                oi.product_id::text AS product_id, o.status::text AS status,
                oi.qty_requested, oi.qty_approved, o.created_at
                FROM orders o JOIN order_items oi ON oi.order_id=o.id
                WHERE o.created_at >= %s AND o.created_at < %s""",
                (start, upper_bound))
            orders = cursor.fetchall()
            cursor.execute("""SELECT sr.id::text AS recall_id, sr.partner_id::text AS partner_id,
                coalesce(sr.reason, '') AS reason, sr.items, sr.status::text AS status,
                sr.created_at, sr.completed_at
                FROM stock_recalls sr
                WHERE sr.created_at >= %s AND sr.created_at < %s
                ORDER BY sr.created_at, sr.id""",
                (start, upper_bound))
            recalls = cursor.fetchall()
    return products, stocks, logs, orders, recalls


def category(name: str) -> str:
    return "Makanan Instan" if "seblak" in name.casefold() else "Camilan"


def unit_retail_price(name: str) -> int:
    return 27500 if "seblak" in name.casefold() else 25000


def percent(value: float, total: float) -> float:
    return round(100 * value / total, 1) if total else 0.0


def _iso(value: Any) -> str | None:
    """Normalisasi datetime menjadi string ISO UTC (atau None)."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.astimezone(timezone.utc).isoformat()
    return str(value)


def analyze(start: datetime, end: datetime, products: list[dict], stocks: list[dict],
            logs: list[dict], orders: list[dict], recalls: list[dict] | None = None) -> tuple[dict, list[dict]]:
    with CATALOG.open(encoding="utf-8") as source:
        official = set(json.load(source)["official_products"])
    products = [p for p in products if p["name"] in official]
    product_ids = {p["id"] for p in products}
    stocks = [s for s in stocks if s["product_id"] in product_ids]
    logs = [row for row in logs if row["product_id"] in product_ids and start <= row["created_at"] < end]
    orders = [row for row in orders if row["product_id"] in product_ids]
    period_recalls = [row for row in (recalls or []) if start <= row["created_at"] < end]
    days = (end - start).days
    if days < 1:
        raise ValueError("Rentang analisis harus minimal satu hari")
    partner_names = {s["partner_id"]: s["partner_name"] for s in stocks}
    partner_profiles = {
        s["partner_id"]: {
            "partner_name": s["partner_name"],
            "partner_type": str(s.get("partner_type") or ""),
            "address": str(s.get("address") or ""),
            "pic_name": str(s.get("pic_name") or ""),
            "pic_phone": str(s.get("pic_phone") or ""),
            "province_name": str(s.get("province_name") or ""),
            "regency_name": str(s.get("regency_name") or ""),
            "district_name": str(s.get("district_name") or ""),
            "village_name": str(s.get("village_name") or ""),
            "joined_at": _iso(s.get("joined_at")),
        }
        for s in stocks
    }
    product_names = {p["id"]: p["name"] for p in products}
    daily_partner_counts: dict[tuple[str, str], int] = defaultdict(int)
    daily_partner_units: dict[tuple[str, str], int] = defaultdict(int)
    daily_partner_logs: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for row in logs:
        if start <= row["created_at"] < end and row["partner_id"] in partner_names:
            wib_dt = row["created_at"].astimezone(JAKARTA)
            day = wib_dt.date().isoformat()
            qty_before = int(row["qty_before"])
            qty_after = int(row["qty_after"])
            consumed_item = max(0, qty_before - qty_after)
            prod_name = product_names.get(row["product_id"], "")
            unit_price = unit_retail_price(prod_name)
            omzet_item = consumed_item * unit_price
            daily_partner_counts[(day, row["partner_id"])] += 1
            daily_partner_units[(day, row["partner_id"])] += consumed_item
            daily_partner_logs[(day, row["partner_id"])].append({
                "time_wib": wib_dt.strftime("%H:%M:%S"),
                "hour": wib_dt.hour,
                "minute": wib_dt.minute,
                "product_id": row["product_id"],
                "product_name": prod_name,
                "qty_before": qty_before,
                "qty_after": qty_after,
                "delta": qty_after - qty_before,
                "consumed_units": consumed_item,
                "unit_price_rp": unit_price,
                "omzet_rp": omzet_item,
                "is_minus": qty_before > qty_after,
                "source": str(row.get("source") or "manual_update"),
            })
    partner_daily = []
    for (day, partner_id), count in sorted(daily_partner_counts.items()):
        parsed_day = date.fromisoformat(day)
        profile = partner_profiles.get(partner_id, {})
        entries = sorted(daily_partner_logs[(day, partner_id)], key=lambda item: (item["time_wib"], item["product_name"]))
        partner_daily.append({
            "day": day,
            "year": parsed_day.year,
            "month": parsed_day.month,
            "month_name": MONTH_NAMES_ID[parsed_day.month - 1],
            "day_of_month": parsed_day.day,
            "partner_id": partner_id,
            "partner_name": partner_names[partner_id],
            "partner_type": profile.get("partner_type", ""),
            "address": profile.get("address", ""),
            "pic_name": profile.get("pic_name", ""),
            "province_name": profile.get("province_name", ""),
            "regency_name": profile.get("regency_name", ""),
            "district_name": profile.get("district_name", ""),
            "village_name": profile.get("village_name", ""),
            "log_count": count,
            "minus_log_count": sum(1 for entry in entries if entry["is_minus"]),
            "consumed_units": daily_partner_units[(day, partner_id)],
            "omzet_rp": sum(int(entry.get("omzet_rp", 0)) for entry in entries),
            "hours": sorted({entry["hour"] for entry in entries}),
            "logs": entries,
        })
    daily_reporting = [{"day": (start.astimezone(JAKARTA).date() + timedelta(days=i)).isoformat(),
                        "active_partners": sum(day == (start.astimezone(JAKARTA).date() + timedelta(days=i)).isoformat()
                                               for day, _ in daily_partner_counts),
                        "log_count": sum(count for (day, _), count in daily_partner_counts.items()
                                         if day == (start.astimezone(JAKARTA).date() + timedelta(days=i)).isoformat())}
                       for i in range(days)]
    logs_by_pair: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for row in logs:
        logs_by_pair[(row["partner_id"], row["product_id"])].append(row)
    orders_by_pair: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for row in orders:
        orders_by_pair[(row["partner_id"], row["product_id"])].append(row)

    cleaned: list[dict] = []
    risk_records: list[dict] = []
    partner_totals: dict[str, dict] = {}
    region_totals: dict[tuple[str, str], dict] = {}
    product_units: dict[str, int] = defaultdict(int)
    active_order_states = {"diproses", "disetujui", "dalam_pengiriman"}
    period_orders = [row for row in orders if start <= row["created_at"] < end]
    for stock in stocks:
        key = (stock["partner_id"], stock["product_id"])
        history = logs_by_pair[key]
        current_logs = [row for row in history if start <= row["created_at"] < end]
        consumed = sum(max(0, row["qty_before"] - row["qty_after"]) for row in current_logs)
        velocity = consumed / days
        previous_velocity = velocity
        qty, buffer = int(stock["current_qty"]), int(stock["par_level"])
        cover = round(qty / velocity, 2) if velocity else (999.0 if qty else 0.0)
        critical = sum(row["qty_after"] <= buffer * .2 for row in current_logs)
        zero = sum(row["qty_after"] == 0 for row in current_logs)
        daily = defaultdict(int)
        for row in current_logs:
            daily[row["created_at"].astimezone(JAKARTA).date().isoformat()] += max(0, row["qty_before"] - row["qty_after"])
        series = [daily.get((start.astimezone(JAKARTA).date() + timedelta(days=i)).isoformat(), 0) for i in range(days)]
        safety = math.ceil(1.65 * pstdev(series) * math.sqrt(7)) if len(series) > 1 else 0
        rop = math.ceil(velocity * 7 + safety)
        active_order = any(row["status"] in active_order_states for row in orders_by_pair[key])
        cleaned.append({
            "partner_id": stock["partner_id"], "partner_name": stock["partner_name"],
            "partner_type": stock["partner_type"], "province_name": stock["province_name"],
            "regency_name": stock["regency_name"], "product_id": stock["product_id"],
            "product_name": stock["product_name"], "product_sku": stock["product_sku"],
            "current_qty": qty, "par_level": buffer, "weekly_consumption": consumed,
            "adu": round(velocity, 3), "safety_stock": safety, "rop": rop,
            "days_of_cover": cover, "is_critical": qty <= buffer * .2 or cover < 2,
            "prev_velocity": round(previous_velocity, 3), "critical_events": critical,
            "zero_stock_events": zero, "has_active_order": int(active_order),
        })
        risk_records.append({**{k: stock[k] for k in ("partner_id", "partner_name", "partner_type", "province_name", "regency_name", "product_id", "product_name", "product_sku", "current_qty")},
                             "daily_velocity": round(velocity, 3), "units_7d": consumed,
                             "par_level": buffer, "safety_stock": safety, "rop": rop,
                             "days_of_cover": cover, "turnover_rate": round(consumed / max(1, buffer), 3),
                             "prev_velocity": round(previous_velocity, 3), "critical_events": critical,
                             "zero_stock_events": zero, "has_active_order": int(active_order)})
        product_units[stock["product_id"]] += consumed
        consumed_omzet = consumed * unit_retail_price(stock["product_name"])
        pid = stock["partner_id"]
        if pid not in partner_totals:
            partner_totals[pid] = {"partner_id": pid, "partner_name": stock["partner_name"],
                                   "partner_type": str(stock.get("partner_type") or ""),
                                   "address": str(stock.get("address") or ""),
                                   "pic_name": str(stock.get("pic_name") or ""),
                                   "province_name": stock["province_name"], "regency_name": stock["regency_name"],
                                   "district_name": str(stock.get("district_name") or ""),
                                   "village_name": str(stock.get("village_name") or ""),
                                   "joined_at": _iso(stock.get("joined_at")),
                                   "weekly_units": 0, "weekly_omzet_rp": 0, "log_count": 0, "minus_log_count": 0, "active_days": set(), "critical_frequency": 0,
                                   "stockout_events": 0, "restock_requests": 0,
                                   "current_stock_total": 0, "buffer_total": 0, "last_report_at": None}
        partner = partner_totals[pid]
        partner["weekly_units"] += consumed
        partner["weekly_omzet_rp"] += consumed_omzet
        partner["log_count"] += len(current_logs)
        partner["minus_log_count"] += sum(1 for row in current_logs if row["qty_before"] > row["qty_after"])
        partner["critical_frequency"] += critical
        partner["stockout_events"] += zero
        partner["current_stock_total"] += qty
        partner["buffer_total"] += buffer
        partner["active_days"].update(row["created_at"].astimezone(JAKARTA).date().isoformat() for row in current_logs)
        for row in current_logs:
            if partner["last_report_at"] is None or row["created_at"] > partner["last_report_at"]:
                partner["last_report_at"] = row["created_at"]

    total_units = sum(product_units.values())
    ranked_products = sorted(products, key=lambda p: (-product_units[p["id"]], p["name"]))
    products_report = [{"rank": i, "product_id": p["id"], "product_name": p["name"], "category": category(p["name"]),
                        "weekly_units": product_units[p["id"]],
                        "unit_price_rp": unit_retail_price(p["name"]),
                        "weekly_omzet_rp": product_units[p["id"]] * unit_retail_price(p["name"]),
                        "share_pct": percent(product_units[p["id"]], total_units)}
                       for i, p in enumerate(ranked_products, 1)]
    total_omzet_rp = sum(item["weekly_omzet_rp"] for item in products_report)
    partners_report = []
    for partner in partner_totals.values():
        active_days = len(partner.pop("active_days"))
        last = partner.pop("last_report_at")
        partner.update(active_days=active_days, daily_velocity=round(partner["weekly_units"] / days, 2),
                       turnover_rate=round(partner["weekly_units"] / max(1, partner["buffer_total"]), 3),
                       reporting_status="disiplin" if active_days >= min(5, days) else "stale" if not last or end - last > timedelta(hours=24) else "perlu_perhatian",
                       last_report_at=last.isoformat() if last else None)
        partners_report.append(partner)
        region_key = (partner["province_name"], partner["regency_name"])
        region = region_totals.setdefault(region_key, {"province_name": region_key[0], "regency_name": region_key[1],
                                                      "weekly_units": 0, "weekly_omzet_rp": 0, "active_partners": 0, "partner_count": 0,
                                                      "restock_frequency": 0})
        region["weekly_units"] += partner["weekly_units"]
        region["weekly_omzet_rp"] += partner["weekly_omzet_rp"]
        region["partner_count"] += 1
        region["active_partners"] += int(partner["active_days"] > 0)
    region_by_partner = {p["partner_id"]: (p["province_name"], p["regency_name"]) for p in partners_report}
    seen_orders: set[str] = set()
    for order in period_orders:
        if order["order_id"] in seen_orders or order["status"] in ("ditolak", "dibatalkan"):
            continue
        seen_orders.add(order["order_id"])
        if order["partner_id"] in partner_totals:
            partner_totals[order["partner_id"]]["restock_requests"] += 1
        key = region_by_partner.get(order["partner_id"])
        if key in region_totals:
            region_totals[key]["restock_frequency"] += 1
    regions_report = sorted(region_totals.values(), key=lambda r: (-r["weekly_units"], r["province_name"], r["regency_name"]))
    for i, region in enumerate(regions_report, 1):
        region["rank"] = i
    partners_report.sort(key=lambda p: (-p["weekly_units"], p["partner_name"]))
    for i, partner in enumerate(partners_report, 1):
        partner["rank"] = i
    reporting_report = sorted(partners_report, key=lambda p: (-p["log_count"], p["partner_name"]))
    requested = sum(int(row["qty_requested"]) for row in period_orders if row["status"] not in ("ditolak", "dibatalkan"))
    approved = sum(int(row["qty_approved"] or 0) for row in period_orders if row["status"] in ("disetujui", "dalam_pengiriman", "selesai"))
    warehouse = []
    for product in products:
        units = product_units[product["id"]]
        stock = int(product["central_stock"])
        product_requested = sum(int(o["qty_requested"]) for o in period_orders
                                if o["product_id"] == product["id"] and o["status"] not in ("ditolak", "dibatalkan"))
        daily_demand = max(units, product_requested) / days
        warehouse.append({"product_id": product["id"], "product_name": product["name"], "sku": product["sku"],
                          "central_stock": stock, "weekly_units": units,
                          "requested_restock_units": product_requested, "demand_basis_units": max(units, product_requested),
                          "estimated_runout_days": round(stock / daily_demand, 1) if daily_demand else None,
                          "suggested_factory_batch_order": max(0, math.ceil(daily_demand * (7 + 14)) - stock)})
    previous_units = 0
    daily_consumption_totals: dict[str, int] = defaultdict(int)
    for row in logs:
        if row["partner_id"] in partner_names:
            day = row["created_at"].astimezone(JAKARTA).date().isoformat()
            daily_consumption_totals[day] += max(0, row["qty_before"] - row["qty_after"])
    first_day = start.astimezone(JAKARTA).date()
    daily_consumption = [{"day": (first_day + timedelta(days=i)).isoformat(),
                          "units": daily_consumption_totals.get((first_day + timedelta(days=i)).isoformat(), 0)}
                         for i in range(days)]

    # Agregasi penarikan stok & kerugian per mitra dan per hari dalam rentang periode analisis
    partner_recalls: dict[str, list[dict]] = defaultdict(list)
    daily_partner_recalls: dict[tuple[str, str], list[dict]] = defaultdict(list)
    partner_recall_totals: dict[str, dict[str, int]] = defaultdict(
        lambda: {"count": 0, "units": 0, "loss_rp": 0, "pending_loss_rp": 0, "completed_loss_rp": 0}
    )
    total_recall_count = 0
    total_recall_units = 0
    total_recall_loss_rp = 0
    total_recall_pending_loss_rp = 0
    total_recall_completed_loss_rp = 0

    for rec in period_recalls:
        pid = rec.get("partner_id")
        if not pid or pid not in partner_names:
            continue
        raw_items = rec.get("items")
        if isinstance(raw_items, str):
            try:
                raw_items = json.loads(raw_items)
            except ValueError:
                raw_items = []
        if not isinstance(raw_items, list):
            raw_items = []

        formatted_recall_items = []
        rec_units = 0
        rec_loss_rp = 0
        for item in raw_items:
            if not isinstance(item, dict):
                continue
            item_pid = str(item.get("product_id") or "")
            item_name = str(item.get("product_name") or product_names.get(item_pid, ""))
            if item_pid not in product_ids and item_name not in official:
                continue
            qty = max(0, int(item.get("quantity") or 0))
            if qty <= 0:
                continue
            price = unit_retail_price(item_name)
            loss_item = qty * price
            rec_units += qty
            rec_loss_rp += loss_item
            formatted_recall_items.append({
                "product_id": item_pid,
                "produk": item_name,
                "qty": qty,
                "harga_satuan_rp": price,
                "kerugian_rp": loss_item,
            })

        if rec_units <= 0:
            continue

        wib_dt = rec["created_at"].astimezone(JAKARTA)
        day_iso = wib_dt.date().isoformat()
        rec_status = str(rec.get("status") or "pending")
        record = {
            "recall_id": str(rec.get("recall_id") or rec.get("id") or ""),
            "tanggal": day_iso,
            "hari": DAY_NAMES_ID[wib_dt.weekday()],
            "jam_wib": wib_dt.strftime("%H:%M:%S"),
            "status": rec_status,
            "alasan": str(rec.get("reason") or ""),
            "total_unit_ditarik": rec_units,
            "total_kerugian_rp": rec_loss_rp,
            "completed_at": _iso(rec.get("completed_at")),
            "items": formatted_recall_items,
        }
        partner_recalls[pid].append(record)
        daily_partner_recalls[(day_iso, pid)].append(record)

        pt = partner_recall_totals[pid]
        pt["count"] += 1
        pt["units"] += rec_units
        pt["loss_rp"] += rec_loss_rp
        if rec_status == "completed":
            pt["completed_loss_rp"] += rec_loss_rp
            total_recall_completed_loss_rp += rec_loss_rp
        else:
            pt["pending_loss_rp"] += rec_loss_rp
            total_recall_pending_loss_rp += rec_loss_rp

        total_recall_count += 1
        total_recall_units += rec_units
        total_recall_loss_rp += rec_loss_rp

    all_data_partners = []
    partner_order = sorted(
        partner_profiles.keys(),
        key=lambda pid: (
            -(partner_totals[pid]["log_count"] if pid in partner_totals else 0)
            - partner_recall_totals[pid]["count"],
            partner_profiles[pid]["partner_name"],
        ),
    )
    for pid in partner_order:
        profile = partner_profiles[pid]
        summary_row = partner_totals.get(pid, {})
        recall_row = partner_recall_totals.get(
            pid,
            {"count": 0, "units": 0, "loss_rp": 0, "pending_loss_rp": 0, "completed_loss_rp": 0},
        )
        is_active_in_period = (
            summary_row.get("log_count", 0) > 0
            or summary_row.get("weekly_units", 0) > 0
            or summary_row.get("weekly_omzet_rp", 0) > 0
            or summary_row.get("active_days", 0) > 0
            or recall_row["count"] > 0
        )
        if not is_active_in_period:
            continue
        weeks_map: dict[int, list[dict]] = defaultdict(list)
        for day_offset in range(days):
            current_day = first_day + timedelta(days=day_offset)
            day_iso = current_day.isoformat()
            week_num = (day_offset // 7) + 1
            raw_entries = sorted(
                daily_partner_logs.get((day_iso, pid), []),
                key=lambda item: (item["time_wib"], item["product_name"]),
            )
            formatted_logs = [
                {
                    "jam_wib": entry["time_wib"],
                    "jam": entry["hour"],
                    "menit": entry["minute"],
                    "product_id": entry["product_id"],
                    "produk": entry["product_name"],
                    "stok_awal": entry["qty_before"],
                    "stok_akhir": entry["qty_after"],
                    "perubahan": entry["delta"],
                    "keluar_pcs": entry["consumed_units"],
                    "is_minus": entry["is_minus"],
                    "harga_satuan_rp": entry.get("unit_price_rp", unit_retail_price(entry["product_name"])),
                    "omzet_rp": entry.get("omzet_rp", entry["consumed_units"] * unit_retail_price(entry["product_name"])),
                    "sumber": entry["source"],
                }
                for entry in raw_entries
            ]
            day_recalls = daily_partner_recalls.get((day_iso, pid), [])
            day_omzet_rp = sum(entry["omzet_rp"] for entry in formatted_logs)
            day_recall_units = sum(item["total_unit_ditarik"] for item in day_recalls)
            day_recall_loss_rp = sum(item["total_kerugian_rp"] for item in day_recalls)
            weeks_map[week_num].append({
                "tanggal": day_iso,
                "hari": DAY_NAMES_ID[current_day.weekday()],
                "total_log": len(formatted_logs),
                "total_log_minus": sum(1 for entry in formatted_logs if entry["is_minus"]),
                "total_keluar_pcs": sum(entry["keluar_pcs"] for entry in formatted_logs),
                "total_omzet_rp": day_omzet_rp,
                "total_unit_ditarik": day_recall_units,
                "total_kerugian_penarikan_rp": day_recall_loss_rp,
                "omzet_bersih_rp": day_omzet_rp - day_recall_loss_rp,
                "log_per_jam": formatted_logs,
                "penarikan": day_recalls,
            })
        log_mingguan = {}
        for week_num in sorted(weeks_map.keys()):
            day_items = weeks_map[week_num]
            week_omzet_rp = sum(d["total_omzet_rp"] for d in day_items)
            week_recall_loss_rp = sum(d["total_kerugian_penarikan_rp"] for d in day_items)
            log_mingguan[f"minggu_{week_num}"] = {
                "minggu_ke": week_num,
                "rentang_tanggal": f"{day_items[0]['tanggal']} s/d {day_items[-1]['tanggal']}",
                "total_log": sum(d["total_log"] for d in day_items),
                "total_log_minus": sum(d["total_log_minus"] for d in day_items),
                "total_keluar_pcs": sum(d["total_keluar_pcs"] for d in day_items),
                "total_omzet_rp": week_omzet_rp,
                "total_unit_ditarik": sum(d["total_unit_ditarik"] for d in day_items),
                "total_kerugian_penarikan_rp": week_recall_loss_rp,
                "omzet_bersih_rp": week_omzet_rp - week_recall_loss_rp,
                "hari": day_items,
            }
        partner_omzet_rp = summary_row.get("weekly_omzet_rp", 0)
        region_parts = [p for p in (profile.get("regency_name"), profile.get("province_name")) if p and p != "Tidak diketahui"]
        all_data_partners.append({
            "id_mitra": pid,
            "nama_mitra": profile.get("partner_name", ""),
            "tipe_mitra": profile.get("partner_type", ""),
            "alamat": profile.get("address", ""),
            "nama_pic": profile.get("pic_name", ""),
            "no_hp_pic": profile.get("pic_phone", ""),
            "joined_at": profile.get("joined_at"),
            "daerah": {
                "provinsi": profile.get("province_name", ""),
                "kabupaten_kota": profile.get("regency_name", ""),
                "kecamatan": profile.get("district_name", ""),
                "kelurahan_desa": profile.get("village_name", ""),
                "ringkasan": ", ".join(region_parts) if region_parts else "Tidak diketahui",
            },
            "periode": {
                "start_date": first_day.isoformat(),
                "end_date": (first_day + timedelta(days=days - 1)).isoformat(),
                "total_hari": days,
            },
            "ringkasan": {
                "total_log": summary_row.get("log_count", 0),
                "total_log_minus": summary_row.get("minus_log_count", 0),
                "total_keluar_pcs": summary_row.get("weekly_units", 0),
                "total_omzet_rp": partner_omzet_rp,
                "total_penarikan_kali": recall_row["count"],
                "total_unit_ditarik": recall_row["units"],
                "total_kerugian_penarikan_rp": recall_row["loss_rp"],
                "kerugian_menunggu_rp": recall_row["pending_loss_rp"],
                "kerugian_dijemput_rp": recall_row["completed_loss_rp"],
                "omzet_bersih_rp": partner_omzet_rp - recall_row["loss_rp"],
                "hari_aktif": summary_row.get("active_days", 0),
                "stok_saat_ini_total": summary_row.get("current_stock_total", 0),
            },
            "penarikan": partner_recalls.get(pid, []),
            "log_mingguan": log_mingguan,
        })
    report = {"metadata": {"schema_version": 1, "generated_at": datetime.now(timezone.utc).isoformat(),
                            "start_date": start.astimezone(JAKARTA).date().isoformat(),
                            "end_date": (end - timedelta(days=1)).astimezone(JAKARTA).date().isoformat(),
                            "period_days": days},
              "products": products_report, "partners": partners_report, "regions": regions_report,
              "reporting": reporting_report, "all_data": all_data_partners,
              "daily_reporting": daily_reporting,
              "daily_consumption": daily_consumption,
              "partner_daily_log_breakdown": partner_daily,
              "warehouse": warehouse, "risk_records": risk_records,
              "network_sales": {"total_sold_7d": total_units, "total_sold_prev_7d": previous_units,
                                "total_omzet_rp": total_omzet_rp,
                                "total_recall_count": total_recall_count,
                                "total_recall_units": total_recall_units,
                                "total_recall_loss_rp": total_recall_loss_rp,
                                "total_recall_pending_loss_rp": total_recall_pending_loss_rp,
                                "total_recall_completed_loss_rp": total_recall_completed_loss_rp,
                                "net_omzet_rp": total_omzet_rp - total_recall_loss_rp,
                                "requested_restock_units": requested, "approved_restock_units": approved}}
    return report, cleaned


def flatten_all_data_to_log_rows(report: dict) -> list[dict]:
    rows: list[dict] = []
    for partner in report.get("all_data", []):
        daerah = partner.get("daerah") or {}
        for week in (partner.get("log_mingguan") or {}).values():
            week_num = week.get("minggu_ke", 1)
            for day_item in week.get("hari") or []:
                for entry in day_item.get("log_per_jam") or []:
                    rows.append({
                        "id_mitra": partner.get("id_mitra", ""),
                        "nama_mitra": partner.get("nama_mitra", ""),
                        "tipe_mitra": partner.get("tipe_mitra", ""),
                        "alamat": partner.get("alamat", ""),
                        "nama_pic": partner.get("nama_pic", ""),
                        "no_hp_pic": partner.get("no_hp_pic", ""),
                        "provinsi": daerah.get("provinsi", ""),
                        "kabupaten_kota": daerah.get("kabupaten_kota", ""),
                        "kecamatan": daerah.get("kecamatan", ""),
                        "kelurahan_desa": daerah.get("kelurahan_desa", ""),
                        "minggu_ke": week_num,
                        "tanggal": day_item.get("tanggal", ""),
                        "hari": day_item.get("hari", ""),
                        "jam_wib": entry.get("jam_wib", ""),
                        "jam": entry.get("jam", 0),
                        "menit": entry.get("menit", 0),
                        "product_id": entry.get("product_id", ""),
                        "produk": entry.get("produk", ""),
                        "stok_awal": entry.get("stok_awal", 0),
                        "stok_akhir": entry.get("stok_akhir", 0),
                        "perubahan": entry.get("perubahan", 0),
                        "keluar_pcs": entry.get("keluar_pcs", 0),
                        "is_minus": int(bool(entry.get("is_minus"))),
                        "harga_satuan_rp": entry.get("harga_satuan_rp", 0),
                        "omzet_rp": entry.get("omzet_rp", 0),
                        "sumber": entry.get("sumber", "manual_update"),
                    })
    return rows


def select_clean_csv_rows(report: dict, cleaned: list[dict]) -> list[dict]:
    active_ids = {item["id_mitra"] for item in report.get("all_data", []) if item.get("id_mitra")}
    if not active_ids:
        return cleaned
    active_rows = [row for row in cleaned if row.get("partner_id") in active_ids]
    return active_rows or cleaned


def write_report(report: dict, cleaned: list[dict], destination: Path = REPORTS) -> None:
    destination.mkdir(parents=True, exist_ok=True)
    all_data_json_path = destination / "category_all_data.json"
    clean_csv_path = destination / "category_all_data_clean.csv"
    log_csv_path = destination / "cleaned_stock_logs.csv"
    md_path = destination / "weekly_analytics_report.md"
    all_data_payload = {
        **report,
        "category": "all_data",
        "generated_at": report["metadata"]["generated_at"],
        "start_date": report["metadata"]["start_date"],
        "end_date": report["metadata"]["end_date"],
        "period_days": report["metadata"]["period_days"],
        "active_partner_count": len(report["all_data"]),
        "items": report["all_data"],
    }
    files = [
        (all_data_json_path, json.dumps(all_data_payload, ensure_ascii=False, indent=2)),
        (md_path, render_markdown(report)),
    ]
    for path, content in files:
        temp = path.with_suffix(path.suffix + ".tmp")
        temp.write_text(content + "\n", encoding="utf-8")
        os.replace(temp, path)
    clean_rows = select_clean_csv_rows(report, cleaned)
    temp_csv = clean_csv_path.with_suffix(".csv.tmp")
    with temp_csv.open("w", newline="", encoding="utf-8") as target:
        writer = csv.DictWriter(target, fieldnames=CSV_COLUMNS)
        writer.writeheader()
        writer.writerows(clean_rows)
    os.replace(temp_csv, clean_csv_path)
    temp_log_csv = log_csv_path.with_suffix(".csv.tmp")
    with temp_log_csv.open("w", newline="", encoding="utf-8") as target:
        writer = csv.DictWriter(target, fieldnames=LOG_CSV_COLUMNS)
        writer.writeheader()
        writer.writerows(flatten_all_data_to_log_rows(report))
    os.replace(temp_log_csv, log_csv_path)


def validate_handoff(report: dict, cleaned: list[dict]) -> None:
    with CATALOG.open(encoding="utf-8") as source:
        official = set(json.load(source)["official_products"])
    metadata = report["metadata"]
    start_day, end_day = date.fromisoformat(metadata["start_date"]), date.fromisoformat(metadata["end_date"])
    if start_day > end_day or metadata["period_days"] != (end_day - start_day).days + 1:
        raise ValueError("Tanggal atau jumlah hari laporan tidak konsisten")
    names = {item["product_name"] for item in report["products"]}
    if names != official or len(report["products"]) != 4:
        raise ValueError("Laporan harus memuat tepat empat produk resmi")
    pairs = {(item["partner_id"], item["product_id"]) for item in cleaned}
    risk_pairs = {(item["partner_id"], item["product_id"]) for item in report["risk_records"]}
    if len(pairs) != len(cleaned) or len(cleaned) != len(report["risk_records"]) or pairs != risk_pairs:
        raise ValueError("Pasangan mitra-produk tidak unik atau jumlah baris tidak cocok")
    total = sum(int(item["weekly_consumption"]) for item in cleaned)
    if total != report["network_sales"]["total_sold_7d"] or total != sum(item["weekly_units"] for item in report["products"]):
        raise ValueError("Total konsumsi JSON dan CSV tidak cocok")
    for item in cleaned:
        numeric = ("current_qty", "par_level", "weekly_consumption", "adu", "safety_stock", "rop",
                   "days_of_cover", "prev_velocity", "critical_events", "zero_stock_events")
        if item["product_name"] not in official or any(not math.isfinite(float(item[field])) or float(item[field]) < 0 for field in numeric):
            raise ValueError("Produk atau angka CSV tidak valid")


def write_immutable_run(report: dict, cleaned: list[dict], run_id: str, base: Path = REPORTS) -> Path:
    canonical_id = str(uuid.UUID(run_id))
    validate_handoff(report, cleaned)
    runs = base / "runs"
    runs.mkdir(parents=True, exist_ok=True)
    target = runs / canonical_id
    if target.exists():
        raise FileExistsError(f"Run {canonical_id} sudah ada")
    temporary = runs / f".{canonical_id}.tmp"
    if temporary.exists():
        raise FileExistsError(f"Run {canonical_id} masih diproses")
    try:
        write_report(report, cleaned, temporary)
        names = ("category_all_data.json", "category_all_data_clean.csv", "cleaned_stock_logs.csv", "weekly_analytics_report.md")
        hashes = {name: hashlib.sha256((temporary / name).read_bytes()).hexdigest() for name in names}
        clean_rows = select_clean_csv_rows(report, cleaned)
        manifest = {"schema_version": 1, "run_id": canonical_id, "status": "draft",
                    "start_date": report["metadata"]["start_date"], "end_date": report["metadata"]["end_date"],
                    "timezone": "Asia/Jakarta", "generated_at": report["metadata"]["generated_at"],
                    "active_partner_count": len(report["all_data"]),
                    "partner_product_rows": len(clean_rows), "log_rows": len(flatten_all_data_to_log_rows(report)),
                    "product_count": len(report["products"]), "sha256": hashes}
        (temporary / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        os.replace(temporary, target)
    except BaseException:
        if temporary.exists():
            shutil.rmtree(temporary)
        raise
    return target


def render_markdown(report: dict) -> str:
    meta = report["metadata"]
    lines = ["# Analisis mingguan Daisuki", "", f"Periode: {meta['start_date']} sampai {meta['end_date']}",
             f"Dibuat: {meta['generated_at']}", "", "## Produk resmi"]
    for item in report["products"]:
        lines.append(f"- {item['product_name']}: {item['weekly_units']} pcs; pangsa {item['share_pct']}%")
    lines += ["", "## Mitra konsumsi tertinggi"]
    for item in report["partners"][:5]:
        lines.append(f"- {item['partner_name']}: {item['weekly_units']} pcs; {item['active_days']} hari melapor")
    lines += ["", "## Wilayah"]
    for item in report["regions"][:5]:
        lines.append(f"- {item['regency_name']}, {item['province_name']}: {item['weekly_units']} pcs; {item['restock_frequency']} restock")
    lines += ["", "## Disiplin laporan"]
    for item in report["reporting"][:5]:
        lines.append(f"- {item['partner_name']}: {item['log_count']} log; {item['active_days']} hari aktif ({item['reporting_status']})")
    lines += ["", "## Stok pusat dan kebutuhan pabrik"]
    for item in report["warehouse"]:
        cover = f"{item['estimated_runout_days']} hari" if item["estimated_runout_days"] is not None else "belum dapat dihitung"
        lines.append(f"- {item['product_name']}: sisa {item['central_stock']} pcs; ketahanan {cover}; saran batch {item['suggested_factory_batch_order']} pcs")
    sales = report.get("network_sales") or {}
    lines += [
        "",
        "## Penarikan stok & kerugian periode",
        f"- Total penarikan: {sales.get('total_recall_count', 0)} kali ({sales.get('total_recall_units', 0)} pcs)",
        f"- Total kerugian penarikan: Rp {int(sales.get('total_recall_loss_rp', 0)):,}".replace(",", "."),
        f"- Omzet bersih periode (omzet - kerugian): Rp {int(sales.get('net_omzet_rp', sales.get('total_omzet_rp', 0))):,}".replace(",", "."),
    ]
    return "\n".join(lines)


def parse_as_of(value: str) -> datetime:
    normalized = value[:-1] + "+00:00" if value.endswith("Z") else value
    return datetime.fromisoformat(normalized)


def run() -> dict:
    parser = argparse.ArgumentParser()
    parser.add_argument("--start-date", type=date.fromisoformat)
    parser.add_argument("--end-date", type=date.fromisoformat)
    parser.add_argument("--run-id", type=str)
    parser.add_argument("--as-of", type=parse_as_of)
    args = parser.parse_args()
    today = datetime.now(JAKARTA).date()
    end_day = args.end_date or today
    start_day = args.start_date or end_day - timedelta(days=6)
    if start_day > end_day:
        parser.error("start-date tidak boleh setelah end-date")
    start = datetime.combine(start_day, time.min, JAKARTA)
    end = datetime.combine(end_day + timedelta(days=1), time.min, JAKARTA)
    if args.as_of and (args.as_of.tzinfo is None or args.as_of < start):
        parser.error("as-of harus berzona waktu dan berada setelah start-date")
    report, cleaned = analyze(start, end, *fetch_rows(start, end, args.as_of))
    if args.as_of:
        report["metadata"]["snapshot_at"] = args.as_of.astimezone(timezone.utc).isoformat()
    if args.run_id:
        report["metadata"]["source_run_id"] = str(uuid.UUID(args.run_id))
        destination = write_immutable_run(report, cleaned, args.run_id)
    else:
        validate_handoff(report, cleaned)
        write_report(report, cleaned)
        destination = REPORTS
    print(f"Laporan Data Science: {len(cleaned)} pasangan mitra-produk; {destination}")
    return report


if __name__ == "__main__":
    run()
