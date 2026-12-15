# MSEDCL Solar Bill — Capture & Analyser Spec

Handover notes for building a production MSEDCL solar-bill reader: what to capture off
the bill, how to know you captured it right, and the failure modes already paid for.

Reference implementation: this repo. 28 hand-verified real bills in `fixtures/`
(gitignored — real customer PII). Every number below was confirmed against a printed bill,
not inferred from a tariff order.

---

## 0. The one architectural decision everything else hangs off

**Rebuild the bill's printed total from first principles and require it to match to ₹0.00.**

```
energy     = telescopic(units, slabTable, billPeriod)
wheeling   = units × 1.60
fac        = telescopic(units, facTable, billPeriod)
duty       = (fixed + energy + wheeling + fac) × 0.16      # 0.21 for LT-II commercial
current    = fixed + energy + wheeling + fac + duty
```

If `current` does not equal the bill's own printed current-cycle charge (चालू वीज देयक),
**you have misread something — refuse the bill and route it to a human.** Do not show the
customer a number.

**Match against the printed breakdown column, not against "is our number anywhere on
the page".** The weak form of this check — searching every printed number for our total —
closes on coincidences. A net-exporter bill whose whole energy block is zero rebuilt to
exactly ₹140.00 and "closed" because the *fixed-charge row* happens to print that figure;
the ₹1,930 other-charges line was never read, and a ₹2,500 bill was reported as ₹140.
Read the column (§1.6) and match five computed charges against five printed rows **in the
printed order**, on a column that sums to its own stated total.

This single check is doing four jobs at once, and it is why the rest of the design is
allowed to be aggressive:

| It gives you | How |
|---|---|
| A checksum over OCR | A misread digit fails to close. OCR becomes safe *because of this check*, not because the OCR is good. |
| A solver for unknowns | Any one unknown (fixed charge, unit count) can be solved by searching for the value that closes. |
| An honest confidence score | `HIGH` = closed exactly, `MEDIUM` = closed with a read gap, `LOW` = delta > ₹20 or identity unverified. |
| Protection from the real failure mode | The danger is never a crash. It is a confident wrong answer to a customer. |

Build this first. Everything else is negotiable; this is not.

---

## 1. Field inventory — what to capture

Grouped by where it lives on the bill. "Verify by" is the independent printed figure that
proves the read — capture nothing you cannot cross-check.

### 1.1 Identity & premises (page 1, top block)

| Field | Source | Verify by |
|---|---|---|
| Consumer number | most-repeated 12-digit number on the page | appears 2–3× on a real bill |
| Consumer name | first ALL-CAPS run of 8–42 chars, with a keyword blocklist | — |
| Sanctioned load (kW) | load block | — |
| City / circle | `S/DN./<name>` marker | PIN-code prefix table (see §3.4) |
| Solar agreement date | `SOLAR AGREEMENT DATE: dd-mm-yyyy` | — |
| Tariff category | `LT-<I/II/III/IV> <Res/Comm/Ind>` | **gate on this** — reject non-residential up front unless modelled |

> Carry **none** of this into logs, telemetry or any outbound payload. Diagnostics in this
> repo deliberately contain figures only, never name/consumer number/agreement number.

### 1.2 Billing period

| Field | Source | Notes |
|---|---|---|
| Bill period factor (`bp`) | `Bill Period : <n.nn>` | **Scales every slab width** — a 0.87 bp bill has a 87-unit first slab, not 100. Getting this wrong breaks closure on every long/short cycle. |
| Days in cycle | reading-date pair ~30×bp days apart | |
| Bill date / due date | payment box, top-right page 1 | anchor on the box's own two printed labels, not absolute coords |

### 1.3 Meter table (the hardest read)

Three rows — **Import**, **Export**, **Generation** — each with `current`, `previous`,
`meter factor`, `consumption`.

Rules that took real bills to learn:

- **Bound the search horizontally** using the bill's own printed `Consumption` column
  header (`maxX = consHdr.x + 60`). An unbounded "search right of the label" wandered
  across the page on a sparse row and fabricated a generation figure out of the 12-month
  history grid sitting at a coincidentally similar y.
- **Require the row to reconcile**: `(current − previous) × meterFactor == consumption`.
  A row that doesn't reconcile isn't three columns of the same reading, wherever the
  numbers came from.
- **Except when `previous == 0`** — that is a legitimate mid-cycle meter change, where
  MSEDCL's printed consumption includes units carried over from the replaced meter.
  Accept it and flag `continuity: false`.
- Generation may be genuinely absent (no reading at all, just a printed `0`). Report
  "not available", never derive it.
- `Export` appears **twice** on the page — the meter row and the "Export offset" label
  below it. The meter row is the one sitting between Import and Generation.

### 1.4 Solar / banking block

| Field | Meaning |
|---|---|
| `exportOffset` | units of export actually set against this cycle's import |
| `bankOpening` | banked units carried in |
| `adjusted` | retrospective adjustment units |
| `billedUnits` / `totalUnits` | net chargeable units — **this is what the tariff runs on** |

Primary source is the machine-readable footer
`Export: n Import: n Adjusted: n Bank: n`. **Not every bill has it** — fall back to
reading the two-line `Export offset` cell positionally (header on one line, value printed
below it).

### 1.5 Rate tables — read them off the bill, do not hardcode

Energy slabs and FAC are **two rows of the same 5-column table**, FAC directly below energy.

- Anchor the energy row on the printed literal `3.96` (slab-1 rate), read 5 numbers in
  range 1–40.
- FAC row: same columns, `y` between `+6` and `+30` of the energy anchor, 5 numbers in
  range 0–3.
- Keep "read off this bill" distinct from "fell back to our reference table" in your data
  model. Downstream consumers need to know which they got.

Reference tables (fallback only — MSEDCL revises these at every tariff order):

```
slabs  (₹/unit)  0-100: 3.96   101-300: 10.80  301-500: 15.03  501-1000: 17.53  1000+: 17.53
FAC vintage A    0.200  0.400  0.550  0.600  0.600
FAC vintage B    0.150  0.250  0.350  0.400  0.400
wheeling         ₹1.60 / unit, flat
duty             16% residential, 21% LT-II commercial
fixed charge     ₹140 typical — ₹130 and ₹435 (8 kW) both seen on real bills
```

**Do not hardcode the fixed charge.** Solve it, and accept the solution only when two
unrelated printed figures (duty *and* total) both agree with it.

**Do not keep a list of "known" FAC vintages either.** Four real bills carried three
different FAC tables — `0.250/0.450/0.650/0.700/0.700` and `0.250/0.500/0.650/0.700/0.700`
were issued weeks apart, and neither matches the two vintages the original sample produced.
An enumeration is always behind MSEDCL's revisions, and falling back to one converts an
honest "couldn't read the FAC row" into a closure that misses by a rupee or two and reads
like an arithmetic bug. Read the row, or refuse with a code that names it.

### 1.6 Charge breakdown (page 2, right column ~x 514–531) — read this as a column

The amounts sit in one right-hand column in a fixed order that held on every real bill
checked. **Read all eight and reconcile them**, rather than hunting individual figures:

```
0 fixed charge      1 energy       2 wheeling       3 fuel adjustment
4 electricity duty  5 sales tax    6 other charges  7 THIS CYCLE'S OWN CHARGE
```

Two independent checks make this trustworthy:

1. **The column must reconcile with itself** — row 7 is the sum of rows 0-6. If it is not,
   this is not the breakdown column and nothing read from it can be believed.
2. **Then it must reconcile with you** — your computed energy, wheeling, FAC and duty must
   land on rows 1-4, in order.

Pass both and the only thing left unexplained is row 6, the other-charges line — which is
exactly the figure you cannot otherwise derive, because **MSEDCL never prints the subtotal
that comes before it.** Two real bills (₹2,060 and ₹62.62) were refused for a fee printed
plainly on the page while every component we computed matched it exactly.


Printed order, top to bottom:

```
स्थिर आकार            fixed charge
वीज आकार              energy charge
वहन आकार              wheeling (@1.60 Rs/U)
इंधन समायोजन आकार      fuel adjustment (FAC)
वीज शुल्क              electricity duty (16%)
वीज विक्री कर          electricity sales tax   (commercial only)
इतर आकार              other charges  ← one-time fees & rounding land here
चालू वीज देयक          THIS CYCLE'S OWN CHARGE  ← the closure target
थकबाकी / व्याज         arrears / interest on arrears
पूर्णांक देयक           final rounded payable
```

### 1.7 Payable & terms — capture only what is printed

`payable`, `afterDue`, `lateFee` (= afterDue − payable), `promptDate`, `promptAmount`,
`rebate`. Each stays `null` when absent. Several real bills carry no rebate line at all —
do not infer one.

**Arrears is derived, not parsed**: `arrears = payable − current`. There is no reliable
English-language anchor for an arrears line on these bills. This is exact *provided*
`current` already closed. If you fell back to your own rebuild for `payable`, arrears must
be forced to `0` — otherwise you report an artefact of your own construction as the
customer's debt.

### 1.8 Twelve-month history grid

Columns `IMP` / `EXP` / `GEN`. This grid produced a whole bug class:

- Columns sit only **~37–40 px apart**, and the header→value offset varies by template
  (+4 px on some, +16 px on others). No fixed radius works: tight enough to stop bleed on
  one layout silently drops a real column on another.
- Use **nearest-header-wins** (a number belongs to a column only when that column's header
  is the closest of the three), with a loose outer bound only to reject far-away page noise.
- **Stop the row scan the instant a row can't supply import and export.** A real table is
  contiguous; a short row means the table ended, and anything matching further down is
  unrelated page content (typically the payment barcode block).

### 1.9 Payment history

Read the receipt box by anchoring on its own printed `PAID` / `RECEIPT` labels. Pair dates
and amounts positionally — absolute coordinates drift several px between templates.

---

## 2. OCR spec

### 2.1 The contract is the coordinate space — nothing else

A positional parser is full of absolute windows (`i.x > 480`, `i.y > 138 && i.y < 246`,
`abs(i.x − h.x) < 40`). In this repo that is ~40 of them, **all in PDF points at scale 1**.
OCR reports pixels of whatever bitmap it was handed.

Hand those through unconverted and **nothing throws**. Every window simply misses, rows come
back empty, and the bill is rejected as an unfamiliar template. The bug reads as "OCR
doesn't work" when the actual defect is "nobody divided by the render scale." Pin this in
tests before anything else.

```
items must arrive as: { s, x, x1, y, p, h }   // PDF points, scale 1, y flipped top-down
```

### 2.2 Two paths, very different difficulty

**Rendered PDF page → exact.** pdf.js maps points→pixels by the render scale, so dividing
by that scale recovers the original exactly. Covers image-only PDFs and scanning-app PDFs —
**which is most of what actually arrives.** Ship this half first; it is nearly free.

**Loose camera photo → needs page rectification.** Two shortcuts were measured against every
fixture and **both are wrong — do not retry either**:

1. *Map the text bounding box onto the page.* The left edge of printed text is stable
   (3.5–5.1 pt), but the right edge runs **529.9–577.0 pt**. How far right a bill reaches is
   content, not geometry. Misplaces tokens by up to 8% against ±5 pt windows.
2. *Solve scale from two printed labels.* `Import.x` holds to **0.7 pt** across every
   fixture, but `PAID.x` spreads **30.8 pt**, and `Consumption.x − Import.x` spreads
   **9.8 pt on a 163 pt baseline**. The spread grows with x — templates are drawn at
   slightly different horizontal scales, so no anchor pair fixes one.

So require a detected page rectangle (corner detection / perspective rectify) and refuse
without it. Derive page height from that rectangle — **never assume A4**: fixtures carry
**792, 822 and 841 pt** pages, and some parse gates are expressed as fractions of page
height.

### 2.3 Never repair OCR text

No digit substitution. No "0 looks like O so it's probably a zero". No spell-correcting a
label back onto an anchor.

A repaired digit is an invented reading, and it defeats the only real guard you have. The
closure check catches a misread digit; it cannot catch a misread digit you "fixed" into
something that closes. Confidence floor ~40/100 is for dropping frame edges, thumbs and
table rules that came back as punctuation — **not** for second-guessing a figure. An
uncertain figure should reach the parser and fail closure, which is a real check, rather
than be dropped here, which leaves a row looking *absent* instead of *wrong*.

### 2.4 Third-party scanner text is a trap

A bill photographed through Adobe Scan / CamScanner / Microsoft Lens / Genius Scan etc.
arrives as a PDF **with a text layer** — already OCR'd by that app, with real
character-level errors (`Import` → `Inport`) that break exact-label anchoring, and no way
to tell which numbers are trustworthy. Detect these by PDF `Producer`/`Creator` and either
re-OCR the rendered page yourself or refuse. Note this is a **blocklist, not a whitelist**:
a bill re-saved via browser "print to PDF" is a different producer too, but reads fine.

---

## 3. Analyser spec

### 3.1 Solve for unknowns, never add constants

When a hardcoded assumption breaks, the fix is to read the real value off the bill or solve
it from independently-printed numbers. Never add a second, third or fourth constant.

The recovery ladder, strongest evidence first:

1. **Reconcile against the printed breakdown column** (§1.6). This is the only step that is
   a real reconciliation rather than a search — do it before anything else.
2. Rebuild and ask whether the total appears among the printed currency figures. Weaker: a
   total can match a single row by coincidence.
3. Confirm the unit count independently via the wheeling charge (`units × 1.60`), an exact,
   separately-printed check.
4. If still not closed, solve for the fixed charge among printed 2-4 digit `.00` figures in
   range 50-2000, accepting only when **duty and total both** agree.
5. Only if units were *not* independently confirmed, brute-force the unit count — gated on
   step 3, because an ungated brute force can false-positive-close a bill with an
   unmodelled charge on it.
6. Refuse.

> **Zero billed units is a real, normal state** — a net exporter whose export offset
> cancelled their entire import. Two real bills hit it. **Admit `0` as a valid unit count
> at every step** (the original code gated all four paths on `totalUnits > 0` and looped the
> brute force from 1, so such a bill could never close), and **levy no duty when no units
> are billed** — duty is charged on units supplied, and MSEDCL prints the line as ₹0.00.
> Charging 16% of the fixed charge instead puts the rebuild ₹22.40 over.

### 3.2 Diagnosis as an ordered rule engine

First rule that fires becomes the headline. Order and materiality gating matter as much as
correctness. Rules in this implementation, in priority order:

```
RECON_FAIL          reconstruction failed → bill expert, no customer-facing number
RETRO_ADJUSTMENT    retrospective adjustment units present
GEN_NOT_RECORDED    generation reading absent
ZERO_PAYABLE        nothing to pay
PAYMENTS_LAPSED  /  arrears, by cause
ARREARS_DUE      /
ARREARS_CREDIT
LONG_PERIOD         bp > 1.15
MISSING_READ        a zero-read month folded into this cycle
METER_CHANGE        continuity broken
GEN_DRIVES_IMPORT   low generation *caused* the higher import  (causal — before the generic rule)
CONSUMPTION_GROWTH  genuine consumption growth ≥ 15%
GEN_BELOW_BASELINE  yield < 0.7 × median
LOW_SELF_CONSUMPTION
IMPORT_GROWTH
BANK_EXHAUSTED
SLAB_ESCALATION
CHARGE_FLOOR        always shown: the irreducible fixed + duty + wheeling floor
```

Three things to copy:

- **Causal before generic.** Low generation is often the *cause* of higher import, not an
  independent fact. Check the causal rule first — but only fire it when consumption itself
  didn't also genuinely grow.
- **Materiality gates the headline, not the rule.** A diagnosis can be factually true
  ("you had a ₹8 credit") and still be the wrong thing to lead with. Gate *leading* on
  materiality (arrears/credit needs `abs(amount) ≥ max(₹50, total × 8%)`); the rule still
  shows, just not first.
- **A month with no meter reading is not a month with no usage.** MSEDCL folds it into the
  next read, inflating that bill's units. Suppress all growth-comparison rules on such a
  bill and say "still catching up on a missed reading" instead.

### 3.3 Baseline sanity

Yield = `generation / (kW × days)`. Treat a past month as a usable comparison baseline only
when yield is between **0.5 and 6.5**. A real plant, even shaded or underperforming, clears
0.5 comfortably (typical 3–5). A month below it is a meter that wasn't read or a plant not
yet running — one real bill compared 486 units against a 15-unit "recent average" built from
a single 1-unit month and reported **+3140%**.

### 3.4 When bill text is inconsistent, a bounded external identifier beats parsing

City detection is the worked example. Most bills print `S/DN./<circle>`. Some print
`SUB-DN./<circle>` where the name is a *sub-division, not the city* — using it shows a
confidently wrong place (`NAGAR` for a Pune customer; Nagar/Ahmednagar is a real different
city). Some addresses omit the city entirely.

Solution: a PIN-prefix → district table, populated **only** with prefixes confirmed against
a real bill (440/441→Nagpur, 422→Nasik, 425→Jalgaon, 411→Pune). An unrecognised prefix keeps
an honest "Maharashtra" placeholder rather than guessing. The customer's own PIN is reliably
the topmost Maharashtra-range 6-digit number on page 1. Grow the table only from confirmed
cases.

---

## 4. Refusing well is a feature

Every refusal is a distinct, diagnosable code. A vague failure costs more than a refusal,
because it gets attributed to the wrong layer.

| Code | Meaning |
|---|---|
| `NOT_A_PDF` | input isn't a PDF |
| `NO_PDFJS` | extraction library unavailable |
| `NO_TEXT` | fewer than 40 text items — image-only, route to OCR |
| `SCANNED_PHOTO` | third-party scanning-app text layer (§2.4) |
| `NOT_MSEDCL` | no MSEDCL/Mahadiscom/Mahavitaran marker |
| `NOT_RESIDENTIAL` | category outside what's modelled |
| `NO_SOLAR_BLOCK` | no solar/banking figures — not a solar bill |
| `NO_METER_TABLE` | import/export/generation rows not found |
| `NO_FAC_TABLE` | the bill's FAC row could not be read — refuse rather than guess a vintage |
| `NO_CLOSURE` | **rebuild ≠ printed total.** The important one. |
| `OCR_NO_TEXT` | OCR returned nothing usable |
| `OCR_BAD_SCALE` | render scale missing/invalid — coordinate contract violated |
| `OCR_NEEDS_RECTIFY` | loose photo with no detected page rectangle |

Attach a diagnostics payload to each — **figures only, never identity**. A bug should be
reproducible from the diagnostics without the source PDF.

---

## 5. Validation harness

This is the part most likely to be under-budgeted, and the part that found every real bug.

1. **Per-bill hand-verified ground truth.** 28 bills here, one JSON entry each, every number
   confirmed by reading the printed page. Build this from day one; it is the asset, not the code.
2. **Real bills never become the committed regression guard** — they are customer PII.
   Regression tests use synthetic, PII-free bill objects / item arrays reproducing the real
   bill's numbers.
3. **Re-run diagnosis across every bill after any rule change** and eyeball that the
   *headline* is still sensible for each. Ordering bugs don't surface as a failing assertion
   until someone writes that assertion.
4. **Verify UI in a real browser**, not just the test harness.

### The meta-lesson

> The original sample was ~8 bills: all residential, zero arrears, one export-footer format,
> two FAC vintages, one fixed charge. **Every single bug found since has been a real bill
> violating a narrow assumption from that sample — not an arithmetic error.** The tariff math
> has reconciled to exactly ₹0.00 on every bill, every time.

When a bill produces a wrong result, the first question is *"which narrow assumption does
this violate?"*, not *"what's newly broken?"*

Budget for this to keep happening as you add circles, states and categories. It is the
normal cost of the problem, not a sign of a bad build.

---

## 6. Recurring bug shapes — the checklist

Apply to any positional extraction you add:

- [ ] **Nearest match, not first match.** A tolerance window wider than half the real column
      spacing lets a number fall inside two columns at once, and "first match" then picks the
      wrong one. Prefer owner-by-nearest-header over any tuned radius — see §1.8 for why a
      fixed radius cannot work across templates.
- [ ] **Bound every "search in a direction"** using a real printed anchor, not an unbounded
      radius — especially where the row might be sparse.
- [ ] **Cross-check against an independently printed number** before accepting a read.
- [ ] **Stop a row scan when a row can't supply every required column.** Real tables are contiguous.
- [ ] **Thread a changed value through every consumer.** The same shape has repeated: a value
      gets fixed in the parser while a downstream consumer (confidence check, cost ladder,
      copy) still hardcodes the old default. Grep for every usage of any constant you replace.
- [ ] **Qualify an anchor by the structure it introduces, not by being first.** A printed
      literal is rarely unique: one bill carried a stray `3.96` ahead of the rate row it
      anchors, and both rate tables silently fell back to defaults. Require the four rates
      that must follow it.
- [ ] **Any charge inside a total needs a row of its own in the UI**, or the displayed rows
      visibly fail to add up — which reads, to a customer, as the tool being unable to do
      arithmetic.
- [ ] **Devanagari body text extracts as mojibake.** Anchor only on ASCII/numeric literals.
      Translate Marathi labels by hand when debugging; never match on them.

---

## 7. Scope decisions worth inheriting

- **No LLM anywhere near arithmetic or diagnosis.** Every figure traces to a printed number;
  every explanation comes from a deterministic rule. This is what makes the tool trustworthy
  the way a calculator is trustworthy, and it is what lets you defend an answer to a customer.
- **Capture figures, never identity, in anything that leaves the device** — logs, telemetry,
  feedback payloads. Use an explicit allowlist, not a denylist.
- **Refuse rather than guess.** The failure mode that matters is a confident wrong answer.

## 8. Known gaps at handover

| Gap | State |
|---|---|
| LT-II commercial | Not modelled. Needs duty 21% + electricity sales tax row. |
| Madhya Pradesh (MPPKVVCL) | Not started. Needs its own tariff + anchors. |
| OCR | Adapter written and unit-tested against the coordinate contract; **not wired in.** |
| Marathi copy | Not yet reviewed by a native speaker. |
