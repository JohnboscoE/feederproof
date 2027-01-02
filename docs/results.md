# Results

Every run on a picture that has an answer key, good or bad.

| Date | Reader | Host | Picture | Model alone | Accepted and right | Held | Accepted but wrong | Cost |
|---|---|---|---|---|---|---|---|---|
| 2026-12-22 | Offline OCR only | none | 22 December | not run | 588 of 675 | 87 | 0 | free |
| 2026-12-22 | google/gemma-4-31b-it:free | OpenRouter | 22 December | no reply: all 16 requests rate-limited (429) | none | none | none | free |
| 2026-12-22 | google/gemma-4-26b-a4b-it:free | OpenRouter | 22 December | no reply: all 4 requests rate-limited (429) | none | none | none | free |
| 2026-12-23 | gemma-4-31b-it, first scoring | Google AI Studio | 22 December | 630 of 675 | 630 of 675 | 45 | 0 | free |
| 2026-12-23 | gemma-4-31b-it, same replies after a parser fix | Google AI Studio | 22 December | 675 of 675 | 675 of 675 | 0 | 0 | free |
| 2026-12-26 | Offline OCR only | none | 22 December, EEDC's original PNG | not run | 651 of 675 | 23 | **1** | free |
| 2026-12-26 | Offline OCR only, after a voting fix | none | 22 December, EEDC's original PNG | not run | 651 of 675 | 24 | 0 | free |
| 2026-12-26 | Offline OCR only, after a voting fix | none | 22 December | not run | 587 of 675 | 88 | 0 | free |
| 2026-12-26 | `gemma-4-31b-it` | Google AI Studio | 22 December, EEDC's original PNG | not finished: 1 of 9 parts, after 12 tries stopped by "high demand" answers and dropped connections | none | none | none | free |
| 2027-01-02 | `gemma-4-31b-it`, the 26 December run finished | Google AI Studio | 22 December, EEDC's original PNG | 675 of 675 | 674 of 675 | 1 | 0 | free |

Notes on 23 December:

- Google's service was busy (503) for much of the run, so the nine replies were collected over three tries.
- The first scoring lost one row from each of the nine strips. The model writes its thinking first and puts the first row on the same line as the closing tag, and the parser dropped that line. The fix is in `src/vision.ts` with a test. The model was not asked again, and the answer key was not changed.
- Google AI Studio is not a Bittensor subnet. This run is a free test, not the Chutes integration.

Notes on 26 December:

- "22 December" on its own means the phone screenshot in `fixtures/`. The original PNG is the same table, saved from EEDC's page, in `pictures/`.
- On the original, OCR accepted 1.76 for GRA OWERRI 11KV (row 131). The picture says 7.76, so the answer key is right. Two tries had read 1.76 and one had read 7.76.
- The fix: two matching tries are now enough only when no other try disagrees. Otherwise it takes three. This also holds one more figure on the screenshot, where the score went from 588 to 587.
- The 23 December vision run was scored before this fix. Its table still holds the older OCR readings.

Note on 2 January: the nine replies were collected between 26 December and 2 January, because the service was often busy. The held figure is the average for MARYLAND 11KV (row 104). The model read 7.24 and OCR read 1.24.

## Evidence store

| Date | Store | Picture | Result |
|---|---|---|---|
| 2026-12-26 | Hippius, Bittensor subnet 75 | `eedc-2026-12-22.png`, 829,213 bytes | Stored, read back, and the SHA-256 matched: `6dcf10e08e1f639f69aa2c5bb3c421fab512f159f21c7e65ec9793c4c1d8388b`. A second run found it there and sent nothing |
| 2026-12-27 | Hippius, Bittensor subnet 75 | the same picture, fetched by the live site | Three requests out of three were served from Hippius, and the SHA-256 matched. The site's key can read but not add or delete: both were refused with 403 |

## Forecasts

| Date | Service | Asked | Result | Cost |
|---|---|---|---|---|
| 2027-01-02 | Numinous-1, Bittensor subnet 6 | 1 question about a day already published | No forecast: the server answered 404. The address matches Numinous's docs, but the server's own list of addresses (`/openapi.json`) does not include it | none |
| 2027-01-02 | Numinous prediction jobs | 1 question about the next day | No forecast: the server answered 404 | none |
