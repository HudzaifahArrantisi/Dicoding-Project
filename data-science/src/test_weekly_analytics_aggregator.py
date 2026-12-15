"""Check period boundaries, consumption, reporting, and warehouse projections."""
from __future__ import annotations

import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path

from weekly_analytics_aggregator import JAKARTA, analyze, write_report


class WeeklyAnalyticsTests(unittest.TestCase):
    def test_complete_snapshot(self) -> None:
        start = datetime(2026, 11, 2, tzinfo=JAKARTA)
        end = start + timedelta(days=7)
        products = [{"id": "seblak", "name": "Seblak Jadul Instan", "sku": "S", "central_stock": 30},
                    {"id": "other", "name": "Produk Bukan Katalog", "sku": "X", "central_stock": 100}]
        stocks = [{"partner_id": "m1", "partner_name": "Mitra Satu", "partner_type": "hotel",
                   "province_name": "Jawa Barat", "regency_name": "Kota Depok", "product_id": "seblak",
                   "product_name": "Seblak Jadul Instan", "product_sku": "S", "current_qty": 5, "par_level": 20},
                  {"partner_id": "m2", "partner_name": "Mitra Dua", "partner_type": "cafe",
                   "province_name": "Jawa Barat", "regency_name": "Kota Depok", "product_id": "seblak",
                   "product_name": "Seblak Jadul Instan", "product_sku": "S", "current_qty": 40, "par_level": 20}]
        logs = [{"partner_id": "m1", "product_id": "seblak", "qty_before": 40, "qty_after": 26,
                 "created_at": start + timedelta(days=1)},
                {"partner_id": "m1", "product_id": "seblak", "qty_before": 26, "qty_after": 5,
                 "created_at": start + timedelta(days=2)},
                {"partner_id": "m2", "product_id": "seblak", "qty_before": 40, "qty_after": 33,
                 "created_at": start - timedelta(days=1)},
                {"partner_id": "m1", "product_id": "seblak", "qty_before": 5, "qty_after": 0,
                 "created_at": end}]
        orders = [{"order_id": "o1", "partner_id": "m1", "product_id": "seblak", "status": "diproses",
                   "qty_requested": 10, "qty_approved": None, "created_at": start + timedelta(days=2)}]
        report, cleaned = analyze(start, end, products, stocks, logs, orders)
        self.assertEqual(report["network_sales"]["total_sold_7d"], 35)
        self.assertEqual(report["network_sales"]["total_sold_prev_7d"], 0)
        self.assertEqual(len(report["daily_consumption"]), 7)
        self.assertEqual(report["products"][0]["share_pct"], 100)
        self.assertEqual(report["regions"][0]["restock_frequency"], 1)
        self.assertEqual(report["partners"][0]["active_days"], 2)
        self.assertEqual({item["partner_id"] for item in report["partners"]}, {"m1", "m2"})
        self.assertEqual(next(item for item in report["partners"] if item["partner_id"] == "m2")["log_count"], 0)
        self.assertEqual(len(report["daily_reporting"]), 7)
        self.assertEqual(report["daily_reporting"][1]["log_count"], 1)
        self.assertEqual(len(report["partner_daily_log_breakdown"]), 2)
        first_day_breakdown = report["partner_daily_log_breakdown"][0]
        self.assertEqual(first_day_breakdown["partner_type"], "hotel")
        self.assertEqual(first_day_breakdown["month_name"], "November")
        self.assertEqual(first_day_breakdown["minus_log_count"], 1)
        self.assertEqual(first_day_breakdown["logs"][0]["time_wib"], "00:00:00")
        self.assertEqual(first_day_breakdown["logs"][0]["consumed_units"], 14)
        self.assertEqual(len(report["all_data"]), 1)
        m1_all = next(item for item in report["all_data"] if item["id_mitra"] == "m1")
        self.assertEqual(m1_all["nama_mitra"], "Mitra Satu")
        self.assertIn("minggu_1", m1_all["log_mingguan"])
        self.assertEqual(len(m1_all["log_mingguan"]["minggu_1"]["hari"]), 7)
        self.assertEqual(m1_all["log_mingguan"]["minggu_1"]["total_log"], 2)
        self.assertEqual(m1_all["ringkasan"]["total_omzet_rp"], 35 * 27500)
        self.assertEqual(report["network_sales"]["total_omzet_rp"], 35 * 27500)
        self.assertEqual(report["warehouse"][0]["central_stock"], 30)
        self.assertEqual(len(cleaned), 2)
        self.assertEqual(cleaned[0]["weekly_consumption"], 35)
        with tempfile.TemporaryDirectory() as directory:
            write_report(report, cleaned, Path(directory))
            self.assertTrue((Path(directory) / "category_all_data.json").is_file())
            self.assertTrue((Path(directory) / "category_all_data_clean.csv").is_file())
            self.assertTrue((Path(directory) / "cleaned_stock_logs.csv").is_file())
            self.assertTrue((Path(directory) / "weekly_analytics_report.md").is_file())
            self.assertFalse((Path(directory) / "weekly_analytics_summary.json").exists())
            self.assertFalse((Path(directory) / "category_products.json").exists())

    def test_period_recalls_and_minus_omzet(self) -> None:
        start = datetime(2026, 12, 7, tzinfo=JAKARTA)
        end = start + timedelta(days=7)
        products = [{"id": "seblak", "name": "Seblak Jadul Instan", "sku": "S", "central_stock": 100}]
        stocks = [
            {"partner_id": "m1", "partner_name": "Mitra Penjualan", "partner_type": "kafe",
             "province_name": "Jawa Barat", "regency_name": "Kota Bogor", "product_id": "seblak",
             "product_name": "Seblak Jadul Instan", "product_sku": "S", "current_qty": 20, "par_level": 20},
            {"partner_id": "m2", "partner_name": "Mitra Minus", "partner_type": "hotel",
             "province_name": "Jawa Timur", "regency_name": "Kota Malang", "product_id": "seblak",
             "product_name": "Seblak Jadul Instan", "product_sku": "S", "current_qty": 0, "par_level": 20},
        ]
        logs = [
            {"partner_id": "m1", "product_id": "seblak", "qty_before": 30, "qty_after": 20,
             "created_at": start + timedelta(days=1)},
        ]
        recalls = [
            # Di dalam periode: m1 ditarik 4 pcs (Rp 110.000), m2 ditarik 10 pcs (Rp 275.000, omzet 0 -> bersih -275.000)
            {"recall_id": "r1", "partner_id": "m1", "reason": "Mendekati expired", "status": "completed",
             "items": [{"product_id": "seblak", "product_name": "Seblak Jadul Instan", "quantity": 4}],
             "created_at": start + timedelta(days=2), "completed_at": start + timedelta(days=3)},
            {"recall_id": "r2", "partner_id": "m2", "reason": "Kemasan rusak", "status": "pending",
             "items": [{"product_id": "seblak", "product_name": "Seblak Jadul Instan", "quantity": 10}],
             "created_at": start + timedelta(days=4), "completed_at": None},
            # Di luar periode (harus diabaikan!)
            {"recall_id": "r-old", "partner_id": "m1", "reason": "Lama", "status": "completed",
             "items": [{"product_id": "seblak", "product_name": "Seblak Jadul Instan", "quantity": 50}],
             "created_at": start - timedelta(days=1), "completed_at": start - timedelta(days=1)},
        ]
        report, _ = analyze(start, end, products, stocks, logs, [], recalls)
        self.assertEqual(len(report["all_data"]), 2)
        m1 = next(item for item in report["all_data"] if item["id_mitra"] == "m1")
        m2 = next(item for item in report["all_data"] if item["id_mitra"] == "m2")
        self.assertEqual(m1["ringkasan"]["total_omzet_rp"], 10 * 27500)
        self.assertEqual(m1["ringkasan"]["total_kerugian_penarikan_rp"], 4 * 27500)
        self.assertEqual(m1["ringkasan"]["omzet_bersih_rp"], 6 * 27500)
        self.assertEqual(m2["ringkasan"]["total_omzet_rp"], 0)
        self.assertEqual(m2["ringkasan"]["total_kerugian_penarikan_rp"], 10 * 27500)
        self.assertEqual(m2["ringkasan"]["omzet_bersih_rp"], -10 * 27500)
        self.assertEqual(report["network_sales"]["total_recall_count"], 2)
        self.assertEqual(report["network_sales"]["total_recall_units"], 14)
        self.assertEqual(report["network_sales"]["total_recall_loss_rp"], 14 * 27500)
        self.assertEqual(report["network_sales"]["net_omzet_rp"], (10 - 14) * 27500)


if __name__ == "__main__":
    unittest.main()
