#!/usr/bin/env python3
"""
Train the tie-breaking MessageType model: multinomial naive Bayes over binary token features.

Pure Python 3 (no packages). Features come from the same TypeScript featurize() the app runs:

    npx tsx tools/featurize.ts     # writes tools/.work/train.jsonl (group A) and heldout.jsonl (group B)
    python3 tools/train.py         # writes src/core/model-weights.json and tools/model-report.json

Training data uses only template group A; the held-out set uses group B, whose banks, senders and wording
differ from training. The held-out number is reported as is.
"""
import json
import math
import os
import random
import sys
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
WORK = os.path.join(HERE, ".work")
OUT_WEIGHTS = os.path.join(ROOT, "src", "core", "model-weights.json")
OUT_REPORT = os.path.join(HERE, "model-report.json")

CLASSES = ["personal", "unknown", "otp", "transaction", "reminder", "delivery", "promotional", "spam", "service"]
ALPHA = 0.5
MIN_DF = 3
MAX_FEATURES = 2500
SCALE = 100  # weights stored as round(log-prob * SCALE)


def load(name):
    rows = []
    with open(os.path.join(WORK, name), encoding="utf-8") as f:
        for line in f:
            if line.strip():
                r = json.loads(line)
                rows.append((r["y"], set(r["x"]), r["t"]))
    return rows


def train(rows):
    df = Counter()
    for _, x, _ in rows:
        df.update(x)
    vocab = [f for f, c in df.items() if c >= MIN_DF]
    n_c = Counter(y for y, _, _ in rows)
    fc = {c: Counter() for c in CLASSES}
    for y, x, _ in rows:
        fc[y].update(f for f in x if df[f] >= MIN_DF)

    # keep the features whose class distribution differs most from the prior (information gain)
    n = len(rows)
    def info_gain(f):
        present = df[f]
        absent = n - present
        g = 0.0
        for c in CLASSES:
            for cnt, tot in ((fc[c][f], present), (n_c[c] - fc[c][f], absent)):
                if cnt and tot:
                    p_joint = cnt / n
                    g += p_joint * math.log(cnt / tot / (n_c[c] / n))
        return g
    vocab.sort(key=info_gain, reverse=True)
    vocab = vocab[:MAX_FEATURES]
    vs = set(vocab)

    total = {c: sum(v for f, v in fc[c].items() if f in vs) for c in CLASSES}
    V = len(vocab)
    prior = [math.log((n_c[c] + 1) / (n + len(CLASSES))) for c in CLASSES]
    feats = {}
    for f in vocab:
        lp = [math.log((fc[c][f] + ALPHA) / (total[c] + ALPHA * V)) for c in CLASSES]
        mean = sum(lp) / len(lp)  # a per-feature constant does not change the arg-max or the softmax
        feats[f] = [round((v - mean) * SCALE) for v in lp]
    return {"prior": [round(p, 4) for p in prior], "features": feats}


def predict(model, x):
    s = list(model["prior"])
    for f in x:
        w = model["features"].get(f)
        if w:
            for i in range(len(s)):
                s[i] += w[i] / SCALE
    best = max(range(len(s)), key=lambda i: s[i])
    z = sum(math.exp(v - s[best]) for v in s)
    return CLASSES[best], 1 / z


def evaluate(model, rows):
    ok = 0
    per = defaultdict(lambda: [0, 0])
    conf = defaultdict(Counter)
    for y, x, _ in rows:
        p, _ = predict(model, x)
        per[y][1] += 1
        conf[y][p] += 1
        if p == y:
            ok += 1
            per[y][0] += 1
    return ok / max(1, len(rows)), {k: round(v[0] / v[1], 4) for k, v in sorted(per.items())}, {k: dict(v) for k, v in conf.items()}


def main():
    train_rows = load("train.jsonl")
    held_rows = load("heldout.jsonl")

    # template-grouped validation inside group A: hold out a third of the A templates
    rnd = random.Random(7)
    templates = sorted({t for _, _, t in train_rows})
    rnd.shuffle(templates)
    val_t = set(templates[: len(templates) // 3])
    fit = [r for r in train_rows if r[2] not in val_t]
    val = [r for r in train_rows if r[2] in val_t]
    m_val = train(fit)
    val_acc, _, _ = evaluate(m_val, val)

    model = train(train_rows)
    train_acc, _, _ = evaluate(model, train_rows)
    held_acc, held_per, held_conf = evaluate(model, held_rows)
    held_nontxn_acc, _, _ = evaluate(model, [r for r in held_rows if r[0] != "transaction"])
    held_macro = sum(held_per.values()) / len(held_per)

    weights = {"version": 1, "classes": CLASSES, "scale": SCALE, "prior": model["prior"], "features": model["features"]}
    with open(OUT_WEIGHTS, "w", encoding="utf-8") as f:
        json.dump(weights, f, separators=(",", ":"), sort_keys=True)

    # a few held-out rows with the Python prediction, so the TS test can check it computes the same thing
    checks = []
    for y, x, t in held_rows[:: max(1, len(held_rows) // 25)][:25]:
        p, conf = predict(model, x)
        checks.append({"x": sorted(x), "pred": p, "conf": round(conf, 4)})

    report = {
        "model": "multinomial naive Bayes, binary unigram+bigram+sender features",
        "features": len(model["features"]),
        "train_rows": len(train_rows),
        "heldout_rows": len(held_rows),
        "train_accuracy": round(train_acc, 4),
        "grouped_template_validation_accuracy": round(val_acc, 4),
        "heldout_accuracy": round(held_acc, 4),
        "heldout_accuracy_excluding_transactions": round(held_nontxn_acc, 4),
        "heldout_macro_recall": round(held_macro, 4),
        "heldout_per_class_recall": held_per,
        "heldout_confusion": held_conf,
        "weights_bytes": os.path.getsize(OUT_WEIGHTS),
        "checks": checks,
    }
    with open(OUT_REPORT, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=1)
    print(json.dumps({k: v for k, v in report.items() if k != "checks"}, indent=1))


if __name__ == "__main__":
    sys.exit(main())
