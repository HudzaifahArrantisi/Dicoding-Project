"""Export the trusted Daisuki classifiers to a JSON format readable by Workers."""

from __future__ import annotations

import argparse
import json
import pickle
from datetime import date, timedelta
from pathlib import Path

from sklearn.feature_extraction.text import CountVectorizer
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import Pipeline


def export_pipeline(pipeline: Pipeline) -> dict:
    vectorizer = pipeline.named_steps["vectorizer"]
    classifier = pipeline.named_steps["classifier"]
    if not isinstance(vectorizer, CountVectorizer) or not isinstance(classifier, MultinomialNB):
        raise TypeError("Only CountVectorizer + MultinomialNB pipelines are supported")
    if vectorizer.ngram_range not in ((1, 1), (1, 2)) or vectorizer.binary or vectorizer.analyzer != "word":
        raise ValueError(
            f"Unsupported vectorizer configuration: ngram_range={vectorizer.ngram_range!r}, "
            f"binary={vectorizer.binary!r}, analyzer={vectorizer.analyzer!r}"
        )
    return {
        "classes": classifier.classes_.tolist(),
        "class_log_prior": [round(float(x), 5) for x in classifier.class_log_prior_.tolist()],
        "feature_log_prob": [[round(float(x), 5) for x in row] for row in classifier.feature_log_prob_.tolist()],
        "vocabulary": {key: int(value) for key, value in vectorizer.vocabulary_.items()},
        "ngram_range": [int(vectorizer.ngram_range[0]), int(vectorizer.ngram_range[1])],
    }


def export_retrieval(index: dict) -> dict | None:
    if not index.get("documents"):
        return None
    vectorizer = index["vectorizer"]
    if vectorizer.analyzer != "char_wb" or vectorizer.ngram_range != (3, 5) or vectorizer.norm != "l2":
        raise ValueError("Unsupported retrieval vectorizer configuration")
    matrix = index["vectors"].tocsr()
    rows = []
    for row in range(matrix.shape[0]):
        start, end = matrix.indptr[row], matrix.indptr[row + 1]
        rows.append([[int(column), round(float(weight), 4)] for column, weight in zip(
            matrix.indices[start:end], matrix.data[start:end], strict=True)])
    return {
        "documents": index["documents"],
        "vocabulary": {key: int(value) for key, value in vectorizer.vocabulary_.items()},
        "idf": [round(float(x), 4) for x in vectorizer.idf_.tolist()],
        "vectors": rows,
        "max_excerpts": index.get("max_excerpts", 3),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    with args.source.open("rb") as source:
        bundle = pickle.load(source)
    if not isinstance(bundle, dict) or "intent" not in bundle:
        raise ValueError("Invalid Daisuki model bundle")
    analysis = export_retrieval(bundle.get("analysis_retrieval") or {})
    history_days: dict[str, str] = {}
    latest_analysis = None
    if analysis:
        periods = sorted({str(item.get("period", "")) for item in analysis["documents"] if item.get("period")})
        for period in periods:
            start_text, separator, end_text = period.partition(" sampai ")
            if not separator:
                continue
            start, end = date.fromisoformat(start_text), date.fromisoformat(end_text)
            positions = [i for i, item in enumerate(analysis["documents"]) if item.get("period") == period]
            shard = {**analysis, "documents": [analysis["documents"][i] for i in positions],
                     "vectors": [analysis["vectors"][i] for i in positions]}
            shard_key = f"daisuki-history-{start.isoformat()}"
            shard_path = args.destination.parent / f"{shard_key}.json"
            shard_path.parent.mkdir(parents=True, exist_ok=True)
            shard_path.write_text(json.dumps({"format_version": 1, "analysis_retrieval": shard}, ensure_ascii=False,
                                             separators=(",", ":")), encoding="utf-8")
            current = start
            while current <= end:
                history_days[current.isoformat()] = shard_key
                current += timedelta(days=1)
            latest_analysis = shard
    monthly_archive = bundle.get("monthly_archive") if isinstance(bundle.get("monthly_archive"), list) else []
    history_months: dict[str, str] = {}
    for entry in monthly_archive:
        ym = str(entry.get("month") or "") if isinstance(entry, dict) else ""
        if len(ym) == 7 and ym[4] == "-":
            month_key = f"daisuki-month-{ym}"
            month_path = args.destination.parent / f"{month_key}.json"
            month_path.parent.mkdir(parents=True, exist_ok=True)
            month_path.write_text(
                json.dumps({"format_version": 1, "monthly_summary": entry}, ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )
            history_months[ym] = month_key
    exported = {
        "format_version": 1,
        "metadata": bundle.get("metadata") or {},
        "intent": export_pipeline(bundle["intent"]),
        "risk": export_pipeline(bundle["risk"]) if "risk" in bundle else None,
        "retrieval": export_retrieval(bundle.get("retrieval") or {}),
        "raw_retrieval": export_retrieval(bundle.get("raw_pdf_retrieval") or {}),
        "analysis_retrieval": latest_analysis,
        "history_days": history_days,
        "history_months": history_months,
        "monthly_archive": monthly_archive,
    }
    args.destination.parent.mkdir(parents=True, exist_ok=True)
    args.destination.write_text(json.dumps(exported, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
