---
name: discom-bill-expert
description: How to add a new electricity DISCOM to Solar Bill Bot, or debug an existing one (MSEDCL Maharashtra, MPCZ/MPEZ/MPWZ Madhya Pradesh, JVVNL Jaipur, KESCO Kanpur, MVVNL Lucknow). Covers which bills to collect, how to solve a tariff from printed bills, where each DISCOM plugs into the code, how to verify, and the mistakes already made. Use whenever a new state or DISCOM is mentioned (Ajmer, Jodhpur or any other), when new bill PDFs are supplied, when a bill gives a wrong, missing or confusing result, or when a bill will not reconcile.
---

# DISCOM bill expert

Solar Bill Bot reads a solar customer's electricity bill PDF in the browser and explains the amount. This skill is the method for teaching it a new DISCOM. For MSEDCL detail, also read `.claude/skills/msedcl-bill-diagnosis/SKILL.md`. Where this file and the code disagree, the code wins.

For current status, the checking scripts in `tools/` and the deploy steps, read `docs/HANDOVER-NEW-DISCOM.md`.

## Rules that do not bend

- No LLM in arithmetic or diagnosis. Every figure traces to something printed on the bill.
- `dist/index.html` stays one self-contained file (pdf.js and Google Fonts are the only external loads).
- Bills are customer PII. Never commit them. Name fixtures `<state>-<zone>-<mon><yy>-<units>u.pdf`: filenames reach git through `fixtures/expected.json`.
- The remark payload is an allowlist of figures. Never a name, consumer number or agreement number.
- Never repair or guess OCR text. Photos and image-only PDFs go to a human reviewer.
- Unread is `null`, never `0`. "0 units banked" is a false statement to a customer.
- Commit, push and deploy only when asked.

## Step 1: collect the right bills before writing code

Every serious bug so far came from a narrow sample. Aim for 20 or more bills, and cover this list:

| Need | Why |
|---|---|
| 3+ bills inside the lowest slab, 3+ inside the second | Larger bills pay the low slabs in full, so only their sum is visible. MP's first two rates were wrong until a 9-unit bill arrived. |
| 4+ different months, both sides of 1 April | Tariffs and fuel surcharges change. |
| The same customer in consecutive months | Differences isolate one rate at a time, and show what "previous reading" means. |
| Net exporters, and bills with banked units | Different arithmetic and a different explanation. |
| Periods that are not 28 to 31 days, and months with no reading | These expose how slabs are prorated. |
| Arrears, credits, one-time fees, subsidy | Payable is often not this cycle's charge. |
| A non-solar, a commercial and an old-layout bill | They must be rejected with a specific code. |
| Every sister DISCOM in the state | They may share a template. Prove it, do not assume it. |

Get bills as downloaded PDFs, not photos. Record how many have no text layer: that is the human-review load.

## Step 2: read before parsing

Open 3 or 4 PDFs and write down, by hand, every printed line and how the lines add up. Then answer:

1. Does the bill print its own component sums or formula? MP does, which gives several independent checks. MSEDCL does not, so it is rebuilt from a tariff.
2. Is generation printed? MSEDCL yes. MP no, so the customer is asked for it.
3. Are the history rows gross import or net billed units? Are past export and generation printed at all?
4. What does each label mean? Test a field on every bill before trusting it. MP's `BILL MONTH` differs between two bills with identical dates.
5. What is the billing period? A reading is an instant: readings on 01/10 and 01/11 cover 1 to 31 October.

## Step 3: solve the tariff from the bills

Use the regulator's tariff order as a hypothesis and the printed bills as the proof.

- Solve low slabs from low-unit bills, and the top rate from two bills of one customer.
- Ask what the sample cannot distinguish. If two rate tables both fit, you do not know the rate yet.
- Check fixed charges against import, net units, sanctioned load and contract demand separately.
- Treat fuel surcharge and duty as per-bill readings until proven otherwise.
- **Aim for ₹0.00, and treat a repeated leftover as a wrong formula.** MP left ₹0.32 on every prorated bill. It passed a ₹0.50 tolerance and was shipped as "unexplained". The cause was whole-unit rounding of slab widths.
- **Do not blame the DISCOM for a residual you cannot explain.** Residuals that repeat across unrelated customers are a missing rule.
- Never add a free parameter to make a bill close. Try a few principled candidates, and count how often wrong ones would also fit.

## Step 4: wire it in

Add `{name, claims, parse}` to `PARSERS` in `src/parsers/index.js`, then an entry in `ENGINES` in `src/engine/engines.js` (reconstruct, marginal rate, cost without solar, bands, ladder gate, "prints generation?", what last month's row may show). `engineOf(bill)` throws on an engine it does not know, so a new state cannot be priced at Maharashtra's rates.

Wording is not covered by that lookup. Some text branches still read "MP, otherwise MSEDCL", so check each one:

```
grep -nE "isMP|isRJ|isUP|engine *={2,3} *'(mp|rj|up)'" -r src
```

| File | What a DISCOM needs there |
|---|---|
| `src/parsers/<x>.js` | Parser returning the shared bill object, with specific failure codes |
| `src/engine/tariff-<x>.js` | Slabs, reconstruction, closures, marginal rate |
| `src/engine/engines.js` | One `ENGINES` entry |
| `src/engine/analyse.js`, `diagnose.js`, `provenance.js`, `writeup.js` | Dispatch, rules, charge lines, email text |
| `src/engine/remark.js` | New diagnostic figures, if any |
| `src/ui/render.js`, `app.js` | Ledger, ladder, comparison table, Q&A, generation prompt |
| `src/copy/*.js` | Glossary and failure copy in every supported language |
| `build.js` | Add new files to `MANIFEST` in dependency order |

Contracts: `bill.month` is `'Aug 2026'`, `hist[].m` is `'2026-07'`, dates are `DD-MM-YYYY`. Keep `require` and `module.exports` on single lines, because the build strips them by line. All modules share one global scope in the bundle, so names must be unique.

Positional parsing: match the nearest column within half the real column spacing, bound every search by a printed anchor, and expect headers to wrap over two lines. Build synthetic fixtures from the real layout. A tidy one-line header hid a bug that lost banked units on every MP bill.

## Step 5: verify

1. `npm test`. Put every real bill in `fixtures/expected.json`, including the expected rejections.
2. For each new test, undo the fix and confirm the test fails.
3. Check figures against the PDF, not against the parser's previous output. Regenerated ground truth only proves nothing changed.
4. Render every bill in every language and read the numbers. Scanning for `undefined` misses a plausible wrong rupee figure.
5. Check rupees per unit in every column. MP's effective rate is far below MSEDCL's, so a wrong-engine figure stands out.
6. Re-run the other DISCOMs. Their output must not change.
7. Deploy a draft, upload a real bill, then promote. Check production too: Netlify adds its own badge there.

Show a per-unit rate only on a bill whose energy charge was reproduced. Otherwise show nothing.

Use the parser's own values when measuring, not a regex over page text. State the sample size with every claim. Avoid `toISOString()` for local dates: in India it moves midnight back a day.

## What is known: Madhya Pradesh

- MPCZ, MPEZ and MPWZ share one template. Generation is not printed.
- Energy slabs: 0-50 ₹4.71, 51-150 ₹5.67, 151-300 ₹7.05, above 300 ₹7.24.
- Slab widths are prorated and then **rounded to whole units**: `round(width × billedDays / 30)` for widths 50, 100 and 150. Billed days equal the reading span on some bills and the span minus one on others. What decides this is unknown.
- That rule reproduces 23 of 27 energy charges within ₹0.05. A 360-day catch-up bill closes at 30 days. Three bills stay open, all starting mid-cycle: `mp-cz-jul26-1209u`, `mp-cz-nov26-5227u`, `mp-wz-nov26-908u`.
- Fixed charge above 150 imported units: ₹30 for every 15 units or part. Holds on 32 of 33 bills.
- Fuel surcharge (FPPAS) varies within a month and a DISCOM. Read it off the bill.
- History rows are gross import. Past export and generation are not printed.

## Known defects (checked 17 Dec 2026; confirm before relying on them)

1. Fixed on branch `rajasthan-jvvnl-support`, not yet on the live site: MP's previous-month column was priced with MSEDCL's rates and showed unprinted export and generation as `0`.
2. **Slab rounding is not in the engine.** `slabScaleMP` in `src/engine/tariff-mp.js` tries 30 days and the full span, without whole-unit rounding or span minus one. Four bills that should reconcile do not, and their customers are told to query the DISCOM.
3. MSEDCL's period comes from `readingDates()`, which picks the pair of dates on the page closest to the expected length. It is an inference, not a labelled field.
4. "In line with your own recent months" is said of generation on MSEDCL and MP bills without checking it. Rajasthan checks (`a.genInLine`); the others were left alone so their output did not change.

## What is known: Jaipur (JVVNL), Rajasthan

Solved from 21 readable bills, cycles Nov 2024 to Jul 2026. All 17 with an energy charge rebuild to ₹0.00.

- Two layouts (2025 and 2026) print the same 24 numbered lines. One parser reads both. Text is English and extractable.
- Generation and 12 months of generation, import and export are printed. Bill month `202606` is May's electricity.
- Energy slabs per month are 0-50, 50-150, 150-300, 300-500 and 500+. Old rates (bills to Jun 2025): ₹4.75, 6.50, 7.35, 7.65, 7.95. New rates (seen on 2 bills, Jun and Aug 2026): ₹4.75, 6.00, 7.00, 7.00, 7.50. The change date is unknown: no bill with an energy charge falls between them. The code picks the table that reproduces the bill.
- Odd periods: `round(units / period, 2)`, price it on monthly slabs, multiply by the printed period. Widening the slabs leaves a few paise.
- Electricity duty is ₹0.40 on everything the home used, solar included. Urban cess is ₹0.15 on gross import, and nil on rural connections.
- Surplus export is paid in money on the same bill (line 20), not banked. ₹2.71 a unit on all 4 exporters. A revised ₹3.26 has been reported but not seen on a bill; the rate is read from the bill.
- Free-electricity scheme (line 21), by monthly average net units: up to 100 the whole bill; up to 200 everything except energy past the first 100 (1 bill only); above 200 just the first 100 units' energy. Needs a Mehngai Rahat number.
- Fixed charge and fuel surcharge are read, not modelled. Fuel appears even with zero net units.

Not proved: Ajmer and Jodhpur (refused with `RJ_SISTER_DISCOM`), non-domestic and non-solar rejections on real bills, and any charged bill under 53 units.

## What is known: Kanpur (KESCO) and Lucknow (MVVNL), Uttar Pradesh

Solved from 8 distinct KESCO bills (cycles Apr to Aug 2026); the 7 in the current layout rebuild to ₹0.00. Lucknow shares the template, rates and engine: 10 distinct current-layout bills (cycles Apr to Jul 2026) also rebuild to ₹0.00.

- The company name is sometimes a picture. KESCO is recognised by division codes starting `DIV501`, Lucknow by `DIV302` and `DIV372`, the only prefixes seen. MVVNL also serves other districts: those, and every other UP DISCOM, are refused with `UP_SISTER_DISCOM` until there are bills for them.
- Generation is not printed. History is six months of gross import and peak kW, labelled by issue month.
- Net energy rates: first 150 units ₹5.50, next 150 ₹6.00, rest ₹6.50. The bill prints a higher rate minus a "cross subsidy". Gross and subsidy both rose ₹0.50 on 11 Jul 2026, so a cycle across that date prints every slab twice and rounds units separately in each part.
- Demand charge: ₹110 × billed kW, where billed kW is the higher of recorded peak and 75% of sanctioned load. Not prorated on the one 15-day bill. Penalty: ₹110 for each kW above sanctioned load.
- FPPA is the printed percentage of energy + demand + penalty (+10% to −7.93% seen). Duty is 5% of all of those plus FPPA. On a cycle of several months the printed percentage does not reproduce FPPA.
- The 1% due-date rebate can come back as arrears on the next bill and be cancelled in Table 3. That is not an unpaid bill.
- A peak of 0.00 kW means it was not captured (192-day Lucknow bill). Treat it as unread.
- If the export reading did not move, generation is not asked for: it cannot be split into home use and grid.
- A Table 3 credit can exceed the cycle's charges while old arrears still leave money to pay.
- One September bill's slab table contradicts its own energy charge. The charge is right. A 202-day Lucknow bill does the same.
- One Lucknow net exporter (Nov 2026, 0 billed units, ₹1,590 in credit) rebuilds to ₹0.00; the closing surplus is opening plus export minus import.
- Cycles over 45 days keep the bill's own month label, history moves back one month, and the comparison table shows no percentages. On both long bills the demand charge is billed kW × a whole number of months (6 for 192 days, 7 for 202). Whether that is days ÷ 30 rounded or month starts crossed is unknown, so the line is taken as printed.
- A provisional bill (`Bill Basis: Provisional`) can leave Billed Demand blank. It is refused as `UP_NOT_METERED`, checked before the header.
- The Drive folder named "PVVNL" held a Purvanchal (PuVVNL, `DIV404`) bill, without net metering. Check the company line, not the folder name.
- Outside the Drive folder, two Paschimanchal bills (`DIV100`, `DIV110`, category `LMV1 PV`) and one Madhyanchal bill outside Lucknow (`DIV341`) rebuilt to ₹0.00 on this engine. They are not enabled: one or two bills each.

Not proved: banked units carried across several months, bills under 131 units, the older prepaid layout (refused), commercial rejections on real bills, and any UP DISCOM beyond Kanpur and Lucknow.

When testing, use `node:assert/strict`: in the loose module `deepEqual([0], [null])` passes, which hides an unread value shown as zero.
