# MyMoney

Household investment overview for two people (Christian and Janne). A PWA with no build step:
plain ES modules in `src/`, served as static files by GitHub Pages from `main`:
https://christianfrandsen8.github.io/create-a-repository-on-github-mymoney/

## Working with the owner

- Christian mostly works from an **iPhone**: give steps that work in Safari or the GitHub/Supabase
  web pages, not ones that need a desktop, a terminal or pasting long text.
- **Real data is only written after an explicit "go"**: show what will be saved first
  (rows to insert, trades to change or delete), then wait.
- Work on a branch; **merge to `main` only when asked** (PR via `gh api`, then merge).
  Only `main` is deployed, and the scheduled workflow only runs from `main`.
- Reply in the language the user writes in (Danish or English). Code, comments and docs are English.
- **No explanatory prose in cards.** Show information as tables or charts, with short labels,
  headings, legends and markers (✓, ≈). The logic (how a figure is worked out, why a difference is
  expected) goes in code comments, these docs or the chat reply, not on the card.

## Layout

| Path | What |
|---|---|
| `index.html`, `styles.css`, `sw.js`, `manifest.webmanifest` | The PWA shell. **Bump `CACHE_NAME` in `sw.js` on every change to app files**, or phones keep the old version. |
| `src/main.js` | Wiring: tabs, forms, click handlers, sync, Employee Shares refresh |
| `src/store.js` | `PortfolioStore`: app state (JSON, localStorage) |
| `src/cloud.js`, `src/auth.js`, `src/config.js` | Supabase sync of the state, login, project URL and publishable key |
| `src/household.js`, `src/householdViews.js` | Tabs Overview (net worth), Household spending, Investments (EquatePlus / Saxo Bank / Nordnet picker), Properties (Home / Rental Sydhavnen / Rental Østerbro; Home has a Friværdi card: the sell price (`property.value`), typed in; kr/m² shown as sell price ÷ the fixed size (`areaM2`, `pricePerM2`), not typed or stored; purchase and sell price typed with English thousands separators (`data-thousands` inputs, formatted while typing in main.js, `thousands`); purchase price, purchase date and size are facts in the `ejendom` table (`withPropertyFacts`; the app state while it is missing) and give Udvikling siden køb (kr and %) on the top card; under it a small Lån card (restgæld per year, paid solid, plan dashed, `loanMiniCard`) that opens Household spending → Lån; no running-costs or hand-typed loans cards on Home (housing costs: Boligudgifter; loans: the `laan` tables), the rentals keep theirs − the realkreditlån's restgæld after the last ended term of the Lån page's plan (`mortgageDebt`, ≈ when not yet paid); the loan counts in net worth only once a price is typed), Pension, Airbnb. Data in `state.household` |
| `src/mortgage.js`, `src/mortgageView.js`, `src/loanBook.js` | Loans (realkreditlån), part of Household spending and not of Properties: data in the tables `laan`, `laan_satser`, `laan_betalinger`. Paid terms as the bank charged them, then the plan from the last restgæld, 1:1 with the bank: every term in øre (rente and bidrag each rounded, afdrag = fixed payment − rente), the fixed payment before bidrag carried on from the last paid term until the next rate; every new rate in `laan_satser` gives a new payment over the terms left (first payment rounded to whole kroner, as Jyske does). Bank payments (`bank_kategori` on `bank_konto`) are matched to the next term and split rente/bidrag/afdrag the bank's way, shown in the upload preview. Shown in Danish on its own page, Household spending → Lån (`state.spendingView`, id `mortgage`; an entry in the page dropdown at the top of the tab (`pagePick` in `src/viewPick.js`; the loan's comparison view is its own entry, "Lån: sammenlign med nyt lån") and a row under Household spending in the menu; the Ydelse før skat row in Fælles udgifter links there), as a status card: the loan's status (ring of the next term per month as in the bank's app, how much is paid off) two charts (Ydelse pr. år stacked afdrag/bidrag/rente, and the restgæld term by term, paid solid and plan dashed; tap a year to read it, `mortgageChartsBlock`) and its betalingsplan (paid terms shown with the bank's payment beside each, coming terms folded); then Faktiske posteringer (first "Ydelse: plan mod banken", `paymentCheckBlock`: each paid term's bank payment against the plan as it stood before that term, chart and table, ✓ within 1 kr, the short first term a known difference shown grey ≈; then every bank posting in the loan's category with the term it paid, each paid term folded under "Ret en betalt termin", tapped open to correct or delete, unregistered ones with Registrér, a form to add a term by hand), Skat: rente og bidrag mod årsopgørelsen (`taxCheckCard`: per year and person the app's rente + bidrag, split equally, against rubrik 41 renteudgifter typed in from the årsopgørelse, rubrik 41 in `skatteopgoerelse`; all loans together, one card, right after the loans' postings; rubrik 41 above the app = other loans, shown grey ≈, below = red), Satser (correct, delete or add a rate) and Lånets oplysninger (the `laan` row). The tax deduction is in the Tax tab |
| `src/loanCompare.js`, `src/loanCompareView.js` | Lån → "Sammenlign med nyt lån" (pills Lånet / Sammenlign at the top of the Lån page, `state.loanView`): the current loan against a new loan offer, year by year. The offer (`DEFAULT_OFFER`) is the bank's finansieringsforslag typed in as facts: the new loan's ydelsesforløb, the switching costs (added to its hovedstol), the payoff (restgæld, delydelse = interest to the payoff date, paid in cash) and the bank's own forecast for the current loan. The current loan is the app's plan with the known rates (`compareLoans` can also take the bank's forecast, basis `bank`, not shown). Both taxed with the app's rentefradrag (`deductionFor`: tax_rates + 8 % on the first 50,000 kr each). At the top: oprettelse costs, besparelse pr. måned efter skat in the first whole year, months to break-even. Charts: ydelse efter skat pr. måned (whole years) and Nyt lån mod nuværende: the gain so far = saved ydelse after tax + (current restgæld − new restgæld) + provenu, starting at minus the oprettelse costs; break-even year. A new offer = a new constant until offers get a table |
| `src/housing.js`, `src/housingView.js` | Household spending → Boligudgifter (`state.spendingView` `housing`; page dropdown entry, a row under Household spending in the menu, and "Se ›" on the Boligudgifter row of Fælles udgifter), in Danish: the post Boligudgifter of the Budgetkonto in depth. Status card (Faktisk/Budget/Forskel, per line, its own period dropdown `state.housingPeriod`; table or chart by the card's view picker `state.housingView`: a chart per month stacked by line with the budget dashed, tap a month to read it), Husleje first on the page (`husleje` in mortgageView.js, a small icon dropdown at the right of the title: Tabel or Graf (bars, default), `state.huslejeView`: average monthly husleje over the whole loan, payout to last term: the loan with rente and bidrag after rentefradrag only, no afdrag; the rest by `HOUSING_BUCKETS` (bank categories, the one-off ejerskiftegebyr netted off, the indboforsikring added) at its average so far), Betaling til ejerforeningen (each payment with its change from the month before; the split typed in, `household.housingSplits` = [{ from: 'YYYY-MM', parts: { line: kr } }], cuts every E/F payment from that month into its lines, Ejerforeningsbidrag the rest, `placeShared`) and Posteringer (each posting with "Flyt til" any post/line of 1A, `household.postMoves` = { 'konto|noegle': 'post|line' }; other Bolig postings of the budget account folded below; "Del op" sends parts of one posting elsewhere, `household.postCuts` = { key: [{ to: 'post|line', kr }] }, the rest stays; an ejerskifte payment is cut by the app itself: the same-day ejerskiftegebyr deposits as a one-off, the rest on Ejerforeningsbidrag, unless a cut of [] is saved), then Engangsudgifter: postings or parts moved to `Engangsudgift` (`ONE_OFF`), left out of Fælles udgifter and the monthly figures. Moves, cuts and splits apply to the whole Fælles udgifter table |
| `tasksCard`, `overviewTasks` in `src/sharedCostsView.js` | **Opgaver** on the Overview tab, after Overblik, hidden when empty: what needs action now, in four groups (`TASK_GROUPS`, a group shown only when it has tasks), each a row: what to do (bold) and where (small), tapping opens the page and jumps to, opens and highlights the spot (`data-goto`, `gotoElement` in main.js; ids `espPending`, `planMonth`, `bankUpload`, `loanUnregistered`, `sharedBudgetEdit`, `privateBudgetEdit`, `housingSplit` (Boligudgifter: the ejerforening split form), `bankAccounts`, and one per Ret budget line, `budgetRowId(which, post, line)`, e.g. `budget-private-transport-diesel`, `budget-shared-bil-forsikring`; a line id the form lacks falls back to its form). **Investeringer**: Demant purchases to approve (`employeePlan.pending`), this month's Plan trades not ticked off (`planForMonth`). **Uploads**: the monthly bank upload (`uploadDue`), loan payments not registered (`loanBook.unmatched`). **Budgetkorrektioner**: 1A/1B lines with spending but no budget, a person without a salary account. **Forslag**: the weekly review's open suggestions (`src/suggestions.js`, table `forslag`), each with ✓ (udført) and × (afvis; the review won't suggest it again) |
| `operationsCard`, `operationsRows` in `src/sharedCostsView.js` | **Weekly and monthly operations**, the Overview tab's last card (Christian, 2026-12-11): the recurring jobs grouped Ugentligt / Månedligt / Kvartalsvis, each with when it runs (small, under the name), the next date (d.m) and its status: the weekly review (Sunday; open forslag), the Jyske export (1st; covered to), the Demant purchase (8th or next weekday; pending to approve), the month's Plan trades (done/total), the loan's next term (kr). A status needing action is red; tapping a row opens its page |
| `src/suggestions.js`, `scripts/weekly_review.mjs`, `scripts/sqlClient.mjs` | Forslag: the weekly review (see "Weekly review" below). `suggestionBook` (open rows), `loadSuggestions`, `setSuggestionStatus`; `suggestionsSql` for the script. `sqlClient.mjs` is a read-only supabase-js stand-in over the Management API, so scripts reuse the app's loaders and views |
| `formueCard`, `formueRows` in `src/householdViews.js` | **Formue**, the Overview tab's first card (Janne, 2026-12-10; the tab is Formue, Overblik, Opgaver and Weekly and monthly operations; the old net worth, What it's made of and Every month cards are gone): kr, Total/Janne/Christian, Fælles split 50/50: Investeringer, Friværdi (boligværdi − the loan's restgæld, once a sell price is typed), Pension, Formue; table or Graf (one stacked bar per column) via `cardHead`, `state.formueView` |
| `overviewCard` in `src/sharedCostsView.js`, `overviewRows` in `src/sharedCosts.js` | **Overblik**, the Overview tab's card after Formue, Total/Janne/Christian kr/md, the coming 12 months on average (no period picker): Løn efter skat (typed in on the card, `household.overviewWage`, else the last 12 whole months paid into the salary accounts; ✎ when typed), under it, signed and not counted again, what the løn already holds for the year the next 12 months mostly fall in: heraf rentefradrag (+, `mortgageDeductionYear` ÷ 12) and heraf ejendomsskat (−, grundskyld + ejendomsværdiskat via the løn, `ejendomsskatForOwner(...).wages` ÷ 12) (`inWage`), Ydelse før skat (the loan's rente + bidrag + afdrag over the next 12 months, `loanParts(…, 12)`; rentefradrag and ejendomsskat go through the wages), Fælles udgifter ekskl. ydelse (the 1A budget without the loan; card 1 has the same subtotal row under 1A, `exLoanRow`), Mad (1B), Private budgetterede udgifter (2A), Janne's Demant purchase (salary × contribution % from the employee plan settings, net of salary tax): already out of her løn as paid, so it is neither added nor deducted: "Aktier Demant (trukket i løn)" is an info row, and the udligning evens her lower løn out (Christian pays half in effect), then Andre månedlige investeringer (the monthly buys from Investments → Plan, `investPlan.people[p].monthly`, averaged over the next 12 months from each person's startMonth, `planInvest`; › opens the Plan; only the løn is typed on the card), Til rådighed, Udligning (the one with more pays half the difference), Overførsler (the two together) with Budgetkonto (1A budget with the 12-month loan average) and Madkonto (1B budget) under it. `›` on a row opens its Household spending page |
| `src/spendSummary.js`, `src/spendSummaryView.js` | **Forbrug**, the first card on Household spending → Overview (above 1 Fælles udgifter; Christian wants it there, not as its own page): the high-level spending card, kr/md., Janne/Christian/Total faktisk and Budget total, own period (`state.spendPeriod`). Groups from `sharedCostsModel`, so they match cards 1 and 2: Ydelse (1A loan post), Bolig (Boligudgifter), Faste udgifter (rest of 1A), Mad (1B), Privat budget (2A), Privat øvrigt (Ikke-budgetteret); joint money 50/50; I alt forbrug; Engangsudgifter (1A and private one-offs, as paid) on a grey row under it, not in the total. Each name opens its page. Folded below, closed by default (Christian's wish): Pr. måned, total per month stacked by group (postings as paid, the loan's plan spread over its terms), budget dashed Under it **Feriekasse** (`holidayFund` in spendSummary.js, `holidayFundCard`): the Demant shares are the household's holiday money (Janne and Christian agreed): their market value today before tax (EquatePlus holdings), Ferie brugt this year (every holiday posting, any account) and Tilbage, kr, Janne/Christian 50/50 and Total |
| `postingsPageHtml` in `src/sharedCostsView.js` | Household spending → Posteringer (page dropdown entry): where cards 1 and 2 get their figures, every posting per post, newest first; own period dropdown (`state.postingsPeriod`); the private postings for the person picked in the same Janne/Christian circles (`state.privatePerson`). The cards themselves carry no postings lists |
| `privatePageHtml` in `src/sharedCostsView.js` | Household spending → Privatudgifter (page dropdown entry, menu row, "Se ›" on card 2's Ikke budgetteret): card 2 itself first (`privateCard`, the same card as on the main page), then card 2's unbudgeted spending for the person picked (`state.privatePerson`, period `state.privatePeriod`), per category largest first, folded postings; each posting can move to another category (`household.bankOverrides`) or be marked Engangsudgift, both from one dropdown (`data-private-label`) (`household.privateOneOffs` = { 'konto|noegle': true }), which leaves the monthly figures of cards 2 and 3 and is listed in its own Engangsudgifter card. Ferie, Bolig, Spotify and Tryg are always joint: each such unbudgeted posting from a salary account counts half on each person, whoever paid (`shareJointCategories`, `SHARED_CATEGORIES` and `SHARED_TEXT` in sharedCosts.js; shown "½ af … · betalt af …"). Categories Gaver and Sundhed are built in; under "Kategorier" at the bottom of the postings card every category can be renamed (✓; built-in ones in `household.categoryNames` = { id: name }), deleted (×; own ones removed, built-in ones hidden in `household.hiddenCategories`, their postings then count as Fornøjelser og andet, ↺ brings one back; `LOCKED_CATEGORIES` private, other, holiday and housing cannot be deleted; postings moved to a deleted one by hand go back to the app's guess) and added (`household.spendCategories` = [{ id: 'x-…', label }]); `categoryLabels(h)` gives the names everywhere. Card Indbetalinger (`privatePaidIn`): money in on the person's salary account counted as income, each with the same dropdown, so a refund (e.g. Demant paying back work expenses) moved to a spending category (e.g. their own Arbejde) nets that category instead of counting as income |
| `src/viewPick.js` | The one view picker for cards: `cardHead(title, key, view)` puts a small icon (bars = Graf, grid = Tabel) with ▾ at the right of the card title, a native select laid over it (`data-view-select data-view-key`); main.js has the one handler, which sets `state[key]`; `viewOf(state, key, fallback)` reads it. Used by Fælles udgifter (`sharedView`), Privatudgifter (`privateView`) and Husleje (`huslejeView`). Use it for any new table/chart switch |
| `src/investmentPlan.js`, `src/investmentPlanView.js` | Investments → Plan: 50/25/25 strategy (tech/crypto/commodities), monthly buys, sell ideas, ISM PMI business-cycle signal (tax figures come from `src/taxes.js`; no tax cards here). Settings in `state.investPlan`; update `TAX_YEARS` and `DEFAULT_PMI` when new figures come out. Loss sales (harvest, sell before 31 Dec) only once the owner's ASK is full (Janne: keep Google until the money goes to single shares in the normal account), only when the tax saved beats selling and buying back (`HARVEST_COST`: 0.6 %, at least 60 kr), and never for a holding marked Keep (`investPlan.keep`, button on the step, Undo under Settings). The month's trades (`monthTrades`, via `planForMonth` in the view) also feed the Saxo Bank / Nordnet pages (`renderTradeAccounts` in `householdViews.js`): top card KPIs Today and Year to date before tax, kr and % (`dayReturn`, `periodReturn`: simple Dietz, start value + half the money put in), then a Plan card, a plain table (Janne wants it simple): short name (`shortName`) with Buy/Sell, Total and Today gain/loss in kr and %; a buy not held yet shows only the price's % today (Yahoo search by ISIN, `refreshIdeaQuotes`, `tradeBook.ideaQuotes`), and plan holdings first in each account card with a Plan tag |
| `src/taxes.js`, `src/taxView.js` | All tax, worked out once (`taxes.js`) and shown only in the Tax tab (tax year picked at the top; tax is paid once a year, after the year ends): "Taxation of shares" first — the tab's one chart building the tax up source by source (Demant sales, normal accounts — shares when sold, ETFs on lager, dividends — and `share_income` at 27/42%, then the aktiesparekonto at 17% as its own bar), a table per person, form to add other share income — then Mortgage interest (rentefradrag on the household's realkreditlån, `mortgageDeductionYear`, rates from `tax_rates`), then Ejendomsskat (`src/ejendomsskatView.js`, the tab's year and person filter), then Tax buffer (current year). Current year marked Estimated. Keep tax out of the other tabs |
| `src/airbnb.js`, `src/airbnbView.js`, `src/airbnbDb.js` | Airbnb tab: CSV import (Airbnb's transaction export), monthly history, years/months, bookings, Østerbro reviews; rental-income tax per person in `airbnb.js`, shown in the Tax tab. Data in the `airbnb_*` tables; until they exist, in `state.household` (`airbnb`, `airbnbMonths`, `airbnbReviews`) with a card to move it over |
| `src/employeeShares.js` | Demant plan maths: purchase dates, due months, tax, summary |
| `src/employeeSharesView.js` | Employee Shares tab: approval cards, salary history, rules section at the bottom |
| `src/demantTransactions.js` | Database calls and helpers for Demant trades and salaries |
| `src/csvImport.js`, `src/importView.js` | CSV imports (Nordnet, other brokers, own format) |
| `src/spending.js`, `src/spendingView.js` | On the Household spending main page only the bank accounts card ("Our bank accounts", owner/role) is shown now; You can put aside, Every month, the month card, Left each month and Trips were taken off (2026-12-09; their functions remain). The model: from the Jyske postings (last 13 months, `bankBook.rows`), what came in, what was spent in the spreadsheet's categories (mortgage, housing costs, insurance, subscriptions, food, transport, car, sports, beauty, clothes, other private, holiday, other; invested/saved and money between our own accounts kept apart) and what is left to put aside, per month and as the average of the last 3 full months, Total / Janne / Christian with joint money split 50/50 like the old spreadsheet. Planned = income minus the budget (the `budget_linjer` lines in force today plus the loan's ydelse from its payment plan over the next 12 months; a category without lines uses the actual average). Money out and back on the same account the same day (`sameDayBack`) is neither spent nor earned. Account owner/role in `household.bankAccounts`, postings moved by hand in `household.bankOverrides`, trips in `household.trips` (food, transport, private and other spending in the period becomes Holiday). Money paid into a joint account from an account not uploaded is a transfer, not income |
| `src/ejendomsskat.js`, `src/ejendomsskatView.js` | Ejendomsskat card in the Tax tab, after Mortgage interest (every person filter), in Danish. **The database holds facts only; every estimate is calculated here.** Since 2024 grundskyld and ejendomsværdiskat are collected through each owner's forskudsopgørelse (deducted from the wages); the rest (rottebekæmpelse) through the ejendomsskattebillet, paid from the budget account (bank category Ejendomsskat, checked against the table). Per year and owner: the årsopgørelse, else the forskudsopgørelse, else calculated = grundlag × promille × days owned ÷ 360 × share (`EJENDOMSSKAT_RATES`: update the promille when new figures come out; the grundlag from the latest document, else a valuation − 20 %); billet posts carried from the latest earlier year. Shown for the Tax tab's year (the card's own year buttons, `state.propertyTaxYear`, are off there; a year outside its range shows the current year) and the person filter (Both: the household joined; Janne or Christian: their own lines and their ownership share of the joint ones, `ejendomsskatForOwner`): a chart building the tax up, one bar per post (grundskyld, ejendomsværdiskat, the billet; calculated bars light) and a short text with the logic (formula per post, ✓ when the calculation matches the document); folded below the valuations (2 values, 2 taxes), how it is calculated and the forms. The husleje counts these figures (the bank's billet postings only while the table has no billet lines) |
| `src/sharedCosts.js`, `src/sharedCostsView.js`, `src/budgetBook.js` | "1 Fælles udgifter" at the top of Household spending (the tab's main page, "Overview" first in the page dropdown), above the Spending overview (Both), in Danish, laid out as Janne drew it (`SHARED_TABLE`): 1A Budgetkonto (every post with lines folded, tap to open; Ydelse før skat: rente, bidrag, afdrag; Boligudgifter: ejerforeningsbidrag, a/c varme, fælleslån, admin gebyr, ejendomsskat (the billet, bank category Ejendomsskat: the part not collected through the løn); Forsikringer: person, indbo, rejse; El; Internet; Streaming: YouSee, Netflix, Spotify; Bil: forsikring, parkering, ejerafgift, service; Øvrige for the rest) and 1B Madkonto (Indkøb), from the postings of the accounts with role `budget` / `food` (transfers, income and paid-back left out). Columns: Budget, Faktisk, Forskel (budget − faktisk), totals only; sections by title (Budgetkonto, Madkonto), no codes or frequency tags. A period dropdown on each card, each setting only its own card (`state.sharedPeriod` for 1, `privatePeriod` for 2, `leftPeriod` for 3); card 1 has a table/chart picker, a small icon at the right of the card title over a native select, as on the Husleje card (`.view-pick`, `state.sharedView`: the graf is one bar per post, faktisk with a tick at the budget, red when over (no legend entry for it), faktisk and forskel beside it): last 12 whole months (default), the last month, the whole period; a line paid now and then (yearly, half-yearly, quarterly) is the same monthly amount in all three (the last 12 months' payments spread over their gap). Budget from `budget_linjer` (`src/budgetBook.js`, lines in force on the 1st of this month; Fælles split 50/50), typed in under each card's own "Ret budget" (card 1 the joint lines, card 2 the private ones; "Gælder fra" at the top, the save button stays in view; under each table a small "Sidst rettet" from the latest `oprettet`, which the app sets on every save) (a joint line as kr a month and Janne's % (rest Christian's), saved as a Janne and a Christian row; a private line per person; a line that had a Fælles amount gets a 0 for Fælles); a line without a budget is filled in with its actual kr a month (marked, so "Godkend og gem budget" approves it); posts and lines can be added there ("Tilføj post": where, post, optional line, kr a month, Janne's %) and those deleted again (a 0 from this month); `withCustomLines` puts them in the tables (a posting whose text names the line goes there, before the built-in rules); rows with neither budget nor spending are hidden; Ydelse før skat (budget and faktisk) from the loan's payment plan, next month whatever the period (`loanParts`: the term spread over the months it covers, as `loanBudgetByMonth`), so Overførsel til is next month's transfer, split rente/bidrag/afdrag by the plan's terms. Under it "Overførsel til" (Budgetkonto = 1A budget, Madkonto = 1B budget; Total and Hver: Janne, Christian). Then a separate card **2 Privatudgifter** (`PRIVATE_TABLE`; its own circles Janne/Christian, no Both (`state.privatePerson`, default Janne, this card only); the top person bar is hidden on this tab and the rest of the page always shows the household; Budget, Faktisk, Forskel for the person picked; the same table/chart picker, `state.privateView`): 2A Budgetterede, from Janne's and Christian's own salary accounts (role `salary`): Sport & Fitness (Fodbold, Fitness), Telefon, Danmark Forsikring, Transport (Diesel, DSB), Abonnementer (Strava, Claude, iCloud+, Podimo, Microsoft 365, Valdemarsro), Frisør; budget lines with `konto` = private. Section titles "Budgetteret forbrug" (2A) and, below it, "Ikke-budgetteret forbrug" (`unbudgetedSection`): the person's salary-account spending with no budget line (the same `rest` card 3 takes), its own table with only Faktisk (the budgeted table ends with I alt budgetteret forbrug): one row per category, I alt ikke-budgetteret forbrug, I alt budgetteret forbrug again and I alt forbrug {person} (both together); the chart the same (no budget tick or difference on those bars). Not shown on card 2 but used by card 3: the rådighedsbeløb (`disposableRows`): income after tax (what came into the salary account in the period) − Overførsel til budgetkonto and madkonto − budgeted private costs, per person. `leftToInvest` (card 3 Rådighedsbeløb: the rådighedsbeløb − unbudgeted spending − over/under budget = Tilbage til at investere) is still computed in the model but no longer shown (Christian, 2026-12-09). `src/spendingOverview.js` keeps the older budget-account helpers (no longer shown) |
| `src/bankMonth.js`, `scripts/bank_month.mjs` | The monthly bank import from a chat (see "Monthly bank import" below): the new postings of a Jyske export labelled with the app's own categories (`classify`), a preview, and the SQL that saves them; categories picked in the chat go to `household.bankOverrides` |
| `src/bankImport.js`, `src/bankBook.js`, `src/bankView.js` | Jyske Bank exports (all accounts), uploaded monthly under Household spending (Both): parse, skip duplicates, refuse files that leave days out, monthly prompt. Danish texts |
| `lib/supabase-js.mjs` | Bundled supabase-js (`scripts/bundle-supabase.sh`) |
| `supabase/*.sql` | Database scripts, safe to re-run: `schema.sql`, then `demant_transactions.sql`, then `demant_salaries.sql`; `accounts.sql`, `share_income.sql`, `airbnb.sql`, `tax_rates.sql`, `skatteopgoerelse.sql`, `bank_transaktioner.sql`, `laan.sql`, `ejendomsskat.sql`, `ejendom.sql`, `budget.sql`, `forslag.sql` after `schema.sql` |
| `scripts/demant_transactions.py` | Command line for Demant trades and salaries (standard library only) |
| `.github/workflows/demant-monthly-purchase.yml` | Monthly job that adds the purchase as pending |

## Database (Supabase project `btsvtxlwgrikkoonewcg`)

- Access: email/password login; row-level security lets only emails in `household_members` in
  (`public.is_household_member()`). The app only has the publishable key, never service_role.
- `app_state`: one JSON document with the app state, synced last-write-wins. Demant trades are
  **not** in it; they live in their own table.
- `transactions`, `csv_imports`, `csv_profiles`, storage bucket `csv-imports`: CSV imports, rows plus original files.
- `accounts` (`supabase/accounts.sql`): one row per account, owner `Christian`/`Janne`/`Joint`, type
  `ask`/`depot`/`pension`/`employee_shares`/`other`. Each `transactions` row points at one (`account_id`).
  Now: Janne – Saxo Bank – Aktiesparekonto (Saxo id 647159ASK), Hovedkonto (940306INET),
  Konto 1043401INET (old, unused: left as is); Joint – EquatePlus – Demant. Christian has no investment accounts yet.
- View `all_transactions`: `transactions` + approved Demant trades in one list. One sign rule:
  `amount` = cash in (+) / out (−) of the account in DKK, costs included (buy −, sell +, deposit +,
  withdrawal −, dividend +, interest +, fee −); `quantity` always positive; `fees` positive.
- Saxo exports: use the export **with "Konto ID"**, so each row goes to its account.
- `demant_transactions`: one row per Demant purchase or sale (date, type, shares, amount, currency,
  status `pending`/`approved`). Always add through `add_demant_transaction(...)`, the one function
  both the site and the script call; approve with `approve_demant_transaction(...)`. View
  `demant_transactions_running` has price and running totals (approved rows only).
- `share_income` (`supabase/share_income.sql`): other share income per person (Christian/Janne) and date,
  for the 27% limit. Demant sales (Janne) are added by the app itself from Employee Shares; depot
  accounts are taxed on top of what is used that year (Tax tab, "Taxation of shares").
- `airbnb_bookings`, `airbnb_months`, `airbnb_reviews` (`supabase/airbnb.sql`): one row per Airbnb reservation (key: confirmation
  `code`; guest names not stored), Airbnb's earnings report per month and listing, and the listing's rating over time.
  Listings: `norrebro` (Janne 100%, 2022–2025), `home` (Østerbro, 50/50, from 2026). The original CSV goes to the
  `csv-imports` bucket with a `csv_imports` row of kind `airbnb`.
- `bank_importer`, `bank_transaktioner` (`supabase/bank_transaktioner.sql`): Jyske Bank exports. One
  `bank_importer` row per file with its period (`fra`/`til`, from the file name) and accounts; a new
  file must start no later than the day after the last day covered for each of its accounts. Each
  posting is identified by `noegle` = date | text | amount | balance after (Saldo), unique per account,
  so overlapping exports store each posting once. Original files in the bucket under `bank/`.
- `laan`, `laan_satser`, `laan_betalinger` (`supabase/laan.sql`): loans in the bank's Danish terms. A new
  rentetilpasning = one row in `laan_satser` (gaelder_fra, rentesats, bidragssats; `skoen` for a guess).
  `laan_betalinger` rows point at their bank posting (`bank_konto` + `bank_noegle`).
- `ejendomsskat`, `ejendomsvurdering`, `ejendomsejer` (`supabase/ejendomsskat.sql`): facts only, no estimates.
  `ejendomsskat`: what a document says is owed, long format, one row per property (`ejendom`, 'Hjem'), year (`aar`),
  owner (`ejer`: Christian/Janne, or Fælles for the whole home), `post` (Grundskyld, Ejendomsværdiskat,
  Rottebekæmpelse, ...) and `kilde_type` (`årsopgørelse` final / `forskudsopgørelse` planned, both over the wages;
  `billet` the ejendomsskattebillet), with `beloeb` for the period, `start_periode`/`slut_periode` when it covers only
  part of the year (2025: from the takeover on 1.11.2025) and the document's `grundlag` (tax base).
  `ejendomsvurdering`: one row per valuation year and `status` (foreløbig/endelig) with `ejendomsvaerdi` (gives
  ejendomsværdiskat) and `grundvaerdi` (gives grundskyld), never added together; `skatteaar` it is used for.
  `ejendomsejer`: owner, `andel` (0–1), `fra`/`til`; the calculation uses it for days owned and share.
- `ejendom` (`supabase/ejendom.sql`): one row per property (`ejendom` 'Hjem'), facts only: `koebspris`, `koebsdato`,
  `areal_m2`. The estimated sell price is not stored here (app state, `household.properties`).
- `budget_linjer` (`supabase/budget.sql`): the household budget, facts only, kr a month. One row per item (`post`, as
  the Budgetkontoen card groups postings), line (`linje`), owner (`ejer`: Fælles/Christian/Janne) and `gaelder_fra`;
  a new amount = a new row with a later date (0 stops a line). `kategori` is the Spending overview's category, `konto`
  the account that pays it (`budget`/`food`/`private`), `kilde` where it comes from. The mortgage is not stored here: its
  budget is calculated from the payment plan.
- `forslag` (`supabase/forslag.sql`): the weekly review's suggestions, one row per suggestion and ISO week (`uge`),
  with `emne`, `titel`, `detalje` (one short line), `effekt_md` (kr a month), `side` ('tab' or 'tab:view', where it is
  done), `goto`, `status` (`aaben`, `udfoert`, `afvist`, `udloebet`) and `besvaret`. Not financial data: the review
  writes it without a "go".
- `tax_rates` (`supabase/tax_rates.sql`): kommuneskat and kirkeskat per person (Christian/Janne) and
  income year, from the årsopgørelse: the rates the app calculates with. The mortgage's rentefradrag uses
  them (a year without a row uses that person's latest earlier year).
- `skatteopgoerelse` (`supabase/skatteopgoerelse.sql`): the årsopgørelse's rubrikker in long format, facts
  only: one row per `person`, income year (`aar`), `rubrik` and `kilde_type` (`årsopgørelse` final /
  `forskudsopgørelse` planned), with `post`, `vaerdi` (the form's sign: a fradrag is negative), `enhed`
  (`kr`/`%`) and `kilde`. Checks use the årsopgørelse, else the forskudsopgørelse. 2025 filled in from both årsopgørelser. Kept
  apart from `tax_rates` on purpose (rates are settings, rubrikker are reported amounts). Rubrik 41
  (Renteudgifter realkredit) is checked against the app's rente + bidrag on the Lån page.
- `demant_salaries`: salary history, one row per change (`valid_from` = first of a month,
  `gross_salary`, `contribution_pct`). View `demant_salaries_monthly`; function `demant_contribution_for(date)`.

## Demant employee shares: the monthly rules

1. Purchase on the **8th**, or the **next trading day** when the exchange is closed: a weekend
   becomes the Monday; a holiday moves to the first day that has an opening price (that day is stored).
2. A month is due once its day has passed and it is after the latest purchase; a month with any
   purchase (approved or pending) is never added twice.
3. Amount = that month's salary from `demant_salaries` × contribution %, **rounded to whole kroner**
   (60,585 × 15.068% = 9,128.95 → 9,129). No salary: repeat the last approved purchase amount.
4. Estimated price = Yahoo Finance **opening price** (DEMANT.CO); shares = amount ÷ price, 5 decimals.
   EquatePlus actually buys during the day, so estimates miss by ~0.5–1%; the owner corrects shares
   from EquatePlus before approving. Kept as the opening price on purpose (simplest).
5. New purchases arrive as **pending** and don't count until approved in the app (badge on the tab,
   card with Approve/Reject). Entering the real purchase replaces the pending one.
6. Net cost = amount × (1 − 42% salary tax), calculated, not stored.
7. The GitHub job runs on the 8th–12th at 09:23 UTC (`python3 scripts/demant_transactions.py auto`,
   secrets `SUPABASE_EMAIL`/`SUPABASE_PASSWORD`); the app runs the same check when the tab opens.

The rules are also shown to the user at the bottom of the Employee Shares tab; keep the two in step.

## Monthly bank import (scheduled task)

A scheduled task wakes the project thread "Set up monthly transaction import" on the 1st of each
month and asks Christian for last month's Jyske export (all accounts, uploaded in the chat). Then:

1. `NODE_USE_ENV_PROXY=1 node scripts/bank_month.mjs <file> --name <Jyske file name with the period>`
   (uploads lose their name; take the period from the file name Christian gives, else the dates in the file).
   It refuses a file that leaves days out, skips postings already stored and prints every new posting
   with the app's category; `?` marks the app's fallbacks (Other, Other private, Income).
2. Suggest a category for the `?` rows (ids: `ALL_CATEGORIES` in spending.js plus the household's
   own), write them to a labels JSON `{ "konto|noegle": "category" }`, run again with `--labels`, and
   show Christian the table. A picked category that equals the app's guess is not stored.
3. Only on his "go": the same command with `--apply` (one statement per file, so all or nothing;
   then `household.bankOverrides` in `app_state`, `updated_at` bumped so the phones pull it).
   The original file is not put in the bucket, and loan payments are registered in the app
   (Opgaver → Registrér), as the cloud session cannot reach the project's own host.

## Weekly review (scheduled task)

A scheduled task wakes the project thread "Split opgaver and add weekly suggestions" every Sunday
(08:37, Maldives time) to review the household and fill Opgaver → Forslag:

1. `NODE_USE_ENV_PROXY=1 node scripts/weekly_review.mjs --out /tmp/review.md`: the app's own pages as
   text (Overview with Formue/Overblik/Opgaver, Household spending, Privatudgifter per person, Lån,
   Saxo/Nordnet/EquatePlus, Plan), spending per category and month, and earlier suggestions with status.
2. Write 2–5 concrete suggestions to a JSON file (`[{ emne, titel, detalje, effekt_md, side, goto }]`):
   Danish, `titel` says what to do (≤ 60 characters), `detalje` the figure behind it (e.g. "≈ 450 kr/md ·
   Streaming over budget 3 mdr."), `side` where it is done, `goto` the exact spot (a budget line's `budgetRowId`, `housingSplit`, …, see Opgaver above), so a tap lands on it. Each backed by a figure in the review; nothing
   already open in Opgaver, nothing dismissed before. Not financial or tax advice beyond the app's own rules.
3. `node scripts/weekly_review.mjs --suggest forslag.json [--keep "titel"] --apply`: earlier open suggestions not
   repeated or kept become `udloebet`. Then a short reply in the thread: the suggestions as a table.

## Commands

```sh
npm test                 # JS tests (node --test)
npm run test:py          # Python tests
python3 scripts/demant_transactions.py list            # trades with running totals
python3 scripts/demant_transactions.py salary list     # salary history
python3 scripts/demant_transactions.py salary add 2027-01 68000 15.068
python3 scripts/demant_transactions.py auto            # add due purchases as pending
NODE_USE_ENV_PROXY=1 node scripts/weekly_review.mjs    # the weekly review's figures (read-only)
```

The script connects with `SUPABASE_EMAIL`/`SUPABASE_PASSWORD`, or with a Supabase personal access
token in `SUPABASE_ACCESS_TOKEN` (Management API, for schema changes).

## Cloud sessions

The cloud environment "mymoney" allows `api.supabase.com` (Management API, token saved as a network
secret) and `query1.finance.yahoo.com` (share prices). The project's own host
(`btsvtxlwgrikkoonewcg.supabase.co`) is not allowed there, so database work from a cloud session
goes through the Management API. To check the app in a browser, use Playwright with request routing
and a fake Supabase; serve it on `http://localhost` so it is a secure context (login needs `crypto.subtle`).

## Start-up and loading

- **Files**: `sw.js` serves the app's files from the current version's cache (no network round trip
  per module); a new `CACHE_NAME` makes the browser install a new worker, which precaches every file
  fresh, takes over, and `watchForNewVersion` (main.js) reloads the page on `controllerchange`
  (by itself when just started or come back, else the "Opdatér nu" bar). Every `src/*.js` must be in
  `PRECACHE_ASSETS` (a test checks it).
- **Login**: a session whose email passed the household check before (`isKnownMember`, cloud.js)
  opens at once; the check runs again in the background.
- **Data**: all tables are read at once (`reloadTradeBook`, `reloadDemantTrades` beside the app-state
  sync); long tables page in parallel (`fetchAll`, src/fetchAll.js). Every read is kept in IndexedDB
  (`src/queryCache.js`, never `app_state`): the start draws the last figures from it, then reads the
  database; offline, reads fall back to it. Cleared on sign-out.
- **Indicator**: a thin bar at the top (`.load-bar`, `body.loading`, on from the first paint until the
  first load is done, and on each refresh when the app comes back); the logo while the app opens.
