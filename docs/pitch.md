# Feederproof: the pitch

**Nigerians on the highest electricity price are promised at least 20 hours of power a day. Feederproof shows them, for free, whether they got it, and keeps the proof.**

Live now: https://feederproof.vercel.app

## The problem

The Industrial Awka feeder supplies part of a city in south-east Nigeria. It is on Band A, which means at least 20 hours of power a day. From 18 to 21 December 2026, its electricity company published these hours for it: **8, 7, 6 and 5**.

Band A customers pay over three times the price of the next band: ₦209.50 a unit against ₦66.47 on the regulator's April 2025 list [2]. A feeder is the power line that supplies an area, and everyone on it shares the same promise.

That company is EEDC, which has 1,676,095 active customers across the South-East [1]. The national regulator orders it to publish its Band A supply hours on its website every day [2]. EEDC publishes them as one picture of a table, showing four days and a monthly average. Nobody can search it or add it up, and I have found no archive of older pictures.

Awka is not a rare case. In EEDC's picture from 22 December 2026:

- **88 of 130** Band A feeders averaged under 20 hours a day.
- **58** were under 20 hours on every one of the four days shown.
- One feeder's good average of 20.57 hours hid three days in a row of 14, 11 and 14 hours.

After two short days in a row, the regulator's order says EEDC must publish an explanation. After seven, the feeder must be downgraded [2]. Customers can't use those rules if they can't see the run.

## What Feederproof does

A customer types their area, such as Nkwelle, and sees each day's hours, the run of short days and what the order says about it. They can open EEDC's original picture, check that it hasn't been changed, and copy a ready-made letter to send.

It repeats only what EEDC published. It never guesses a missing day, and never claims that money is owed.

## Why Bittensor

Evidence about a powerful company shouldn't depend on one other company. Each subnet does a job the product needs:

| Subnet | Job | State on 2 January 2027 |
|---|---|---|
| Hippius (75) | Keeps each original picture after EEDC replaces it | Working on the live site |
| Chutes (64) | Runs the vision model that reads the picture | Built, no real run yet |
| Numinous (6) | Forecasts whether a short run will continue tomorrow | Built, no real run yet. Its model could not be reached on 28 December or 2 January |

## Why it is different

- **Band checkers** tell you which band you are in. They don't show the hours you got.
- **BandWatch AI**, a recent hackathon project, asks people to log their own hours. It covers 30 feeders of three other companies [3].
- **Feederproof** uses the company's own published figures, so the company can't easily dispute them, and it works from the first day without waiting for volunteers.

The history is the lasting advantage. Each saved picture adds days that can't be collected later once EEDC replaces it.

## How it reaches people

1. **Start with EEDC's 130 Band A feeders.** Every feeder has its own link, made to be shared in street, estate and market WhatsApp groups.
2. **Give local radio, reporters and consumer groups a weekly list** of feeders that were short every day. Each story brings people back to check their own.
3. **Add the next company.** Ikeja Electric in Lagos, with 1,347,218 active customers [1], publishes its own Band A notices. The regulator's report covers 11 companies and 12,589,486 active customers in all [1].

## How it pays for itself

Checking a feeder stays free for customers.

The plan is to charge organisations with many sites, such as banks, cold stores, phone-mast operators and estate managers. When a feeder falls short they run generators, so they need to know which sites are affected and for how long. The first paid product would be one monthly report covering all their feeders. Alerts and full history would follow. This is a plan: I haven't tested it with paying customers yet.

Running costs are small because one picture covers all of EEDC's Band A feeders. I estimate 1 to 2 US cents to read each picture on Chutes. A year of daily pictures, at about 1 MB each, fits in the free 2 GiB that Hippius gives.

## Next

- **By 16 January 2027:** a real run on Chutes, and one on Numinous as soon as its model can be reached. Every result will be published, good or bad.
- **By the end of March:** show it to five Band A customers and one organisation with several sites, and change it based on what they say.
- **After that:** add Ikeja Electric, and offer the first paid report.

## Sources

1. [NERC, second quarter 2026 report](https://nerc.gov.ng/wp-content/uploads/2026/09/2026_Q2_Report.pdf), Figure E. NERC is the Nigerian Electricity Regulatory Commission.
2. [NERC's April 2025 order for EEDC](https://nerc.gov.ng/wp-content/uploads/2025/04/EEDC-MYTO-APR-2025.pdf): Table 2 for prices and section 10 for the rules. The state of Enugu now has its own regulator, so the national rules may not apply there.
3. [BandWatch AI's README](https://github.com/Candra0x6/bandwatch-ai), read on 27 December 2026.

Feeder counts come from [EEDC's table updated on 22 December 2026](https://enugudisco.com/index.php/feeder-compliance/band-a-feeder-availability). How each figure was read is in [results.md](results.md).
