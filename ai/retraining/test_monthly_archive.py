"""Unit tests for long-term monthly archive persistence in daisuki.pkl and KV shards."""

import json
import pickle
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from sklearn.feature_extraction.text import CountVectorizer
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import Pipeline

RETRAINING_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(RETRAINING_DIR))

from monthly_archive import merge_monthly_archive  # noqa: E402


class MonthlyArchiveTest(unittest.TestCase):
    def test_merge_preserves_older_months_and_updates_fresh_months(self) -> None:
        existing = [
            {"month": "2026-09", "total_units_sold": 900, "source": "daisuki.pkl"},
            {"month": "2026-10", "total_units_sold": 1400, "source": "daisuki.pkl"},
        ]
        fresh = [
            {"month": "2026-10", "total_units_sold": 1529, "source": "daisuki.pkl/cloudflare-kv"},
            {"month": "2026-11", "total_units_sold": 23226, "source": "daisuki.pkl/cloudflare-kv"},
        ]
        merged = merge_monthly_archive(existing, fresh)
        self.assertEqual([item["month"] for item in merged], ["2026-09", "2026-10", "2026-11"])
        self.assertEqual(merged[0]["total_units_sold"], 900)
        self.assertEqual(merged[1]["total_units_sold"], 1529)
        self.assertEqual(merged[2]["total_units_sold"], 23226)

    def test_export_worker_classifier_writes_monthly_archive_and_kv_shards(self) -> None:
        intent = Pipeline([("vectorizer", CountVectorizer(ngram_range=(1, 2))), ("classifier", MultinomialNB())])
        intent.fit(["cek stok gudang", "omzet bulan oktober"], ["stock_status", "sales_summary"])
        bundle = {
            "metadata": {"name": "Daisuki AI Assistant"},
            "intent": intent,
            "monthly_archive": [
                {
                    "month": "2026-10",
                    "label": "Oktober 2026",
                    "total_units_sold": 1529,
                    "total_revenue_rp": 39182500,
                },
                {
                    "month": "2026-11",
                    "label": "November 2026",
                    "total_units_sold": 23226,
                    "total_revenue_rp": 594752500,
                },
            ],
        }
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            pkl_path = tmp_dir / "daisuki.pkl"
            worker_path = tmp_dir / "daisuki-worker.json"
            with pkl_path.open("wb") as handle:
                pickle.dump(bundle, handle)

            subprocess.run(
                [sys.executable, str(RETRAINING_DIR / "export_worker_classifier.py"), str(pkl_path), str(worker_path)],
                check=True,
            )

            exported = json.loads(worker_path.read_text(encoding="utf-8"))
            self.assertEqual(exported["intent"]["ngram_range"], [1, 2])
            self.assertEqual(exported["history_months"], {"2026-10": "daisuki-month-2026-10", "2026-11": "daisuki-month-2026-11"})
            self.assertEqual(len(exported["monthly_archive"]), 2)
            oct_shard = json.loads((tmp_dir / "daisuki-month-2026-10.json").read_text(encoding="utf-8"))
            self.assertEqual(oct_shard["format_version"], 1)
            self.assertEqual(oct_shard["monthly_summary"]["total_units_sold"], 1529)

    def test_export_worker_classifier_supports_unigram_tuned_pipeline(self) -> None:
        intent = Pipeline([("vectorizer", CountVectorizer(ngram_range=(1, 1))), ("classifier", MultinomialNB(alpha=0.25))])
        intent.fit(["cek stok gudang", "omzet bulan oktober"], ["stock_status", "sales_summary"])
        risk = Pipeline([("vectorizer", CountVectorizer(ngram_range=(1, 2))), ("classifier", MultinomialNB(alpha=0.1))])
        risk.fit(["sisa stok kritis habis", "stok aman stabil"], ["urgent_restock", "normal"])
        bundle = {
            "metadata": {"name": "Daisuki AI Assistant"},
            "intent": intent,
            "risk": risk,
        }
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            pkl_path = tmp_dir / "daisuki.pkl"
            worker_path = tmp_dir / "daisuki-worker.json"
            with pkl_path.open("wb") as handle:
                pickle.dump(bundle, handle)

            subprocess.run(
                [sys.executable, str(RETRAINING_DIR / "export_worker_classifier.py"), str(pkl_path), str(worker_path)],
                check=True,
            )

            exported = json.loads(worker_path.read_text(encoding="utf-8"))
            self.assertEqual(exported["intent"]["ngram_range"], [1, 1])
            self.assertEqual(exported["risk"]["ngram_range"], [1, 2])


if __name__ == "__main__":
    unittest.main()
