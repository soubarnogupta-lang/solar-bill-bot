---
name: msedcl-bill-diagnosis
description: How to debug and extend Solar Bill Bot (the MSEDCL solar bill explainer) — extraction/tariff/diagnosis architecture, the real-world billing quirks found in production bills so far, and the debugging workflow that has consistently found root causes on this project. Use this whenever a real MH bill produces a wrong, missing, or confusing result, or when extending the parser/diagnosis engine to a new bill format, DISCOM circle, or category.
---

# Solar Bill Bot — MSEDCL bill diagnosis

Solar Bill Bot takes a customer's MSEDCL electricity bill (PDF) and explains, in plain language, why the bill is what it is: what solar generated, what was exported/self-consumed/imported, what changed since last cycle, and why the amount is high or low. It never uses an LLM for arithmetic or diagnosis — every number is read positionally off the bill and every explanation is produced by a deterministic rule engine, so it can be trusted the way a calculator is trusted.

## Architecture (single source of truth: read the code, this is a map not a copy)

- [src/parsers/extract.js](../../../src/parsers/extract.js) — pdf.js text extraction, positional (`extractItems`), plus the `SCANNED_PHOTO` metadata heuristic (Producer/Creator blocklist for scanning apps like Adobe Scan/CamScanner — those need a human, not more extraction logic).
- [src/parsers/msedcl.js](../../../src/parsers/msedcl.js) — turns raw positioned text items into a structured bill object: category detection, export-offset/banking figures, dynamic FAC-row and fixed-charge reading, arrears (`payable − this-cycle's-own-charge`).
- [src/engine/tariff.js](../../../src/engine/tariff.js) — `reconstruct()` rebuilds the bill's own printed total from first principles (telescopic slab billing, wheeling @ ₹1.60/unit, duty 16%/21%, FAC, fixed charge) using whatever was actually read off the bill (`facOf`/`fixedOf`), never a single hardcoded default.
- [src/engine/diagnose.js](../../../src/engine/diagnose.js) — ordered rule engine; the first rule that fires becomes the headline (`dx[0]`). Order and materiality gating matter as much as correctness — see below.
- [src/engine/analyse.js](../../../src/engine/analyse.js) — orchestrates parse → reconstruct → diagnose into one result.
- [src/ui/](../../../src/ui) — DOM rendering, animated processing reveal, language/view toggles. [src/copy/en.js](../../../src/copy/en.js) / [hi.js](../../../src/copy/hi.js) hold all user-facing strings.
- [build.js](../../../build.js) — concatenates every module into one global-scope script for `dist/index.html` (must stay a single self-contained file). It strips single-line `require()`/`module.exports` statements — **always keep those on their own line**, or the build silently breaks while Node tests keep passing (they use real `require`).
- [fixtures/expected.json](../../../fixtures/expected.json) + `fixtures/*.pdf` (gitignored — real customer PII, never commit) — hand-verified ground truth per bill, run via `test/fixtures.test.js`. `test/diagnose.test.js` covers rule-engine logic with synthetic, PII-free constructed bill objects.

Run `npm test` (uses `node --test`, no directory arg — this Node version needs auto-discovery) before and after any change.

## The core lesson: narrow validation set, not a broken engine

The original ~8-bill sample was all residential, zero arrears, one export-footer format, two FAC vintages, one fixed charge. Every real-bill bug found since has been *that* — a real bill violating a narrow assumption from the sample set — not a new arithmetic bug. **The tariff math has reconciled to exactly ₹0.00 against the printed total on every fixture, every time.** When a bill produces a wrong result, first ask "which narrow assumption does this violate," not "what's newly broken." Known gaps closed so far, roughly in order of discovery:

1. Tariff category (residential vs LT-II commercial) wasn't checked → now read off the plain-ASCII category marker and non-residential is rejected up front.
2. Export-offset footer format varied → positional label-cell fallback added.
3. Real arrears (`payable ≠ this cycle's own charge`) weren't wired up → now derived and diagnosed.
4. FAC table isn't just two vintages → read positionally off the bill (printed directly below the energy-slab row, same columns), not pattern-matched against an enum.
5. Fixed/connection charge isn't always ₹140 (seen ₹130, ₹435 for an 8kW connection) → solved from independently-printed numbers, accepted only when two unrelated printed figures (duty, total) agree with it.
6. A brute-force "solve for total units" fallback could false-positive-close a bill with an unmodeled charge → gated on the wheeling charge (`units × ₹1.60`) independently confirming the unit count first.
7. A month with no meter reading isn't a month with no usage — MSEDCL folds it into the next read, inflating that bill's units. Comparing that bill against a clean recent-average baseline is misleading; suppress growth-comparison rules (`followsZeroMonth` guard) and use "still catching up on a missed reading" phrasing instead.
8. Low generation can be the *cause* of higher import, not an independent fact (`GEN_DRIVES_IMPORT`, causal, checked before generic `CONSUMPTION_GROWTH`) — but only when consumption itself didn't also genuinely grow.
9. The "amount beyond this cycle's own charge" isn't always simple unpaid arrears — can be arrears mixed with a one-time fee (e.g. Solar Rooftop Registration+GST). Copy says "other charges on your account," not "unpaid balance," since composition can't always be proven from the bill text.
10. **Headline priority is not the same as correctness.** A diagnosis rule can be factually true (e.g. "you had a ₹8 credit") and still be the *wrong thing to lead with* if it's immaterial relative to the bill. Gate whether a rule is allowed to headline on materiality (e.g. arrears/credit needs `abs(amount) >= max(₹50, total*8%)` to lead; otherwise it still shows, just not first). Always re-check diagnosis *ordering* against the full fixture set after touching rule priority, not just whether each rule still fires correctly in isolation.
11. **Positional column-bleed: an x-tolerance window wider than half the real column spacing lets a neighbouring column win.** The 12-month history grid used "first item within 32px of a header" per column, but the columns sit only ~37-40px apart, so a number could fall inside *two* headers' windows at once — and `Array.find` (first match, not closest) sometimes grabbed the wrong one, plus let unrelated numbers elsewhere on the page (e.g. the barcode block) get mistaken for extra table rows. Fixed with nearest-match within a tight radius (well under half the column spacing) and by stopping the row scan the moment a row can't supply every column — a real table is contiguous, so a short row means the table ended. Apply this same check (tolerance < half the real spacing, nearest not first) to any positional extraction added later.

12. **Meter-row bleed: an unbounded "search to the right of the label" fabricated a generation figure from an unrelated table.** A real bill's Generation row had no current/previous reading at all — only the lone "0" the bill genuinely prints in the Consumption column. `rowRight()`/`meterRow()` searched "everything to the right of the label, same y ±5px" with no upper x bound, so on that near-empty row it wandered across the page and grabbed two unrelated numbers from the 12-month history grid at a coincidentally nearby y, fabricating a generation figure instead of reporting "not available". Fixed with two independent checks: bound the search to the meter table's own width using the bill's own printed "Consumption" header as the anchor, and require the row to reconcile (`consumption == (current-previous) × meter factor`) before accepting it — except when `previous===0`, which legitimately means a meter change (see `Maharashtra E Bill.pdf`) and must stay accepted. Same lesson as item 11: bound any "search in a direction" using a real printed anchor, not an unlimited radius, whenever the row being searched might be sparse.
13. **City detection needed a fallback beyond the "S/DN./" marker — a bounded external identifier beat parsing bill text.** A real Pune-circle bill has no "S/DN./" marker at all; it prints "SUB-DN./NAGAR" instead, where "NAGAR" is a sub-division locality, not the city (using it would confidently show the wrong place — Nagar/Ahmednagar is a real, different city). A naive "city word right before the address's PIN code" fallback was tested against every fixture and produced garbage on bills where the primary regex already worked. The fix: a small `PIN_PREFIX_CITY` table in `msedcl.js` mapping Maharashtra PIN-code prefixes to districts, populated *only* with prefixes independently confirmed against a real bill (440/441→Nagpur, 422→Nasik, 425→Jalgaon, 411→Pune) — an unrecognised prefix keeps the honest "Maharashtra" placeholder rather than guessing. PIN codes are a fixed, externally-assigned scheme, and the customer's own PIN is reliably the topmost Maharashtra-range 6-digit number on page 1. General lesson: when bill text formatting is inconsistent (some addresses omit the city name entirely — confirmed on the Jalgaon fixture, derivable only via its PIN), a bounded external identifier can beat parsing bill-specific text, as long as the lookup table only grows from confirmed cases.

Expect this pattern to keep recurring as the tool sees other DISCOM circles, other states, and non-residential categories.

## Where things live on the printed bill (page 2, two-column breakdown table)

Fixed charge → energy charge → wheeling charge (`@1.60 Rs/U`) → fuel adjustment (FAC) → duty (16% residential, 21% LT-II commercial) → optional Electricity Sales Tax (commercial only) → "इतर आकार" (Other Charges, where one-time fees/rounding land) → "चालु वीज देयक" (this cycle's own bill) → "पूर्णांक देयक" (final rounded payable, can differ slightly from top-of-page due-date-tiered amounts). The energy-slab and FAC rate tables are two rows of the *same* 5-column table, FAC directly below energy — read both positionally.

## Debugging workflow (what has actually worked, every time)

1. **Read the real PDF directly** (the Read tool handles PDFs) rather than reasoning only from parser diagnostic JSON. The diagnostic JSON is a good triage signal; the printed page-2 breakdown table is what actually explains a discrepancy. Translate Marathi/Devanagari by hand.
2. **Hand-verify the expected numbers before touching code** — run `telescopic()`/`reconstruct()` against the bill's real numbers in a scratch `node -e` snippet and confirm they match what's printed, before writing any fix.
3. **Generalize, never special-case.** If a hardcoded assumption breaks, the fix is to read the real value off the bill or solve it from independently-printed numbers — never add a third/fourth hardcoded constant.
4. **Thread the fix through every consumer.** The same bug shape has repeated: a value gets fixed in the parser but a downstream consumer (confidence/delta check, cost ladder, Q&A copy) still hardcodes the old default. Grep for every other usage of the constant being replaced.
5. **Always add a regression test with synthetic, PII-free data** (a hand-built bill object or items array matching the real bill's numbers) — real bill PDFs are gitignored and never become the regression guard themselves.
6. **Default to the full fix, not the minimal patch**, when scope is ambiguous (e.g., thread a new field through the ledger UI and a diagnosis rule, not just correct one number) — but still ask for genuinely large product-design calls.
7. **Verify UI changes in a real browser**, not just the Node test harness — `python serve.py` or the built `dist/index.html`, with Claude in Chrome for actually uploading a bill.
8. **After any rule-engine change (new rule, reordering, threshold), re-run diagnosis against every fixture** and eyeball that `dx[0]` (the headline) is still sensible for each — not just that tests pass, since ordering bugs don't always show up as a failing assertion until you write one.

## Product/scope decisions already made (don't re-litigate without a new ask)

- JPG/photo uploads are intentionally routed to a human reviewer — no OCR engineering. This was an explicit choice, not a gap.
- LLMs are never used for arithmetic or diagnosis — everything is deterministic and traceable to a printed number on the bill.
- `dist/index.html` must remain a single self-contained file (no external script/asset references).
