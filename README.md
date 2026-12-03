# MyMoney — Household Portfolio & Investment Schedule

A Nordnet-inspired web application for tracking a household's combined investments across **Nordnet** and any external platforms (brokers, banks, pension providers, crypto wallets, or custom platforms), complete with an interactive **Investment Schedule** and wealth projection simulator.

## Features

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
  - New monthly purchases are added automatically on the purchase day (the 8th, or the 10th when that is a weekend) at the opening price from Yahoo Finance, using salary × contribution %. The current share price updates automatically.
  - Register sales. Profit uses the average cost method on net cost (contribution minus the salary tax saved). Share income is taxed per calendar year with that year's threshold (27 % / 42 %).
  - Shows "if you sell the remaining shares this year vs. next year", the whole plan's profit after tax, and ROI. Keeps an `EquatePlus` holding in sync.
- **Local Persistence & Backups**: Automatically saves to `localStorage`, with JSON backup export/import, CSV holdings export, and options to restore demo data or start empty.
- **Installable App & Offline Support (PWA)**: Includes a web app manifest, app icons, and service worker caching so it can be installed on desktop or mobile and used offline.

## Running Locally & Tests

Since the app uses standard ES modules with zero build step required, you can serve the root directory with any static file server (e.g., `npm start`).

Run the unit test suite:

```bash
npm test
```
