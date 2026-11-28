"""Score the report card (/report) against the labelled 40-policy test set.

    python -m scripts.eval_report_test_set [--show-errors] [--out reports/test_set_eval]

For each policy in data/test_policies/labels.csv, the full policy text is run through
build_report (the same code /report uses) and its 8 answers are compared with the
human-checked labels. Reported per question:

  accuracy     share of the 40 policies where the card's answer equals the label
  baseline     accuracy of always giving that question's most common label
               (a model has to beat this to be useful)
  macro_f1     F1 averaged over the answers that occur, so rare answers count
  evidence     for labelled rows with a proof, how often one of the card's quoted
               sentences overlaps the labelled proof sentence

Writes predictions.csv (one row per policy and question), errors.csv and summary.json.
"""
import argparse
import csv
import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

from inkwell.report import ORDER, VERSION, build_report
from inkwell.stage1 import segment

ROOT = Path(__file__).resolve().parents[1]
LABELS = ROOT / "data/test_policies/labels.csv"

# The card's wording for "found" on the sale check is longer than the label set's "Yes".
CARD_TO_LABEL = {"Yes, or it may count as a sale": "Yes"}


def norm(s):
    s = unicodedata.normalize("NFKC", s)
    s = s.translate(str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"', " ": " "}))
    return re.sub(r"\s+", " ", s).strip().lower()


def evidence_hit(proof, evidence):
    """True if any quoted sentence and the labelled proof overlap (one contains the other)."""
    p = norm(proof)
    for e in evidence:
        t = norm(e.get("text", ""))
        if t and (t in p or p in t):
            return True
    return False


def macro_f1(pairs):
    classes = sorted({g for g, _ in pairs} | {p for _, p in pairs})
    scores = []
    for c in classes:
        tp = sum(g == c and p == c for g, p in pairs)
        fp = sum(g != c and p == c for g, p in pairs)
        fn = sum(g == c and p != c for g, p in pairs)
        if tp + fp + fn == 0:
            continue
        scores.append(2 * tp / (2 * tp + fp + fn))
    return sum(scores) / len(scores) if scores else 0.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--labels", default=str(LABELS))
    ap.add_argument("--out", default=str(ROOT / "reports/test_set_eval"))
    ap.add_argument("--show-errors", action="store_true")
    args = ap.parse_args()

    with open(args.labels, newline="", encoding="utf-8") as f:
        gold = list(csv.DictReader(f))
    by_policy = defaultdict(dict)
    files = {}
    for r in gold:
        by_policy[r["policy_id"]][r["question_id"]] = r
        files[r["policy_id"]] = r["policy_file"]

    predictions = []
    for pid in sorted(by_policy):
        text = (ROOT / files[pid]).read_text(encoding="utf-8")
        report = build_report(segment(text))
        cards = {c["id"]: c for c in report["checks"]}
        for q in ORDER:
            g = by_policy[pid][q]
            card = cards[q]
            answer = CARD_TO_LABEL.get(card["label"], card["label"])
            evidence = card.get("evidence", [])
            predictions.append({
                "policy_id": pid, "company": g["company"], "question_id": q,
                "label": g["answer"], "card": answer, "correct": answer == g["answer"],
                "evidence_hit": evidence_hit(g["proof"], evidence) if g["proof"].strip() else "",
                "label_proof": g["proof"], "card_evidence": " || ".join(e["text"] for e in evidence),
            })

    summary = {"report_version": VERSION, "labels": Path(args.labels).resolve().relative_to(ROOT).as_posix(),
               "policies": len(by_policy), "questions": {}}
    for q in ORDER:
        rows = [p for p in predictions if p["question_id"] == q]
        pairs = [(p["label"], p["card"]) for p in rows]
        majority, majority_n = Counter(g for g, _ in pairs).most_common(1)[0]
        with_proof = [p for p in rows if p["evidence_hit"] != ""]
        confusion = Counter(f"{g} -> {c}" for g, c in pairs if g != c)
        summary["questions"][q] = {
            "accuracy": round(sum(p["correct"] for p in rows) / len(rows), 3),
            "baseline": round(majority_n / len(rows), 3),
            "baseline_answer": majority,
            "macro_f1": round(macro_f1(pairs), 3),
            "evidence_hit": round(sum(p["evidence_hit"] for p in with_proof) / len(with_proof), 3) if with_proof else None,
            "label_counts": dict(Counter(g for g, _ in pairs)),
            "card_counts": dict(Counter(c for _, c in pairs)),
            "mistakes": dict(confusion.most_common()),
        }
    total = len(predictions)
    summary["overall"] = {
        "accuracy": round(sum(p["correct"] for p in predictions) / total, 3),
        "baseline": round(sum(summary["questions"][q]["baseline"] for q in ORDER) / len(ORDER), 3),
        "macro_f1_mean": round(sum(summary["questions"][q]["macro_f1"] for q in ORDER) / len(ORDER), 3),
        "macro_f1_mean_varied_questions": round(
            sum(summary["questions"][q]["macro_f1"] for q in ("sale", "retention", "changes")) / 3, 3),
    }

    out = Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    fields = list(predictions[0])
    with open(out / "predictions.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(predictions)
    with open(out / "errors.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(p for p in predictions if not p["correct"])
    with open(out / "summary.json", "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)

    print(f"Report card v{VERSION} on {len(by_policy)} test policies\n")
    print(f"{'question':<10} {'accuracy':>8} {'baseline':>8} {'macroF1':>8} {'evidence':>8}")
    for q in ORDER:
        s = summary["questions"][q]
        ev = "-" if s["evidence_hit"] is None else f"{s['evidence_hit']:.2f}"
        print(f"{q:<10} {s['accuracy']:>8.2f} {s['baseline']:>8.2f} {s['macro_f1']:>8.2f} {ev:>8}")
    o = summary["overall"]
    print(f"{'overall':<10} {o['accuracy']:>8.2f} {o['baseline']:>8.2f} {o['macro_f1_mean']:>8.2f}")
    print(f"\nmacro-F1 on the questions where answers vary (sale, retention, changes): {o['macro_f1_mean_varied_questions']:.2f}")
    print(f"Wrote {out.relative_to(ROOT).as_posix() if out.resolve().is_relative_to(ROOT) else out}/")
    if args.show_errors:
        for p in predictions:
            if not p["correct"]:
                print(f"  {p['policy_id']} {p['company']:<12} {p['question_id']:<9} label={p['label']!r} card={p['card']!r}")


if __name__ == "__main__":
    main()
