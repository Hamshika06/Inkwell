"""Check data/test_policies/labels.csv against RULES.md before it is frozen or used.

Checks every row for: an allowed answer, a proof copied exactly from the policy
text, an empty proof for "Not mentioned", and filled labelled_by / ai_changed.
Exits with code 1 if anything fails, so it can run before scoring.

Usage:
  python scripts/check_test_labels.py
  python scripts/check_test_labels.py --labels data/test_policies/labels.csv
"""
import argparse
import csv
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

ALLOWED = {
    "sale": ["Yes", "Says they don't", "Says they don't, with exceptions", "Only if you agree",
             "Only if the company is sold", "Not mentioned"],
    "ads": ["Yes", "Says they don't", "Not mentioned"],
    "sharing": ["Yes", "Says they don't", "Not mentioned"],
    "location": ["Yes", "Says they don't", "Not mentioned"],
    "retention": ["Keeps some data indefinitely", "States a time limit", "Time limit for some data only",
                  "No clear time limit", "Not mentioned"],
    "delete": ["Yes", "Says you can't", "Not mentioned"],
    "optout": ["Yes", "Says you can't", "Not mentioned"],
    "changes": ["Yes, they'll tell you", "Can change it without telling you", "Not mentioned"],
}
ORDER = list(ALLOWED)


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKC", s)
    s = s.translate(str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"', " ": " "}))
    s = s.replace("​", "").replace("­", "")
    s = re.sub(r"[‐-―]", "-", s)
    return re.sub(r"\s+", " ", s).strip().lower()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--labels", default=str(ROOT / "data/test_policies/labels.csv"))
    args = ap.parse_args()

    with open(args.labels, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    issues = defaultdict(list)
    per_policy = defaultdict(list)
    texts = {}
    counts = Counter()

    for i, r in enumerate(rows, start=2):  # row 1 is the header
        pid, q = r["policy_id"].strip(), r["question_id"].strip()
        ans, proof = r["answer"].strip(), r["proof"].strip()
        where = f"line {i} ({pid} {q})"
        per_policy[pid].append(q)
        counts[(q, ans)] += 1

        if q not in ALLOWED:
            issues["unknown question_id"].append(where)
            continue
        if ans not in ALLOWED[q]:
            issues["answer not on allowed list"].append(f'{where}: "{ans}"')
        if ans == "Not mentioned" and proof:
            issues['"Not mentioned" has a proof'].append(where)
        if ans and ans != "Not mentioned" and not proof:
            issues["proof missing"].append(where)
        if proof:
            path = ROOT / r["policy_file"].strip()
            if path not in texts:
                raw = path.read_text(encoding="utf-8") if path.exists() else ""
                texts[path] = (raw, norm(raw))
            raw, normed = texts[path]
            if not raw:
                issues["policy text file missing"].append(f"{where}: {path}")
            elif proof not in raw:
                kind = "proof matches only after fixing quotes/spaces" if norm(proof) in normed else "proof not found in policy text"
                issues[kind].append(f"{where}: {proof[:80]}")
        if not r["labelled_by"].strip():
            issues["labelled_by empty"].append(where)
        if r["ai_changed"].strip().lower() not in ("yes", "no", "unknown"):
            issues["ai_changed not yes/no/unknown"].append(f'{where}: "{r["ai_changed"]}"')

    for pid, qs in per_policy.items():
        if qs != ORDER:
            issues["questions missing or out of order"].append(f"{pid}: {qs}")

    print(f"{len(rows)} rows, {len(per_policy)} policies")
    for q in ORDER:
        print(f"  {q}: " + ", ".join(f"{a}={n}" for (qq, a), n in sorted(counts.items()) if qq == q))
    if not issues:
        print("OK: no problems found")
        return 0
    for k, v in issues.items():
        print(f"\n{k}: {len(v)}")
        for x in v[:50]:
            print(f"  {x}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
