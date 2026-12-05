# Electricity tariffs (MEA / PEA)

## Where the numbers come from
The published reference bundle lives on the server (`tariff_bundles` table,
seeded from `packages/shared/src/tariff-data.ts`, revision 1). Every schedule,
Ft period and VAT period carries its **source** (title, URL, publisher), the
date it was **verified**, and its **effective dates**. The app shows these in
the bill breakdown and tariff screens.

| Item | Value (revision 1) | Effective | Source |
|---|---|---|---|
| MEA 1.1 / PEA 1.1.1 — residential, small meter, ≤150 kWh/month | service ฿8.19; 0–15 kWh ฿2.3488, 16–25 ฿2.9882, 26–200 ฿3.0000, 201–400 ฿4.1584, >400 ฿4.3583 | 1 Sep 2026 – | MEA service-rate page; PEA tariff structure 2026 (PDF) |
| MEA 1.2 / PEA 1.1.2 — residential, other | service ฿24.62; 0–200 ฿3.0000, 201–400 ฿4.1584, >400 ฿4.3583 | 1 Sep 2026 – | same |
| MEA 1.3.2 / PEA 1.2.2 — residential TOU, low voltage | service ฿24.62; On-Peak ฿5.7982, Off-Peak ฿2.6369 | 1 Sep 2026 – | same |
| Ft | 16.23 satang/kWh | May–Aug 2026 and Sep–Dec 2026 | ERC (กกพ.) Ft table; ERC resolution 22 Jul 2026 via PEA |
| VAT | 7 % | 1 Oct 2025 – 30 Sep 2027 | Royal Decree extending the reduced rate (via KPMG Tax News Flash) |

TOU window: On-Peak Mon–Fri 09:00–22:00; Off-Peak all other hours, weekends
and public holidays (see LIMITATIONS.md: holidays are not modelled in
estimates).

## Formula (`computeBill`, `packages/shared/src/tariffs.ts`)
```
energy   = Σ tier kWh × tier rate               (normal)
         = peak kWh × peak rate + off-peak kWh × off-peak rate   (TOU)
ft       = kWh × Ft satang / 100
subtotal = energy + service charge + ft
VAT      = subtotal × VAT rate
total    = subtotal + VAT                       (each step rounded to 0.01)
```
The schedule is chosen by provider (from the province: Bangkok, Nonthaburi
and Samut Prakan → MEA, otherwise PEA), plan (normal/TOU) and meter class
(small/standard), and by the bill date. If no Ft/VAT period covers the date the
latest one is used and the result is flagged as possibly out of date.

Forecasts (`predictCycle`, `packages/shared/src/analytics.ts`) project the
cycle's kWh from meter readings when a reading in the current cycle can be
compared with the value at the cycle start (or with an earlier reading in the
same cycle): kWh/day × days in the cycle. Otherwise they use the appliances
(watts × quantity × hours, weekday/weekend hours, standby), scaled by a
calibration factor from the most recent recorded bill when one exists.

## Publishing new rates
1. Copy the current bundle (`GET /v1/reference/tariffs` → `.bundle`) to a JSON
   file, edit it, bump `revision`, set `publishedAt`, and fill `source` +
   `verifiedAt` for every changed item. Add new periods rather than editing
   old ones (bills for past dates keep using the old period).
2. `npm run tariffs:import -w @nextwatt/server -- path/to/bundle.json`
   validates the file (every item must name a source; revision must increase)
   and publishes it.
3. Apps pick it up on their next check (start, resume, reconnect, or the
   refresh button); unchanged clients get `304 Not Modified`.

Ft changes every four months: publish the next Ft period before it starts,
otherwise apps show "อัตรานี้อาจไม่เป็นปัจจุบัน" (may be out of date) for bills
after the last known period.
