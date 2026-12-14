"""Pembaca artefak run & deteksi Mitra Baru (Masa Adaptasi < 14 Hari).

Modul bersama untuk skrip Data Science tahap hilir (weekly_absorption_matrix,
partner_clustering, insight_summarizer) agar dapat membaca sumber data langsung
dari direktori run (weekly_analytics_summary.json & cleaned_inventory_summary.csv)
tanpa koneksi ulang ke database, sekaligus menentukan umur mitra untuk aturan
perlindungan Mitra Baru.
"""
from __future__ import annotations

import json
import math
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

SUMMARY_FILENAME = "category_all_data.json"
LEGACY_SUMMARY_FILENAME = "weekly_analytics_summary.json"
CLEANED_FILENAME = "category_all_data_clean.csv"
LEGACY_CLEANED_FILENAME = "cleaned_inventory_summary.csv"
ADAPTATION_DAYS = 14
NEW_PARTNER_LABEL = "Mitra Baru (Masa Adaptasi)"

# Kunci alternatif tanggal bergabung mitra yang mungkin muncul pada profil mitra.
JOINED_KEYS = ("joined_at", "tanggal_bergabung", "created_at")
WEEKEND_DAYS = {"Sabtu", "Minggu"}
MIDWEEK_DAYS = {"Rabu", "Kamis"}

SEGMENT_STRATEGIES = {
    "TIPE_A": {
        "segment_name": "Tipe A: Ramai Akhir Pekan (Weekend Peak)",
        "recommended_schedule": "Kamis Sore atau Jumat Pagi",
        "actionable_strategy": (
            "Kirim pasokan restock pada Kamis sore atau Jumat pagi sebelum lonjakan akhir pekan tiba. "
            "Tingkatkan buffer stok cabang sebesar 25-30% jelang hari Jumat."
        ),
    },
    "TIPE_B": {
        "segment_name": "Tipe B: Stabil Harian (Steady Regular Daily)",
        "recommended_schedule": "Senin Pagi dan Kamis Pagi (Terjadwal 2x Seminggu)",
        "actionable_strategy": (
            "Gunakan pengiriman terjadwal tetap 2 kali seminggu (Senin pagi & Kamis pagi) mengikuti laju ADU stabil."
        ),
    },
    "TIPE_C": {
        "segment_name": "Tipe C: Lonjakan Tengah Minggu (Midweek Spike)",
        "recommended_schedule": "Senin Sore atau Selasa Pagi",
        "actionable_strategy": (
            "Kirim pasokan restock pada Senin sore atau Selasa pagi agar stok siap display sebelum hari Rabu."
        ),
    },
    "INACTIVE": {
        "segment_name": "Mitra Baru / Inaktif (Belum Ada Log Konsumsi)",
        "recommended_schedule": "Sesuai Pesanan Perdana (On-Demand)",
        "actionable_strategy": (
            "Kirim pengingat otomatis (WhatsApp/SMS) agar mitra rutin memperbarui laporan stok fisik. "
            "Tawarkan paket restock perdana (starter kit)."
        ),
    },
}

NEW_PARTNER_STRATEGY = {
    "cluster_code": "NEW_PARTNER",
    "segment_name": NEW_PARTNER_LABEL,
    "recommended_schedule": "Pendampingan Onboarding (Masa Adaptasi)",
    "actionable_strategy": (
        "Prioritaskan edukasi pelaporan stok harian dan tawarkan paket restock perdana. "
        "Jangan menilai kinerja penyerapan atau menjadwalkan penarikan deadstock sebelum masa adaptasi 14 hari berakhir."
    ),
}


def load_summary(run_dir: Path | str) -> dict[str, Any]:
    """Memuat category_all_data.json (atau fallback weekly_analytics_summary.json) dari direktori run."""
    run_dir = Path(run_dir)
    path = run_dir / SUMMARY_FILENAME
    if not path.is_file():
        path = run_dir / LEGACY_SUMMARY_FILENAME
    if not path.is_file():
        raise FileNotFoundError(f"Berkas {SUMMARY_FILENAME} tidak ditemukan di direktori run {run_dir}")
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def load_cleaned(run_dir: Path | str) -> Any:
    """Memuat category_all_data_clean.csv (atau fallback cleaned_inventory_summary.csv) menjadi DataFrame."""
    import pandas as pd  # lazy import agar modul tetap ringan untuk pemakai non-DataFrame

    run_dir = Path(run_dir)
    path = run_dir / CLEANED_FILENAME
    if not path.is_file():
        path = run_dir / LEGACY_CLEANED_FILENAME
    if not path.is_file():
        raise FileNotFoundError(f"Berkas {CLEANED_FILENAME} tidak ditemukan di direktori run {run_dir}")
    return pd.read_csv(path)


def parse_datetime(value: Any) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day, tzinfo=timezone.utc)
    text = str(value).strip()
    if not text:
        return None
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed


def reference_date(summary: dict[str, Any]) -> date:
    """Tanggal acuan penilaian umur mitra: akhir periode analisis atau tanggal pembuatan."""
    metadata = summary.get("metadata") or {}
    end_date = metadata.get("end_date")
    if end_date:
        try:
            return date.fromisoformat(str(end_date))
        except ValueError:
            pass
    generated = parse_datetime(metadata.get("generated_at"))
    if generated is not None:
        return generated.date()
    return datetime.now(timezone.utc).date()


def reference_datetime(summary: dict[str, Any]) -> datetime:
    """Waktu acuan penilaian jeda pelaporan: generated_at atau akhir periode."""
    metadata = summary.get("metadata") or {}
    generated = parse_datetime(metadata.get("generated_at"))
    if generated is not None:
        return generated
    end_date = metadata.get("end_date")
    if end_date:
        parsed = parse_datetime(end_date)
        if parsed is not None:
            return parsed
    return datetime.now(timezone.utc)


def partner_joined_at(profile: dict[str, Any]) -> datetime | None:
    """Tanggal bergabung mitra dari profil (joined_at/tanggal_bergabung/created_at)."""
    for key in JOINED_KEYS:
        parsed = parse_datetime(profile.get(key))
        if parsed is not None:
            return parsed
    return None


def partner_first_log_datetime(profile: dict[str, Any]) -> datetime | None:
    """Tanggal log stok pertama mitra dari struktur log_mingguan (fallback)."""
    earliest: datetime | None = None
    for week in (profile.get("log_mingguan") or {}).values():
        for day_item in (week.get("hari") or []):
            if not day_item.get("log_per_jam"):
                continue
            day_str = day_item.get("tanggal") or ""
            for entry in day_item["log_per_jam"]:
                jam_wib = entry.get("jam_wib") or ""
                iso_text = f"{day_str}T{jam_wib}" if jam_wib else day_str
                parsed = parse_datetime(iso_text)
                if parsed is not None and (earliest is None or parsed < earliest):
                    earliest = parsed
    return earliest


def partner_age_days(profile: dict[str, Any], reference: date) -> int | None:
    joined = partner_joined_at(profile)
    if joined is None:
        joined = partner_first_log_datetime(profile)
    if joined is None:
        return None
    return (reference - joined.date()).days


def is_new_partner(profile: dict[str, Any], reference: date) -> bool:
    age = partner_age_days(profile, reference)
    return age is not None and age < ADAPTATION_DAYS


def partner_hours_since_last_report(profile: dict[str, Any], reference: datetime) -> float:
    last = parse_datetime(profile.get("last_report_at"))
    if last is None:
        return 999.0
    return round(max(0.0, (reference - last).total_seconds() / 3600.0), 1)


def partner_day_shares(profile: dict[str, Any]) -> tuple[float, float, float, float]:
    """Menghitung (weekend_share, midweek_share, weekday_base_share, total_keluar_pcs)."""
    weekend = midweek = base = 0.0
    for week in (profile.get("log_mingguan") or {}).values():
        for day_item in (week.get("hari") or []):
            day_name = day_item.get("hari") or ""
            units = float(day_item.get("total_keluar_pcs") or 0.0)
            if day_name in WEEKEND_DAYS:
                weekend += units
            elif day_name in MIDWEEK_DAYS:
                midweek += units
            else:
                base += units
    total = weekend + midweek + base
    if total <= 0:
        return 0.0, 0.0, 0.0, 0.0
    return (
        round(weekend / total, 4),
        round(midweek / total, 4),
        round(base / total, 4),
        round(total, 1),
    )


def partner_daily_cv(profile: dict[str, Any]) -> float:
    """Koefisien variasi konsumsi harian dari struktur log_mingguan."""
    daily_values: list[float] = []
    for week in (profile.get("log_mingguan") or {}).values():
        for day_item in (week.get("hari") or []):
            daily_values.append(float(day_item.get("total_keluar_pcs") or 0.0))
    if not daily_values:
        return 0.0
    mean = sum(daily_values) / len(daily_values)
    if mean <= 0:
        return 0.0
    variance = sum((v - mean) ** 2 for v in daily_values) / len(daily_values)
    return round(math.sqrt(variance) / mean, 4)


def segment_profile(weekend_share: float, midweek_share: float, is_active: bool) -> dict[str, str]:
    """Memetakan distribusi hari ke profil segmen operasional (TIPE A/B/C/INACTIVE)."""
    if not is_active:
        code = "INACTIVE"
    elif weekend_share >= 0.35:
        code = "TIPE_A"
    elif midweek_share >= 0.35:
        code = "TIPE_C"
    else:
        code = "TIPE_B"
    strategy = SEGMENT_STRATEGIES[code]
    return {"cluster_code": code, **strategy}
