# Feederproof

**EEDC, the electricity company for Nigeria's South-East, publishes how many hours of power each Band A area got, but only as a picture. Feederproof turns that picture into figures you can search and check against the 20-hour rule.**

In EEDC's table for 1 to 21 December 2026, 88 of the 130 Band A feeders averaged under 20 hours a day, and 79 averaged under 18. A good average can also hide bad days: UNN 11KV averaged 20.57 hours and shows green, but had 14, 11 and 14 hours on 18, 19 and 20 December.

Built for the 2026 Bittensor Global Hackathon, Track 3 (Build with Bittensor Subnets).

**Try it: https://feederproof.vercel.app**

Read [the pitch](docs/pitch.md): who it is for, why it uses Bittensor, and how it can grow.

## For readers outside Nigeria

- **EEDC** is the Enugu Electricity Distribution Company. It delivers electricity to homes and businesses in five South-East states: Abia, Anambra, Ebonyi, Enugu and Imo.
- **Ikeja Electric (IKEDC)** does the same job in part of Lagos. It publishes notices about the Band A feeders that fell short, and this project uses some of them as test data. The live app covers EEDC only.
- **A feeder** is the power line that supplies an area. People on the same feeder usually have power, or lose it, together. The 11KV or 33KV in its name is the line's voltage.
- **Bands** sort feeders by the least power they should get each day: 20 hours for Band A, 16 for B, 12 for C, 8 for D and 4 for E. Band A customers pay the highest price.
- **NERC**, the Nigerian Electricity Regulatory Commission, is the national regulator. Its order tells EEDC to publish Band A supply hours on its website every day. After two short days in a row, EEDC must publish an explanation. After seven, the feeder must be downgraded.

## How it works

![The picture is read by a vision model and by offline OCR, checked, then tested against the 20-hour rule](docs/architecture.png)

The Chutes and Numinous steps are built, but neither has had a real run yet.

1. **Find the table.** Code finds the rows and columns in the picture and reads the colour of each average.
2. **Read it twice.** A vision model reads every row. Offline OCR reads it separately.
3. **Settle each figure.** If the two disagree, the figure is held for a person. An average must also fit a whole number of hours over the month, match its colour, and fit the visible days.
4. **Apply the rule.** Plain code counts runs of days under 20 hours. No AI is involved in this step.

## What works today

Every scored run is listed in [docs/results.md](docs/results.md).

| Part | State |
|---|---|
| Finding the table: 135 rows, all 135 colours match | Works on the 22 December picture, both as a phone screenshot and as EEDC's original file |
| Offline OCR | 651 of 675 figures right, 24 held, 0 wrong, on EEDC's original 22 December file. On a phone screenshot of it: 587 right, 88 held, 0 wrong |
| Rule check | Works, tested on real Ikeja Electric and EEDC figures |
| Vision model step | On EEDC's original 22 December file, `gemma-4-31b-it` on Google AI Studio read 675 of 675 figures right. After the check against OCR, 674 were accepted, 1 was held and 0 were wrong. This was a free test, not on a Bittensor subnet |
| Chutes (subnet 64) as the reader | Not yet run |
| Joining several pictures | Built. It holds any day the pictures disagree on, and checks new days against the rise in the month's total. Tested with made-up tables, because only one day's picture has been saved so far |
| Forecast (Numinous, subnet 6) | Built, and tested only against a pretend server. No real forecast has been made yet. On 2 January 2027 Numinous's server answered 404 at the address in its own docs |
| Evidence store (Hippius, subnet 75) | Works. EEDC's original 22 December picture was stored on 26 December and read back unchanged. The live site gets the picture from there with a read-only key, and uses its own packed copy if Hippius cannot be reached |
| Notice when EEDC's table is old | Built. It says when EEDC last updated the table and when we last checked, once the gap is more than two days |
| Web app | Live at https://feederproof.vercel.app: search by area or feeder, hours, rule, picture check and complaint letter |

## Run it

You need Node 20.12 or newer.

```bash
npm install
npm test
npm run read -- pictures/eedc-2026-12-22.png --last-day 2026-12-21 --ocr-only
npm run score -- data/2026-12-21.ocr.json fixtures/eedc-2026-12-22.key.csv
npm run feeder -- data/2026-12-21.ocr.json "UNN 11KV"
```

`read` takes a minute or two and needs no key. To add the vision model, copy `.env.example` to `.env`, fill in a key, and leave out `--ocr-only`.

To open the web app, run `npm run build`, then `npm start`, and go to http://127.0.0.1:4173.

`npm run forecast` shows what it would ask Numinous about tomorrow. `npm run lookback -- <table.json>` tests the forecast on a day already published, by hiding that day. Both ask only with `--ask` and a number, and stop at 10 US cents. `npm run store` copies the pictures to Hippius. These need keys, shown in `.env.example`.

`npm run collect` saves the picture now on EEDC's page into `pictures/`, with the time and its SHA-256 fingerprint, unless it is already there. If the Hippius keys are set, it also copies there any picture that is missing. EEDC's site has refused connections from outside Nigeria, so run it from there.

## Limits

- It repeats what EEDC published. It does not measure supply, and it never says a customer is owed money.
- The OCR and table finder were tuned on one day's table. Other days are not tested yet.
- When OCR is unsure of a day figure, a wrong reading from the model would be accepted. The check against the next picture is built to catch this, but it needs a second day's picture to work on.
- MainPower feeders are in Enugu State, which has its own regulator, so the national rules may not apply there.
- It never uses EEDC's compensation files, which appear to list individual customers.

## Sources

- [EEDC Band A feeder availability](https://enugudisco.com/index.php/feeder-compliance/band-a-feeder-availability), updated 22 December 2026
- [NERC's April 2025 order for EEDC](https://nerc.gov.ng/wp-content/uploads/2025/04/EEDC-MYTO-APR-2025.pdf): section 10 for the publishing and short-day rules, and its feeder lists for the hours in each band
- [KPMG on the Band A price rise of April 2024](https://kpmg.com/ng/en/insights/2024/04/macroeconomic-snapshot-17th-april-2024.html)
- [Ikeja Electric public notices](https://www.ikejaelectric.com/public-notice-609/), used as test data
- The areas in `data/areas.csv` were typed from the same picture and compared with OCR: 113 of 135 rows matched exactly, and the rest were checked by eye
- The answer key in `fixtures/` was typed from the picture. OCR of EEDC's original file agrees with 651 of its 675 figures, and a vision model agrees with all 675. No person has checked the rest yet.
