#!/usr/bin/env python3
"""
Offline Unsloth build-time vocabulary & typo-confusion dataset generator.

Purpose:
  Run offline on a developer workstation/GPU with Unsloth to generate domain-specific
  vocabulary candidates (e.g., dev tools, medical, bilingual slang) and SFT typo pairs,
  then validate them into SymSpell frequency rows for crates/engine/data/.

  The desktop binary (replacer.exe) NEVER embeds an LLM runtime or HTTP client.
"""

from __future__ import annotations

import argparse
import json
import pathlib
import re
import sys

DEFAULT_MODEL = "unsloth/Qwen2.5-3B-Instruct-bnb-4bit"
WORD_RE = re.compile(r"^[a-zA-Z][a-zA-Z'-]{1,31}$")

DOMAIN_SEEDS: dict[str, list[tuple[str, int]]] = {
    "devtools": [
        ("typescript", 480000),
        ("playwright", 220000),
        ("kubernetes", 390000),
        ("dockerfile", 250000),
        ("localhost", 510000),
        ("middleware", 310000),
        ("refactor", 270000),
        ("async", 450000),
        ("symspell", 95000),
        ("tauri", 140000),
    ],
}


def generate_seed_training_pairs(out_jsonl: pathlib.Path, domain: str) -> int:
    seeds = DOMAIN_SEEDS.get(domain, DOMAIN_SEEDS["devtools"])
    rows = []
    for word, _freq in seeds:
        if len(word) >= 4:
            # Adjacent transposition synthetic training pair for SFT / evaluation
            swapped = word[0] + word[2] + word[1] + word[3:]
            rows.append(
                {
                    "instruction": "Correct the keyboard transposition typo in this single word.",
                    "input": swapped,
                    "output": word,
                }
            )
    out_jsonl.parent.mkdir(parents=True, exist_ok=True)
    out_jsonl.write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n",
        encoding="utf-8",
    )
    return len(rows)


def propose_with_unsloth(model_name: str, domain: str, limit: int) -> list[tuple[str, int]]:
    try:
        from unsloth import FastLanguageModel  # type: ignore
    except ImportError as exc:
        raise RuntimeError(
            "Unsloth is not installed in this Python environment. Install via: pip install unsloth"
        ) from exc

    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=model_name,
        max_seq_length=1024,
        load_in_4bit=True,
    )
    FastLanguageModel.for_inference(model)

    prompt = (
        f"List {limit} common single lowercase ASCII domain words used by {domain} writers "
        "that spellcheckers often corrupt. Output strictly one word per line, no punctuation."
    )
    inputs = tokenizer([prompt], return_tensors="pt").to(model.device)
    outputs = model.generate(**inputs, max_new_tokens=256, use_cache=True)
    decoded = tokenizer.decode(outputs[0][inputs["input_ids"].shape[1] :], skip_special_tokens=True)

    candidates: list[tuple[str, int]] = []
    seen: set[str] = set()
    for line in decoded.splitlines():
        token = line.strip().lower()
        if WORD_RE.match(token) and token not in seen:
            seen.add(token)
            candidates.append((token, 250000))
        if len(candidates) >= limit:
            break
    return candidates


def main() -> int:
    parser = argparse.ArgumentParser(description="Unsloth offline dictionary & typo dataset builder")
    parser.add_argument("--domain", default="devtools", help="Target domain vocabulary pack")
    parser.add_argument("--export-jsonl", type=pathlib.Path, help="Write SFT typo-pair JSONL")
    parser.add_argument(
        "--run-unsloth",
        action="store_true",
        help="Run local 4-bit inference via Unsloth FastLanguageModel",
    )
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--limit", type=int, default=25)
    args = parser.parse_args()

    if args.export_jsonl:
        n = generate_seed_training_pairs(args.export_jsonl, args.domain)
        print(f"Wrote {n} SFT training pairs to {args.export_jsonl}")

    if args.run_unsloth:
        try:
            words = propose_with_unsloth(args.model, args.domain, args.limit)
        except RuntimeError as err:
            print(err, file=sys.stderr)
            return 2
        for w, freq in words:
            print(f"{w} {freq}")
    elif not args.export_jsonl:
        for w, freq in DOMAIN_SEEDS.get(args.domain, DOMAIN_SEEDS["devtools"]):
            print(f"{w} {freq}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
