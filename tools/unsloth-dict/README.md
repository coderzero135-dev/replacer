# Build-Time Dictionary Audit & Unsloth Curation (`tools/unsloth-dict`)

Replacer enforces `< 1 ms` keystroke latency and zero networking/GPU dependencies inside `replacer.exe`. Rather than embedding an LLM at runtime, use **Unsloth** at build time on a developer GPU to curate domain vocabulary and typo-confusion datasets that compile down into static SymSpell frequency rows under `crates/engine/data/`.

## 1. Validate existing offline dictionaries (no extra packages needed)

```bash
python tools/unsloth-dict/validate_dict.py
```

Audits all 9 language files (`en_us`, `es`, `fr`, `de`, `pt`, `it`, `nl`, `pl`, `tr`) for formatting, duplicate entries, invalid frequencies, and golden English targets.

## 2. Generate SFT typo-pair JSONL or propose vocabulary with Unsloth

```bash
# Export synthetic keyboard transposition training pairs for fine-tuning
python tools/unsloth-dict/unsloth_curate.py --domain devtools --export-jsonl tools/unsloth-dict/typo_pairs.jsonl

# Optional (on a CUDA workstation with Unsloth installed: pip install unsloth)
python tools/unsloth-dict/unsloth_curate.py --domain devtools --run-unsloth --limit 40
```

Review any generated `<word> <freq>` candidates and merge into `crates/engine/data/`, then re-run `validate_dict.py` and `cargo test -p replacer-engine`.
