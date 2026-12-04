# MyMoney — Household Portfolio & Investment Schedule

A Nordnet-inspired web application for tracking a household's combined investments across **Nordnet** and any external platforms (brokers, banks, pension providers, crypto wallets, or custom platforms), complete with an interactive **Investment Schedule** and wealth projection simulator.

## Features

The app is organised in six tabs: **Overview** (household net worth for Janne, Christian and joint, and what comes in and goes out every month), **Household spending**, **Investments** (EquatePlus, Saxo Bank and Nordnet, plus any other platform you have holdings on), **Properties** (Home, Rental Sydhavnen, Rental Østerbro: value, loans, costs, rent), **Pension** and **Airbnb** (bookings and payouts).

- **Nordnet-Inspired Overview**: Hero KPI strip (Total Market Value, Development Today, Total Return, Cash & Savings, Monthly Schedule), interactive SVG performance area chart (`1D` to `MAX`) with invested cost-basis benchmark line, and clean multi-platform holdings tables.
- **Multi-Platform & Household Tracking**: Add, edit, and filter investments across Nordnet, Kron, Interactive Brokers, Avanza, DNB, Coinbase, High-Yield Savings, or any **custom platform** you enter. Filter dynamically by household member (`Joint`, `Janne`, `Christian`, or add your own).
- **Multi-Currency Support**: Track holdings and scheduled contributions in `NOK`, `SEK`, `DKK`, `EUR`, or `USD` with instant portfolio-wide display currency switching.
- **Household Investment Schedule**:
  - Track recurring monthly, bi-weekly, weekly, quarterly, or one-time future investments across all platforms.
  - Monthly execution calendar (Days 1–31) and progress bar for executed vs. remaining contributions this month.
  - One-click **Execute** action that logs the monthly deposit and updates the linked holding's units and average purchase cost.
  - Interactive **Wealth Projection Simulator** combining current portfolio value and monthly contributions.
- **Employee Shares (EquatePlus)**: Track company shares bought every month from gross salary under Danish § 7 P.
  - Import history by pasting rows from a spreadsheet (Danish formats such as `40.000`, `12,34`, `feb-25`) or from a CSV/TSV file.
  - New monthly purchases are added automatically on the purchase day (the 8th, or the next trading day when the exchange is closed: a weekend becomes the Monday) at the opening price from Yahoo Finance, using salary × contribution %. The current share price updates automatically.
  - Register sales. Profit uses the average cost method on net cost (contribution minus the salary tax saved). Share income is taxed per calendar year with that year's threshold (27 % / 42 %).
  - Shows "if you sell the remaining shares this year vs. next year", the whole plan's profit after tax, and ROI. Keeps an `EquatePlus` holding in sync.
- **Local Persistence & Backups**: Automatically saves to `localStorage`, with JSON backup export/import, CSV holdings export, and options to restore demo data or start empty.
- **Installable App & Offline Support (PWA)**: Includes a web app manifest, app icons, and service worker caching so it can be installed on desktop or mobile and used offline.

## Database (Supabase) & CSV Imports

MyMoney can store everything in a [Supabase](https://supabase.com) database (free tier is enough) so you and your partner see the same data on every device:

- **Sign-in** with email + password. Only the email addresses you list in the database can see or change anything.
- **App data** (holdings, schedules, settings) is saved to the database automatically and loaded on your other devices.
- **CSV imports** (Settings → CSV Imports): upload exports from Nordnet (recognised automatically, including its UTF-16 tab-separated files in DK/SE/NO/FI/EN), other brokers and banks, or your own spreadsheet. You check the column mapping once per source and it is remembered. Each file is kept in private storage and its rows are saved in a `transactions` table; importing the same rows twice doesn't create duplicates. Holdings files update the Holdings list.

Without a database configured the app works as before, with everything kept in the browser and a simple on-device login.

### One-time setup

1. Create a project at [supabase.com](https://supabase.com).
2. **Database:** open *SQL Editor → New query*, paste [`supabase/schema.sql`](supabase/schema.sql), and run it. Then add your two emails (lower case):
   ```sql
   insert into public.household_members (email, display_name) values
     ('you@example.com', 'You'),
     ('partner@example.com', 'Partner');
   ```
   Then run [`supabase/demant_transactions.sql`](supabase/demant_transactions.sql) the same way. It creates the `demant_transactions` table (one row per Demant employee-share purchase or sale: date, type, shares, amount, currency) and the `demant_transactions_running` view with year, price, running share count and totals. Then run [`supabase/demant_salaries.sql`](supabase/demant_salaries.sql) for the salary history.
3. **Accounts:** *Authentication → Users → Add user → Create new user* for each of you (email + password, tick *Auto Confirm User*).
4. **Close sign-ups:** *Authentication → Sign In / Providers* → turn off *Allow new users to sign up*. (Even if it's left on, strangers can't see data, because they aren't in `household_members`.)
5. **Connect the app:** copy *Project Settings → API → Project URL* and the *anon / publishable* key into [`src/config.js`](src/config.js). Never use the `service_role` / secret key in the app.
6. Deploy as before. The first device that signs in uploads its current data to the database; every device after that loads it from there.

### Demant employee-share trades

Purchases and sales from the Employee Shares tab are stored one per row in `demant_transactions` (created by [`supabase/demant_transactions.sql`](supabase/demant_transactions.sql)). New trades always go through the database function `add_demant_transaction`, which both the website and the Python script call, so the same rules apply everywhere: a trade already stored is skipped, and a sale can't be for more shares than were held on that date.

Add trades from the command line with [`scripts/demant_transactions.py`](scripts/demant_transactions.py) (Python 3, nothing to install):

```bash
python3 scripts/demant_transactions.py add 2026-02-10 buy 13.12336 3750      # shares, contribution
python3 scripts/demant_transactions.py add 2026-03-16 sell 10 2950           # shares, value sold
python3 scripts/demant_transactions.py import monthly-log.csv --dry-run      # preview the spreadsheet
python3 scripts/demant_transactions.py import monthly-log.csv                # add every month
python3 scripts/demant_transactions.py list
```

**Salary history.** Salaries change, so each change is a row in `demant_salaries` (created by [`supabase/demant_salaries.sql`](supabase/demant_salaries.sql)): the month it applies from, gross monthly salary and contribution %. A month uses the latest change in or before it, and its purchase is salary × % rounded to whole kroner, as the plan pays it (60,585 × 15.068 % = 9,128.95 → 9,129). Add a change under **Salary history** in the Employee Shares tab, or with `python3 scripts/demant_transactions.py salary add 2026-11 65000 15.068` (`salary list` shows them). The view `demant_salaries_monthly` lists every month with its salary and contribution, and the function `demant_contribution_for(date)` gives one month's.

**Automatic monthly purchases.** The GitHub Action [`.github/workflows/demant-monthly-purchase.yml`](.github/workflows/demant-monthly-purchase.yml) runs `python3 scripts/demant_transactions.py auto` on the 8th–12th of each month. It adds each due month's purchase at that day's opening price as **pending**. The amount is that month's gross salary × contribution % from the **salary history**, in whole kroner; with no salary for the month it repeats the last approved purchase. The app does the same check when the Employee Shares tab is opened. Pending trades don't count until approved: the tab shows them under "New trades to approve", where you can correct date, shares and amount from EquatePlus and approve or reject. Entering the real purchase for that month yourself also replaces the estimate. The Action needs two repository secrets, `SUPABASE_EMAIL` and `SUPABASE_PASSWORD` (one household login).

It signs in with your app email and password (asked for, or `SUPABASE_EMAIL` / `SUPABASE_PASSWORD`). With a Supabase personal access token in `SUPABASE_ACCESS_TOKEN` it uses the Management API instead. The import reads the monthly-log sheet (Date, Contribution, Shares bought, Shares sold, Sell price, Value sold), exported as CSV or tab-separated text.

To update the bundled Supabase client: `./scripts/bundle-supabase.sh [version]`.

## Running Locally & Tests

Since the app uses standard ES modules with zero build step required, you can serve the root directory with any static file server (e.g., `npm start`).

Run the unit test suite:

```bash
npm test
```
