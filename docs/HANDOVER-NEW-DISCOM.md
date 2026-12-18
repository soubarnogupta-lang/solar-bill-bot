# Handover: adding the next DISCOM to Solar Bill Bot

Updated 18 December 2026, after Kanpur and Lucknow went live. It is for a teammate, or a new Claude Code chat, with no memory of the earlier work.

## Set up on a new computer

You need access to the GitHub repository, plus Node.js (tested on version 24), Git and Claude Code. Python is only needed for the local preview.

```
git clone https://github.com/soubarnogupta-lang/solar-bill-bot
cd solar-bill-bot
npm ci
npm test
node build.js
```

- **Open `dist/index.html`** in a browser to try the app, or run `python serve.py`. `.claude/launch.json` holds a Python path from the original computer; change it if you use Claude's preview.
- **Skills load by themselves.** They are in `.claude/skills/`. Open the project folder in Claude Code and they are available.
- **Get the real bills separately.** They hold customer details, so they are not on GitHub. Copy them into `fixtures/`, keeping the subfolders and file names. Without them `npm test` still passes, but it skips every real bill, so it proves much less.
- **Never commit a bill.** `.gitignore` covers PDFs and images in `fixtures/`, and everything in `E-Bills/`.

## Start the new chat with this

Open Claude Code in the project folder, fill in the brackets, and paste:

> Read `docs/HANDOVER-NEW-DISCOM.md` and use the `discom-bill-expert` skill. Add support for **[DISCOM name, state]** to Solar Bill Bot, following the same process as Jaipur and Kanpur. The bills are in **[folder path or Drive link]**. Solve the tariff from the bills first and show me how many rebuild to ₹0.00. Then build it, test it against every bill, and check that the other states' output has not changed. Do not commit, push or deploy until I ask.

## Where things stand

| | |
|---|---|
| Live site | https://solarsquare-bill-bot.netlify.app, running the code in commit `e89d5b3` |
| Code | https://github.com/soubarnogupta-lang/solar-bill-bot (private). Default branch: `rajasthan-jvvnl-support`, which covers every state despite its name. |
| Before you start | Branch from the default branch. Do not start from `master`; it is older than the live site. |
| Tests | 338 passing on 18 December 2026 |

| DISCOM | Status |
|---|---|
| MSEDCL, Maharashtra | Live |
| MPCZ, MPEZ, MPWZ, Madhya Pradesh | Live. 8 of 33 test bills rebuild with a difference above ₹0.50. |
| JVVNL, Jaipur | Live. All 21 readable bills rebuild to ₹0.00. |
| KESCO, Kanpur | Live. All 7 current-layout bills rebuild to ₹0.00. |
| MVVNL, Lucknow only | Live. All 12 supported bills rebuild to ₹0.00. |
| PVVNL (Meerut, Noida, Ghaziabad) and MVVNL outside Lucknow | Refused on purpose. 2 and 1 bills rebuild to ₹0.00 on the Kanpur engine. The decision was to wait for about 20 bills. |
| PuVVNL (Varanasi) and DVVNL (Agra) | Refused. No usable solar bill yet. |
| AVVNL Ajmer, JdVVNL Jodhpur | Recognised and refused with a clear message. No bill seen yet. |
| BSES, Delhi | Not started. 4 bills are in `E-Bills/Delhi/` on the original computer. |

## Bills to collect first

Aim for 20 or more PDFs downloaded from the DISCOM, not photos:

- 3 or more charged bills in the lowest slab, and 3 or more in the second
- 4 or more different months, on both sides of 1 April
- one customer for 3 months in a row
- customers who exported more than they took, and any carrying units forward
- bills covering an unusual number of days, or with a missed reading
- arrears, credit and subsidy
- one commercial, one non-solar and one old-layout bill, to check they are refused
- 1 or 2 from each sister DISCOM in the state

Restrict the Drive folder before sharing it. The Jaipur folder opened without a sign-in, which exposed customer names, addresses and phone numbers.

## The process that worked

1. **Start from the latest code.** Create a branch from the default branch (see "Before you start" above). Run `npm test`, and take the "before" snapshot (below).
2. **Sort the bills.** Put them in `E-Bills/<State>/<DISCOM>/`, then run `tools/rows.js` on the folder to find duplicates and image-only PDFs. Jaipur's 27 files were 22 different bills.
3. **Read several bills by hand.** Write down every charge line and how the lines add up.
4. **Solve the tariff in a throwaway script, before touching the app.** Reproduce each charge to the paisa. A small leftover that repeats means a wrong formula.
5. **Build it.** The files are listed below.
6. **Test on every bill,** then read the output in English, Hindi and Marathi. Reading caught what the tests did not.
7. **Add tests and fixtures.** Break each rule on purpose to confirm that a test fails.
8. **Compare snapshots.** The other states must be unchanged.
9. **Check in a browser, then report.** Commit, push and deploy only when asked.

## Files a new DISCOM touches

Jaipur is the cleanest example to copy when generation is printed: `git show c87f5fa`. Kanpur and Lucknow are the example when it is not, and the customer must be asked: `git show c75b1a1`.

| File | What to add |
|---|---|
| `src/parsers/<x>.js` | Reads the PDF. Model: `jvvnl.js` |
| `src/parsers/index.js` | One `PARSERS` entry, plus its "not mine" code in `GENERIC` |
| `src/engine/tariff-<x>.js` | Rates, rebuild, and checks against the bill. Model: `tariff-rj.js` |
| `src/engine/engines.js` | One `ENGINES` entry. An unknown engine throws. |
| `src/copy/<x>.js` | Explanations, Q&A and glossary in three languages. Model: `rj.js` |
| `src/copy/fail.js` | A message for every refusal code, and the supported-states text |
| `src/engine/diagnose.js`, `provenance.js`, `writeup.js`, `src/ui/render.js` | Any branch on `isMP`, `isRJ` or `b.engine`. These are not covered by `ENGINES`; without a branch the wording falls back to Maharashtra's. |
| `src/ui/app.js` | Only if generation is not printed and the customer must be asked |
| `build.js` | New files in `MANIFEST`, in dependency order |
| `test/<x>.test.js`, `test/failcopy.test.js`, `test/fixtures.test.js` | Tests on invented bills, the new parser in `SRC`, and a branch for the new engine |
| `fixtures/<state>/`, `fixtures/expected.json` | Real bills (ignored by git) and their expected figures |

If the next one is another Uttar Pradesh DISCOM, the template and rates are probably already right. Detection is `detectUP` and `UP_CITY` in `src/parsers/uppcl.js`; test its bills there before writing anything new. The wording already takes the company name from the bill.

If the next one is Ajmer or Jodhpur, test their bills against the Jaipur parser and rates first. `jvvnl.js` currently refuses them on purpose with `RJ_SISTER_DISCOM`.

## Scripts

Run these from the project folder. Snapshots contain customer details, so keep them in `E-Bills/_work/`, which git ignores.

| Command | Use |
|---|---|
| `node tools/rows.js <folder>` | List bills, duplicates and image-only PDFs |
| `node tools/rows.js <folder> <part of name>` | Show one bill as the parser sees it, with positions |
| `node build.js` | Rebuild the app. Needed before every snapshot. |
| `node tools/snapshot.js E-Bills/_work/before.json fixtures fixtures/mp fixtures/rj fixtures/up` | Save every bill's output in three languages |
| `node tools/compare.js <before> <after>` | Show what changed, by field. No lines means no change. |
| `node tools/read.js <snapshot> <part of name> hi` | Read one bill's output as plain text |
| `node tools/pii-check.js fixtures fixtures/mp fixtures/rj fixtures/up` | Look for customer names and numbers in git. Add the new bill folder. |

`pii-check` already reports one known match, a Madhya Pradesh bill number in older git history. It shows twice, once for each copy of that bill. It cannot check bills the app cannot read.

## Lessons from Jaipur

- **Some wording assumes things.** The email text said export is never paid for, on bills where it was. "In line with your recent months" was said when generation was well below normal. Check each shared sentence against the new bills.
- **Blank is not zero.** Anything the bill does not print is `null`.
- **Pick the rate table by which one reproduces the bill,** not by date, when the date of a rate change is unknown.
- **A label can mislead.** JVVNL's bill month `202606` is May's electricity.
- **Keep the order and position of a real page** in made-up test bills. The first version put the due date in the wrong place and eight tests failed for that reason alone.

## Lessons from Kanpur and Lucknow

- **Check the company on the bill, not the folder name.** A Drive folder called "PVVNL" held a Purvanchal bill.
- **Long bills need their own checks.** A 202-day bill was named after one arbitrary month and compared with a single month (+957%).
- **An unmoved export reading is not zero export.** The customer is told to get the meter read, not that all the solar was used at home.
- **Arrears are not always unpaid bills.** An on-time rebate can come back as arrears and be cancelled on the same bill.

## Deploying, when asked

You need to be a member of the Netlify team that owns the project `solarsquare-bill-bot`. On a new computer, run `npx --yes netlify-cli login`, then `npx --yes netlify-cli link --id 98bd17b8-8cd2-4290-8856-8a025e1047a5`.

There is no automatic deploy. Pushing to GitHub does not update the site.

1. `node build.js`, then `npm test`
2. `npx --yes netlify-cli deploy --dir=dist --no-build` gives a draft link. Upload a real bill there.
3. `npx --yes netlify-cli deploy --prod --dir=dist --no-build` makes it live.
4. Check one bill from each state on the live site. To undo, republish the previous version under Deploys in Netlify.

## Still open

- **Madhya Pradesh slab rounding.** Four bills that should match do not, and those customers are told to query their DISCOM. The user chose "Not now" on 17 December 2026. Details are in the skill, under Known defects.
- **Jaipur evidence gaps.** The new rates rest on two bills and the 100 to 200 unit scheme tier on one. The revised ₹3.26 export rate has not been seen on a bill.
- **"In line with your recent months"** is still said without checking on Maharashtra and Madhya Pradesh bills.
- **Uttar Pradesh evidence gaps.** No charged bill under 131 units, and one net exporter.
- **Bills over 45 days in Uttar Pradesh.** The demand charge and fuel adjustment are taken as printed, not recalculated. Hiding the percentage on these bills has no automated test.
- **Marathi email wording.** The line for extra charges on the account says "less" (वजा) where it should say "add".
- **Agents' remarks** go to a Google Sheet through the address in `REMARKS_ENDPOINT`. Ask its owner for access. `remarks-sheet.gs` is the script behind it.
