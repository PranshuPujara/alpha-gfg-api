# Fixture provenance (read before trusting these)

| file | provenance |
|---|---|
| `potd.json` | **Verbatim** live capture, 2026-11-27 (`problems-of-day/problem/today/`). |
| `problems-page.json` | **Envelope keys and item key-set are real** (captured 2026-11-27). Item 1 ("Indexes of Subarray Sum": id, slug, level, accuracy, submissions, marks) is real; its `tags`, and items 2–3, are *shape-faithful reconstructions*. |
| `problem-detail.json` | Real top-level/`extra` **key set**; values are reconstructed (short placeholders), not copied. |
| `profile.json` | Real **key set** (`data.*`); values are placeholders (the live user's values were not stored). |

They prove the normalizers handle the real *shapes*. They do **not** prove GFG's live values — that is what `npm run smoke` is for.
The submissions endpoint (`POST …/user/problems/submissions/`) has **no** real fixture: its shape is unverified.
