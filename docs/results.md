# Results

Every run on a picture that has an answer key, good or bad.

| Date | Reader | Host | Picture | Model alone | Accepted and right | Held | Accepted but wrong | Cost |
|---|---|---|---|---|---|---|---|---|
| 2026-12-22 | Offline OCR only | none | 22 December | not run | 588 of 675 | 87 | 0 | free |
| 2026-12-22 | google/gemma-4-31b-it:free | OpenRouter | 22 December | no reply: all 16 requests rate-limited (429) | none | none | none | free |
| 2026-12-22 | google/gemma-4-26b-a4b-it:free | OpenRouter | 22 December | no reply: all 4 requests rate-limited (429) | none | none | none | free |
| 2026-12-23 | gemma-4-31b-it, first scoring | Google AI Studio | 22 December | 630 of 675 | 630 of 675 | 45 | 0 | free |
| 2026-12-23 | gemma-4-31b-it, same replies after a parser fix | Google AI Studio | 22 December | 675 of 675 | 675 of 675 | 0 | 0 | free |

Notes on 23 December:

- Google's service was busy (503) for much of the run, so the nine replies were collected over three tries.
- The first scoring lost one row from each of the nine strips. The model writes its thinking first and puts the first row on the same line as the closing tag, and the parser dropped that line. The fix is in `src/vision.ts` with a test. The model was not asked again, and the answer key was not changed.
- Google AI Studio is not a Bittensor subnet. This run is a free test, not the Chutes integration.
