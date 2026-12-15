# CoreForge CPA — AI Disclosure

**Version 2026-12-15**

## This software was made by an AI.

At the explicit request of the owner: **CoreForge CPA — the entire application: code,
compiler, simulator, flasher, translations, tutorials, legal documents, design — was
created by an AI assistant (a large language model operating on Arena.ai's Agent Mode).**

- The owner does **not** claim to have written this code and does not want credit for it.
- The AI does not retain rights to the output; the project is published openly by its
  owner under the CoreForge Community License.
- No human developers were involved in writing the source in this repository.

## About the offline "AI pal" (Chip)

The in-app assistant "Chip" is **not** a cloud LLM and does **not** call any external
AI service. It is a deterministic, rule-based assistant that runs entirely on your
device: it reads your code through the app's own compiler and analysis engines, and
answers from a built-in embedded-systems knowledge base (glossary, recipes, math
parser). Nothing you type into it leaves your device, and it cannot "phone home."

When the app mentions optional online AI features (future extras), those will always
be opt-in, clearly labeled, and never required for core functionality.

## Why this disclosure exists

1. Honesty: the owner explicitly wants AI authorship known.
2. Trust: users deserve to know who (or what) built the tools they rely on.
3. Provenance: it's original AI-generated work, not a copy of someone else's product.

## Reporting errors in AI-made code

AI-generated software can contain subtle bugs — exactly why this project ships a
stress-test suite (tests/REPORT.md), crash guards that surface every failure, and a
diagnostics engine that shows precise line-level errors. If you find a problem, please
open a GitHub Issue. Honest reports improve the app for everyone.
