# Changelog

## 0.2.0
- **fix:** `descriptionText` — HTML entities such as `&le;` `&times;` `&#8804;` are decoded (once); `<sup>`/`<sub>` stay readable (`10^5`, `a_i`) instead of being flattened (`105`).
- **new:** `GET /catalog/problems` — whole catalog, gzip, ETag/304.
- **new:** `?fresh=1` on `/users/:handle[/streak|/solved|/stats]` — cache bypass, guarded by `FRESH_MIN_AGE_SEC` (default 8 s), response is `no-store`.
- 7 new tests (57 total).

## 0.1.0
- Initial release.
