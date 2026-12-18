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


def prune_retrieval_shard(index: dict, positions: list[int]) -> dict:
    """Keep only vocabulary and IDF entries referenced by the selected documents."""
    used_indices: set[int] = set()
    for pos in positions:
        for col, _ in index["vectors"][pos]:
            used_indices.add(int(col))
    sorted_old = sorted(used_indices)
    remap = {old_idx: new_idx for new_idx, old_idx in enumerate(sorted_old)}
    inverse_vocab = {int(idx): token for token, idx in index["vocabulary"].items()}
    new_vocab = {inverse_vocab[old_idx]: new_idx for old_idx, new_idx in remap.items() if old_idx in inverse_vocab}
    new_idf = [index["idf"][old_idx] for old_idx in sorted_old]
    new_vectors = [
        [[remap[int(col)], weight] for col, weight in index["vectors"][pos]]
        for pos in positions
    ]
    return {
        "documents": [index["documents"][pos] for pos in positions],
        "vocabulary": new_vocab,
        "idf": new_idf,
        "vectors": new_vectors,
        "max_excerpts": index.get("max_excerpts", 3),
    }


def summarize_raw_sources(raw_retrieval: dict | None) -> list[dict]:
    if not raw_retrieval or not raw_retrieval.get("documents"):
        return []
    counts: dict[str, dict] = {}
    for item in raw_retrieval["documents"]:
        source = str(item.get("source") or "unknown")
        entry = counts.setdefault(source, {"source": source, "chunks": 0, "visibility": str(item.get("visibility") or "private")})
        entry["chunks"] += 1
    return sorted(counts.values(), key=lambda entry: entry["source"])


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
            shard = prune_retrieval_shard(analysis, positions)
            shard_key = f"daisuki-history-{start.isoformat()}"
            shard_path = args.destination.parent / f"{shard_key}.json"
            shard_path.parent.mkdir(parents=True, exist_ok=True)
            shard_text = json.dumps({"format_version": 1, "analysis_retrieval": shard}, ensure_ascii=False, separators=(",", ":"))
            shard_path.write_text(shard_text, encoding="utf-8")
            print(
                f"[EXPORT] shard={shard_key} docs={len(shard['documents'])} "
                f"vocab={len(shard['vocabulary'])} size_kb={round(len(shard_text.encode('utf-8')) / 1024, 1)}"
            )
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
    retrieval = export_retrieval(bundle.get("retrieval") or {})
    raw_retrieval = export_retrieval(bundle.get("raw_pdf_retrieval") or {})
    metadata = dict(bundle.get("metadata") or {})
    indexed_raw_sources = summarize_raw_sources(raw_retrieval)
    metadata["indexed_raw_sources"] = indexed_raw_sources
    metadata["retrieval_stats"] = {
        "public_docs": len(retrieval["documents"]) if retrieval else 0,
        "public_vocab": len(retrieval["vocabulary"]) if retrieval else 0,
        "raw_docs": len(raw_retrieval["documents"]) if raw_retrieval else 0,
        "raw_vocab": len(raw_retrieval["vocabulary"]) if raw_retrieval else 0,
        "latest_analysis_docs": len(latest_analysis["documents"]) if latest_analysis else 0,
        "latest_analysis_vocab": len(latest_analysis["vocabulary"]) if latest_analysis else 0,
    }
    exported = {
        "format_version": 1,
        "metadata": metadata,
        "intent": export_pipeline(bundle["intent"]),
        "risk": export_pipeline(bundle["risk"]) if "risk" in bundle else None,
        "retrieval": retrieval,
        "raw_retrieval": raw_retrieval,
        "analysis_retrieval": latest_analysis,
        "history_days": history_days,
        "history_months": history_months,
        "monthly_archive": monthly_archive,
    }
    args.destination.parent.mkdir(parents=True, exist_ok=True)
    exported_text = json.dumps(exported, ensure_ascii=False, separators=(",", ":"))
    args.destination.write_text(exported_text, encoding="utf-8")
    print(
        f"[EXPORT] bundle={args.destination.name} size_kb={round(len(exported_text.encode('utf-8')) / 1024, 1)} "
        f"public_docs={metadata['retrieval_stats']['public_docs']} "
        f"raw_docs={metadata['retrieval_stats']['raw_docs']} "
        f"raw_files={len(indexed_raw_sources)} "
        f"analysis_docs={metadata['retrieval_stats']['latest_analysis_docs']}"
    )
    if indexed_raw_sources:
        print(f"[EXPORT] raw_sources={json.dumps(indexed_raw_sources, ensure_ascii=False)}")


if __name__ == "__main__":
    main()
