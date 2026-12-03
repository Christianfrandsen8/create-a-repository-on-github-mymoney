# MyMoney — Household Portfolio & Investment Schedule

A Nordnet-inspired web application for tracking a household's combined investments across **Nordnet** and any external platforms (brokers, banks, pension providers, crypto wallets, or custom platforms), complete with an interactive **Investment Schedule** and wealth projection simulator.

## Features

- **Nordnet-Inspired Overview**: Hero KPI strip (Total Market Value, Development Today, Total Return, Cash & Savings, Monthly Schedule), interactive SVG performance area chart (`1D` to `MAX`) with invested cost-basis benchmark line, and clean multi-platform holdings tables.
- **Multi-Platform & Household Tracking**: Add, edit, and filter investments across Nordnet, Kron, Interactive Brokers, Avanza, DNB, Coinbase, High-Yield Savings, or any **custom platform** you enter. Filter dynamically by household member (`Joint`, `Emma`, `Liam`, or add your own).
- **Multi-Currency Support**: Track holdings and scheduled contributions in `NOK`, `SEK`, `DKK`, `EUR`, or `USD` with instant portfolio-wide display currency switching.
- **Household Investment Schedule**:
  - Track recurring monthly, bi-weekly, weekly, quarterly, or one-time future investments across all platforms.
  - Monthly execution calendar (Days 1–31) and progress bar for executed vs. remaining contributions this month.
  - One-click **Execute** action that logs the monthly deposit and updates the linked holding's units and average purchase cost.
  - Interactive **Wealth Projection Simulator** combining current portfolio value and monthly contributions.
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
3. **Accounts:** *Authentication → Users → Add user → Create new user* for each of you (email + password, tick *Auto Confirm User*).
4. **Close sign-ups:** *Authentication → Sign In / Providers* → turn off *Allow new users to sign up*. (Even if it's left on, strangers can't see data, because they aren't in `household_members`.)
5. **Connect the app:** copy *Project Settings → API → Project URL* and the *anon / publishable* key into [`src/config.js`](src/config.js). Never use the `service_role` / secret key in the app.
6. Deploy as before. The first device that signs in uploads its current data to the database; every device after that loads it from there.

To update the bundled Supabase client: `./scripts/bundle-supabase.sh [version]`.

## Running Locally & Tests

Since the app uses standard ES modules with zero build step required, you can serve the root directory with any static file server (e.g., `npm start`).

Run the unit test suite:

```bash
npm test
```
