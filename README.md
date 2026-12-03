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
- **Employee Shares (EquatePlus)**: Track company shares bought every month from gross salary under Danish § 7 P. Set salary and contribution %, log each purchase from EquatePlus, and see shares owned, market value, salary tax avoided, an estimate of share income tax if sold today, and the advantage over buying the same shares from net salary. A warning appears when the contribution is above the 10 % / 20 % § 7 P limits. Purchases keep an `EquatePlus` holding in sync so the shares count in the overview and allocation.
- **Local Persistence & Backups**: Automatically saves to `localStorage`, with JSON backup export/import, CSV holdings export, and options to restore demo data or start empty.
- **Installable App & Offline Support (PWA)**: Includes a web app manifest, app icons, and service worker caching so it can be installed on desktop or mobile and used offline.

## Running Locally & Tests

Since the app uses standard ES modules with zero build step required, you can serve the root directory with any static file server (e.g., `npm start`).

Run the unit test suite:

```bash
npm test
```
