"""Check the report card doesn't get confused or glitch on messy pastes.

    python -m scripts.stress_report [--policies P01 P02 ...]

Part 1, same policy, messy paste: every labelled test policy is re-pasted the ways
users actually paste (no blank lines, all on one line, HTML left in, page junk
around it, pasted twice, straight quotes). Each version should give the same 8
answers as the clean text. Reports how often the answers change, and accuracy
against labels.csv for each version.

Part 2, inputs that aren't a normal policy: empty text, a recipe, a cookie
banner, terms of service, other languages, binary junk and very long text. None
may crash or take long, and non-policies should not get confident answers.

Exits with code 1 if anything crashes, any report takes over --max-seconds, or a
messy paste changes more than --max-flip of the answers.
"""
import argparse
import csv
import json
import random
import re
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

from inkwell.report import ORDER, build_report
from inkwell.stage1 import segment

ROOT = Path(__file__).resolve().parents[1]
LABELS = ROOT / "data/test_policies/labels.csv"
CARD_TO_LABEL = {"Yes, or it may count as a sale": "Yes"}

JUNK_TOP = ("Skip to main content\nHome  Shop  About  Contact\nWe use cookies to improve your experience. "
            "Accept all  Reject  Manage preferences\n")
JUNK_BOTTOM = "\n© 2026 Company. All rights reserved.  Terms  Privacy  Cookie settings  Sitemap\nFollow us on Instagram"


def variants(text):
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    yield "clean", text
    yield "no_blank_lines", "\n".join(paragraphs)
    yield "one_line", re.sub(r"\s+", " ", text)
    yield "html", "<html><body><nav>Home | Shop</nav>" + "".join(f"<p>{p}</p>" for p in paragraphs) + "<footer>© 2026</footer></body></html>"
    yield "page_junk", JUNK_TOP + text + JUNK_BOTTOM
    yield "pasted_twice", text + "\n\n" + text
    yield "straight_quotes", text.translate(str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"'}))
    yield "windows_endings", text.replace("\r\n", "\n").replace("\n", "\r\n")


EDGE = {
    "empty": "",
    "spaces": "   \n\n\t  ",
    "one_word": "privacy",
    "recipe": "Preheat the oven to 180C. Mix the flour, sugar and eggs. Bake for 25 minutes until golden.\n\nServe warm.",
    "cookie_banner": "We use cookies to give you the best experience. By clicking Accept, you agree to our use of cookies. Accept all. Reject all. Cookie settings.",
    "terms_of_service": ("Terms of Service. By using the Service you agree to these Terms. You must be 18 or older. "
                         "We may terminate your account at any time. These Terms are governed by the laws of Delaware.\n\n"
                         "Limitation of liability. The Service is provided as is."),
    "spanish": ("Política de privacidad. Recopilamos su nombre y correo electrónico. No vendemos sus datos personales. "
                "Puede solicitar la eliminación de sus datos en cualquier momento."),
    "emoji_and_symbols": "🍪🍪🍪 We ❤️ privacy!!! >>> ### *** ~~~ " * 50,
    "binary_junk": "".join(chr(random.Random(1).randint(0, 0x2FF)) for _ in range(20000)),
    "long_single_line": ("We collect information and may share it with partners and service providers for advertising " * 12000)[:1_000_000],
    "many_short_lines": "\n".join(f"Line {i}: we may update this policy." for i in range(27000))[:1_000_000],  # The API rejects more than 1 MB.
    "no_punctuation": ("we collect your data we share it with partners we keep it as long as necessary you can opt out " * 3000),
}


def answers(text):
    report = build_report(segment(text))
    return {c["id"]: CARD_TO_LABEL.get(c["label"], c["label"]) for c in report["checks"]}


def timed(text):
    t = time.perf_counter()
    try:
        a = answers(text)
        return a, time.perf_counter() - t, None
    except Exception as e:  # The point is to catch these.
        return None, time.perf_counter() - t, f"{type(e).__name__}: {e}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--policies", nargs="*", help="policy ids; unlabelled ids (e.g. P41) are checked for consistency only")
    ap.add_argument("--max-seconds", type=float, default=5.0)
    ap.add_argument("--max-flip", type=float, default=0.05, help="share of answers a messy paste may change")
    ap.add_argument("--out", default=str(ROOT / "reports/stress_report.json"))
    args = ap.parse_args()

    gold = defaultdict(dict)
    files = {}
    for r in csv.DictReader(open(LABELS, newline="", encoding="utf-8")):
        gold[r["policy_id"]][r["question_id"]] = r["answer"]
        files[r["policy_id"]] = r["policy_file"]
    pids = args.policies or sorted(gold)
    for pid in pids:
        files.setdefault(pid, f"data/test_policies/text/{pid}.txt")
    labelled = [p for p in pids if p in gold]

    failures = []
    flips = defaultdict(Counter)   # variant -> question -> changed answers
    correct = defaultdict(int)     # variant -> correct answers
    slowest = defaultdict(float)
    flip_examples = defaultdict(list)
    for pid in pids:
        text = (ROOT / files[pid]).read_text(encoding="utf-8")
        clean = None
        for name, v in variants(text):
            a, secs, err = timed(v)
            slowest[name] = max(slowest[name], secs)
            if err:
                failures.append(f"{pid} {name}: crashed: {err}")
                continue
            if secs > args.max_seconds:
                failures.append(f"{pid} {name}: took {secs:.1f}s")
            if name == "clean":
                clean = a
            if pid in gold:
                correct[name] += sum(a[q] == gold[pid][q] for q in ORDER)
            if clean:
                for q in ORDER:
                    if a[q] != clean[q]:
                        flips[name][q] += 1
                        flip_examples[name].append(f"{pid} {q}: {clean[q]!r} -> {a[q]!r}")

    n = len(pids) * len(ORDER)
    print(f"Part 1: {len(pids)} policies x {len(ORDER)} questions, re-pasted {len(slowest)} ways\n")
    print(f"{'paste':<16} {'answers changed':>15} {'accuracy':>9} {'slowest':>8}")
    summary = {"part1": {}, "part2": {}}
    for name in slowest:
        changed = sum(flips[name].values())
        acc = correct[name] / (len(labelled) * len(ORDER)) if labelled else float("nan")
        print(f"{name:<16} {changed:>8} ({changed / n:>4.0%}) {acc:>9.2f} {slowest[name]:>7.2f}s")
        summary["part1"][name] = {"answers_changed": changed, "share_changed": round(changed / n, 3),
                                  "accuracy": round(acc, 3), "slowest_seconds": round(slowest[name], 2),
                                  "changed_by_question": dict(flips[name]), "examples": flip_examples[name][:15]}
        if name != "clean" and changed / n > args.max_flip:
            failures.append(f"{name}: {changed / n:.0%} of answers changed (limit {args.max_flip:.0%})")

    print("\nPart 2: inputs that aren't a normal policy\n")
    for name, text in EDGE.items():
        a, secs, err = timed(text)
        said = {} if a is None else {q: v for q, v in a.items() if v != "Not mentioned"}
        status = "CRASH " + err if err else f"{secs:.2f}s, {len(said)} answers given"
        print(f"  {name:<18} {status}")
        summary["part2"][name] = {"error": err, "seconds": round(secs, 2), "answers_given": said}
        if err:
            failures.append(f"edge {name}: crashed: {err}")
        elif secs > args.max_seconds:
            failures.append(f"edge {name}: took {secs:.1f}s")

    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    summary["failures"] = failures
    Path(args.out).write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\n{'OK' if not failures else 'PROBLEMS'}: {len(failures)} problem(s). Details in {Path(args.out).resolve().relative_to(ROOT).as_posix()}")
    for f in failures:
        print("  " + f)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
