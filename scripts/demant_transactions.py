#!/usr/bin/env python3
"""Add Demant employee-share trades to MyMoney's Supabase database.

Every trade goes through the database function public.add_demant_transaction,
the same function the website calls when you add a purchase or sale in the
Employee Shares tab. So the rules are identical wherever a trade comes from:
duplicates are ignored, and a sale can't be for more shares than you held.

Examples
  python3 scripts/demant_transactions.py add 2026-02-10 buy 13.12336 3750
  python3 scripts/demant_transactions.py add 2026-03-16 sell 10 2950
  python3 scripts/demant_transactions.py import monthly-log.csv --dry-run
  python3 scripts/demant_transactions.py import monthly-log.csv
  python3 scripts/demant_transactions.py auto            # add this month's purchase as pending
  python3 scripts/demant_transactions.py list
  python3 scripts/demant_transactions.py salary add 2026-11 65000 15.068
  python3 scripts/demant_transactions.py salary list

`auto` is what the scheduled GitHub Action runs: for every month whose purchase day has
passed without a purchase, it adds one at that day's opening price as *pending*. The amount
is that month's gross salary x contribution % from the salary history (demant_salaries). Pending
trades don't count until someone approves (or corrects) them in the app.

Connecting (one of):
  As a household member (normal use): your app email and password.
    SUPABASE_EMAIL and SUPABASE_PASSWORD, or you are asked for them.
    SUPABASE_URL and SUPABASE_ANON_KEY default to the values in src/config.js.
  With a Supabase personal access token (admin use):
    SUPABASE_ACCESS_TOKEN, plus SUPABASE_PROJECT_REF (defaults to the project in src/config.js).

Only Python's standard library is used: nothing to install.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import getpass
import io
import json
import os
import re
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG_JS = ROOT / "src" / "config.js"
FUNCTION = "add_demant_transaction"
VIEW = "demant_transactions_running"
SALARIES = "demant_salaries"
CONTRIBUTION_FOR = "demant_contribution_for"


# ---------------------------------------------------------------------------
# The function: add one trade
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Trade:
    date: dt.date
    type: str  # "buy" or "sell"
    shares: Decimal
    amount: Decimal  # buy: contribution, sell: value sold
    currency: str = "DKK"
    status: str = "approved"  # automatic purchases are "pending" until approved in the app

    def __post_init__(self):
        if self.type not in ("buy", "sell"):
            raise ValueError(f"type must be buy or sell, not {self.type!r}")
        if not self.shares > 0:
            raise ValueError("shares must be more than 0")
        if self.amount < 0:
            raise ValueError("amount must be 0 or more")
        if self.status not in ("pending", "approved"):
            raise ValueError(f"status must be pending or approved, not {self.status!r}")
        if not re.fullmatch(r"[A-Z]{3}", self.currency):
            raise ValueError(f"currency must be a 3-letter code like DKK, not {self.currency!r}")


def add_transaction(conn, date, type, shares, amount, currency="DKK", status="approved") -> dict:
    """Adds one trade through public.add_demant_transaction.

    Returns {"id": "<uuid>", "created": True, "replaced": False}. created is False when nothing
    new was stored: the trade was already there, or (pending) the month already has a purchase.
    Raises DatabaseError with the database's message if the trade is refused.
    """
    trade = Trade(
        date=_to_date(date),
        type=str(type).strip().lower(),
        shares=Decimal(str(shares)),
        amount=Decimal(str(amount)),
        currency=str(currency or "DKK").strip().upper(),
        status=str(status).strip().lower(),
    )
    return conn.add(trade)


# ---------------------------------------------------------------------------
# Connections
# ---------------------------------------------------------------------------


@dataclass
class Salary:
    """A salary change: from valid_from's month on, gross_salary x contribution_pct % goes to shares."""

    valid_from: dt.date
    gross_salary: Decimal
    contribution_pct: Decimal
    currency: str = "DKK"

    def __post_init__(self):
        if isinstance(self.valid_from, str):
            text = self.valid_from.strip()
            if not re.fullmatch(r"\d{4}-\d{2}(-\d{2})?", text):
                raise ValueError(f"Month must be YYYY-MM, not {self.valid_from!r}")
            self.valid_from = dt.date.fromisoformat(text[:7] + "-01")
        self.valid_from = self.valid_from.replace(day=1)
        salary = parse_number(self.gross_salary)
        pct = parse_number(self.contribution_pct, decimal_dot_only=True)  # "15.068" is a %, not 15068
        if salary is None or pct is None:
            raise ValueError("Salary and contribution % are required")
        self.gross_salary = salary.quantize(Decimal("0.01"), ROUND_HALF_UP)
        self.contribution_pct = pct.quantize(Decimal("0.001"), ROUND_HALF_UP)
        self.currency = str(self.currency).strip().upper()
        if self.gross_salary <= 0:
            raise ValueError("Salary must be more than 0")
        if not (0 < self.contribution_pct <= 100):
            raise ValueError("Contribution % must be between 0 and 100")
        if not re.fullmatch(r"[A-Z]{3}", self.currency):
            raise ValueError(f"Currency must be 3 letters, not {self.currency!r}")

    @property
    def contribution(self) -> Decimal:
        """Whole kroner, as the plan pays it (60,585 x 15.068% = 9,128.95 -> 9,129)."""
        return (self.gross_salary * self.contribution_pct / 100).quantize(Decimal("1"), ROUND_HALF_UP)

    def row(self) -> dict:
        return {
            "valid_from": self.valid_from.isoformat(),
            "gross_salary": format(self.gross_salary, "f"),
            "contribution_pct": format(self.contribution_pct, "f"),
            "currency": self.currency,
        }


class DatabaseError(RuntimeError):
    pass


def _request(method, url, headers, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, method=method, headers={"content-type": "application/json", **headers})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            text = resp.read().decode()
            return json.loads(text) if text else None
    except urllib.error.HTTPError as err:
        detail = err.read().decode(errors="replace")
        try:
            parsed = json.loads(detail)
            detail = parsed.get("message") or parsed.get("msg") or parsed.get("error_description") or detail
        except (ValueError, AttributeError):
            pass
        # The Management API wraps the database's message; keep just the message.
        detail = re.sub(r"^Failed to run sql query: ERROR:\s+\w+:\s*", "", str(detail)).split("\nCONTEXT:")[0].strip()
        raise DatabaseError(detail) from None


class RestConnection:
    """Signs in as a household member and calls the database through Supabase's API."""

    def __init__(self, url, anon_key, email, password):
        self.url = url.rstrip("/")
        self.anon_key = anon_key
        session = _request(
            "POST",
            f"{self.url}/auth/v1/token?grant_type=password",
            {"apikey": anon_key},
            {"email": email, "password": password},
        )
        self.token = session["access_token"]

    def _headers(self):
        return {"apikey": self.anon_key, "authorization": f"Bearer {self.token}"}

    def add(self, trade: Trade) -> dict:
        return _request(
            "POST",
            f"{self.url}/rest/v1/rpc/{FUNCTION}",
            self._headers(),
            {
                "p_date": trade.date.isoformat(),
                "p_type": trade.type,
                "p_shares": format(trade.shares, "f"),
                "p_amount": format(trade.amount, "f"),
                "p_currency": trade.currency,
                "p_status": trade.status,
            },
        )

    def list(self) -> list[dict]:
        return _request("GET", f"{self.url}/rest/v1/{VIEW}?select=*&order=date,type,id", self._headers())

    def plan(self) -> dict:
        """The Employee Shares plan from the app (its Plan Settings live in settings)."""
        rows = _request("GET", f"{self.url}/rest/v1/app_state?select=state&id=eq.1", self._headers())
        return ((rows or [{}])[0].get("state") or {}).get("employeePlan") or {} if rows else {}

    def contribution_for(self, date) -> dict | None:
        """The salary row that applies on a date, with its monthly contribution (None if none yet)."""
        return _request("POST", f"{self.url}/rest/v1/rpc/{CONTRIBUTION_FOR}", self._headers(), {"p_date": date.isoformat()})

    def salaries(self) -> list[dict]:
        return _request("GET", f"{self.url}/rest/v1/{SALARIES}?select=*&order=valid_from", self._headers())

    def set_salary(self, salary: "Salary") -> None:
        headers = {**self._headers(), "prefer": "resolution=merge-duplicates,return=minimal"}
        _request("POST", f"{self.url}/rest/v1/{SALARIES}?on_conflict=valid_from", headers, salary.row())


class ManagementConnection:
    """Runs SQL through the Supabase Management API with a personal access token."""

    def __init__(self, project_ref, access_token):
        self.endpoint = f"https://api.supabase.com/v1/projects/{project_ref}/database/query"
        self.headers = {"authorization": f"Bearer {access_token}"}

    def query(self, sql):
        return _request("POST", self.endpoint, self.headers, {"query": sql})

    def add(self, trade: Trade) -> dict:
        # Every value is validated by Trade, so these literals can't carry anything else.
        sql = (
            f"select public.{FUNCTION}("
            f"date '{trade.date.isoformat()}', '{trade.type}', "
            f"{trade.shares:f}::numeric, {trade.amount:f}::numeric, '{trade.currency}', '{trade.status}') as result"
        )
        rows = self.query(sql)
        result = rows[0]["result"]
        return json.loads(result) if isinstance(result, str) else result

    def list(self) -> list[dict]:
        return self.query(f"select * from public.{VIEW} order by date, type, id")

    def plan(self) -> dict:
        """The Employee Shares plan from the app (its Plan Settings live in settings)."""
        rows = self.query("select state->'employeePlan' as p from public.app_state where id = 1")
        value = rows[0]["p"] if rows else None
        return (json.loads(value) if isinstance(value, str) else value) or {}

    def contribution_for(self, date) -> dict | None:
        rows = self.query(f"select public.{CONTRIBUTION_FOR}(date '{date.isoformat()}') as r")
        value = rows[0]["r"] if rows else None
        return json.loads(value) if isinstance(value, str) else value

    def salaries(self) -> list[dict]:
        return self.query(f"select * from public.{SALARIES} order by valid_from")

    def set_salary(self, salary: "Salary") -> None:
        # Every value is validated by Salary, so these literals can't carry anything else.
        self.query(
            f"insert into public.{SALARIES} (valid_from, gross_salary, contribution_pct, currency) "
            f"values (date '{salary.valid_from.isoformat()}', {salary.gross_salary:f}, {salary.contribution_pct:f}, "
            f"'{salary.currency}') on conflict (valid_from) do update set gross_salary = excluded.gross_salary, "
            f"contribution_pct = excluded.contribution_pct, currency = excluded.currency"
        )


def _config_value(name):
    match = re.search(rf"export const {name} = '([^']*)'", CONFIG_JS.read_text()) if CONFIG_JS.exists() else None
    return match.group(1) if match else ""


def connect():
    url = os.environ.get("SUPABASE_URL") or _config_value("SUPABASE_URL")
    if os.environ.get("SUPABASE_ACCESS_TOKEN"):
        ref = os.environ.get("SUPABASE_PROJECT_REF") or re.sub(r"^https://([^.]+)\..*$", r"\1", url)
        if not ref or ref == url:
            sys.exit("Set SUPABASE_PROJECT_REF (the id in your project's URL).")
        return ManagementConnection(ref, os.environ["SUPABASE_ACCESS_TOKEN"])
    key = os.environ.get("SUPABASE_ANON_KEY") or _config_value("SUPABASE_ANON_KEY")
    if not url or not key:
        sys.exit("Fill in src/config.js or set SUPABASE_URL and SUPABASE_ANON_KEY.")
    email = os.environ.get("SUPABASE_EMAIL") or input("Email: ").strip()
    password = os.environ.get("SUPABASE_PASSWORD") or getpass.getpass("Password: ")
    return RestConnection(url, key, email, password)


# ---------------------------------------------------------------------------
# Reading the household spreadsheet ("Monthly log")
# ---------------------------------------------------------------------------

MONTHS = {
    "jan": 1, "feb": 2, "mar": 3, "apr": 4, "maj": 5, "may": 5, "jun": 6, "jul": 7,
    "aug": 8, "sep": 9, "okt": 10, "oct": 10, "nov": 11, "dec": 12,
}

# Spreadsheet header -> meaning. Matched case-insensitively on the start of the header.
COLUMNS = {
    "date": ("date", "dato", "month", "måned"),
    "contribution": ("contribution", "bidrag", "indbetal"),
    "shares_bought": ("shares bought", "aktier købt", "antal købt"),
    "shares_sold": ("shares sold", "aktier solgt", "antal solgt"),
    "sell_price": ("sell price", "salgskurs", "salgspris"),
    "value_sold": ("value sold", "salgsværdi", "værdi solgt"),
}


def parse_number(raw, *, decimal_dot_only=False):
    """Danish ("3.750", "12,34") or English ("3,750.00", "12.34") numbers. Empty -> None.

    With decimal_dot_only a single dot is always a decimal point ("13.123" -> 13.123),
    which is right for share counts; otherwise "3.750" is read as 3750.
    """
    s = re.sub(r"[\s ]|kr\.?|dkk|%", "", str(raw or ""), flags=re.I)
    if not s or s in ("-", "—"):
        return None
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".") if s.count(",") == 1 else s.replace(",", "")
    elif s.count(".") > 1 or (not decimal_dot_only and re.fullmatch(r"-?\d{1,3}(\.\d{3})+", s)):
        s = s.replace(".", "")
    try:
        return Decimal(s)
    except InvalidOperation:
        raise ValueError(f"not a number: {raw!r}") from None


def purchase_date(year, month, purchase_day=8, weekend_rule="tenth"):
    """The plan buys on day 8. On a Saturday or Sunday: the 10th ("tenth"), or the next weekday ("next").

    Same rule as getPurchaseDate in src/employeeShares.js.
    """
    day = min(28, max(1, int(purchase_day or 8)))
    d = dt.date(year, month, day)
    if d.weekday() >= 5:
        if weekend_rule == "next":
            return d + dt.timedelta(days=7 - d.weekday())
        return d.replace(day=day + 2)
    return d


def parse_date(raw, purchase_day=8):
    s = str(raw or "").strip().lower()
    if not s:
        return None
    m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", s)
    if m:
        return dt.date(int(m[1]), int(m[2]), int(m[3]))
    m = re.fullmatch(r"(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})", s)
    if m:
        year = int(m[3]) + (2000 if len(m[3]) == 2 else 0)
        return dt.date(year, int(m[2]), int(m[1]))
    m = re.fullmatch(r"(\d{4})-(\d{1,2})", s)
    if m:
        return purchase_date(int(m[1]), int(m[2]), purchase_day)
    m = re.fullmatch(r"([a-zæøå]{3})[a-zæøå.]*[\s-]*'?(\d{2,4})", s)
    if m and m[1] in MONTHS:
        year = int(m[2]) + (2000 if len(m[2]) == 2 else 0)
        return purchase_date(year, MONTHS[m[1]], purchase_day)
    return None


def _to_date(value):
    if isinstance(value, dt.date):
        return value
    parsed = parse_date(value)
    if not parsed:
        raise ValueError(f"not a date: {value!r}")
    return parsed


def parse_spreadsheet(text, purchase_day=8, currency="DKK") -> list[Trade]:
    """Monthly-log rows -> trades (a buy, and a sell if shares were sold that month).

    Months without shares bought or sold (e.g. future months) are skipped.
    """
    sample = "\n".join(text.splitlines()[:5])
    delimiter = "\t" if "\t" in sample else ";" if sample.count(";") > sample.count(",") else ","
    rows = list(csv.reader(io.StringIO(text), delimiter=delimiter))

    columns, start = None, 0
    for i, row in enumerate(rows):
        found = {}
        for idx, cell in enumerate(row):
            name = cell.strip().strip('"').lower()
            for key, prefixes in COLUMNS.items():
                if key not in found and name.startswith(prefixes):
                    found[key] = idx
        if "date" in found and ("shares_bought" in found or "shares_sold" in found):
            columns, start = found, i + 1
            break
    if not columns:
        raise ValueError("Could not find the header row (Date, Contribution, Shares bought, ...).")

    def cell(row, key, **kw):
        idx = columns.get(key)
        return parse_number(row[idx], **kw) if idx is not None and idx < len(row) else None

    trades = []
    for row in rows[start:]:
        if not any(c.strip() for c in row):
            continue
        date = parse_date(row[columns["date"]], purchase_day) if columns["date"] < len(row) else None
        if not date:
            continue
        bought = cell(row, "shares_bought", decimal_dot_only=True)
        contribution = cell(row, "contribution")
        if bought and bought > 0:
            if contribution is None:
                raise ValueError(f"{date}: shares bought but no contribution")
            trades.append(Trade(date, "buy", bought, contribution, currency))
        sold = cell(row, "shares_sold", decimal_dot_only=True)
        if sold and sold > 0:
            value = cell(row, "value_sold")
            if value is None:
                price = cell(row, "sell_price", decimal_dot_only=True)
                if price is None:
                    raise ValueError(f"{date}: shares sold but no value sold or sell price")
                value = (sold * price).quantize(Decimal("0.01"))
            trades.append(Trade(date, "sell", sold, value, currency))
    return trades


# ---------------------------------------------------------------------------
# Automatic monthly purchases (pending until approved in the app)
# ---------------------------------------------------------------------------

YAHOO_CHART = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval=1d&period1={start}&period2={end}"


def due_purchase_dates(rows, today, purchase_day=8, weekend_rule="tenth"):
    """Purchase dates that have passed in months after the latest purchase, with no purchase yet."""
    buy_months = {str(r["date"])[:7] for r in rows if r["type"] == "buy"}
    if not buy_months:
        return []
    year, month = map(int, max(buy_months).split("-"))
    due = []
    for _ in range(24):
        month += 1
        if month > 12:
            year, month = year + 1, 1
        date = purchase_date(year, month, purchase_day, weekend_rule)
        if date > today:
            break
        if f"{year}-{month:02d}" not in buy_months:
            due.append(date)
    return due


def opening_price(symbol, date, fetch=None):
    """Opening price on the date, or the first trading day after it within a week. None if not yet known."""
    start = int(dt.datetime(date.year, date.month, date.day, tzinfo=dt.timezone.utc).timestamp())
    url = YAHOO_CHART.format(symbol=urllib.request.quote(symbol), start=start, end=start + 7 * 86400)
    if fetch is None:
        req = urllib.request.Request(url, headers={"user-agent": "Mozilla/5.0 (MyMoney monthly job)"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            payload = json.load(resp)
    else:
        payload = fetch(url)
    result = ((payload or {}).get("chart") or {}).get("result") or []
    if not result:
        return None
    stamps = result[0].get("timestamp") or []
    opens = (((result[0].get("indicators") or {}).get("quote") or [{}])[0]).get("open") or []
    for ts, price in zip(stamps, opens):
        day = dt.datetime.fromtimestamp(ts, dt.timezone.utc).date()
        if day >= date and price:
            return Decimal(str(price)).quantize(Decimal("0.0001")), day
    return None


def monthly_amount(plan, approved_buys):
    """Gross salary x contribution % from the app's Plan Settings.

    Falls back to the last approved purchase when no real salary is set (or the app
    still shows its example plan). Returns (amount, where it came from).
    """
    settings = plan.get("settings") or {}
    try:
        salary = Decimal(str(settings.get("grossMonthlySalary") or 0))
        pct = Decimal(str(settings.get("contributionPct") or 0))
    except InvalidOperation:
        salary = pct = Decimal(0)
    if not plan.get("isDemo") and salary > 0 and pct > 0:
        return (salary * pct / 100).quantize(Decimal("0.01"), ROUND_HALF_UP), f"Plan Settings: {salary} x {pct}%"
    last = max(approved_buys, key=lambda r: str(r["date"]))
    return Decimal(str(last["amount"])).quantize(Decimal("0.01")), f"last purchase ({last['date']}); set salary and % in the app"


def amount_for(conn, date, plan, approved_buys):
    """The month's contribution: the salary history first, else the older fallbacks.

    Returns (amount, where it came from, currency or None).
    """
    row = conn.contribution_for(date) if hasattr(conn, "contribution_for") else None
    if row:
        amount = Decimal(str(row["contribution"])).quantize(Decimal("0.01"), ROUND_HALF_UP)
        basis = f"salary history: {row['gross_salary']} x {row['contribution_pct']}% from {row['valid_from']}"
        return amount, basis, row.get("currency")
    amount, basis = monthly_amount(plan, approved_buys)
    return amount, basis + " (no salary in the salary history for this month)", None


def auto_purchases(conn, today=None, fetch=None, log=print):
    """Adds each due month's purchase as pending. Returns the trades added."""
    today = today or dt.date.today()
    plan = conn.plan() or {}
    settings = plan.get("settings") or {}
    purchase_day = int(settings.get("purchaseDay") or 8)
    weekend_rule = settings.get("weekendRule") or "tenth"
    symbol = settings.get("marketSymbol") or "DEMANT.CO"
    rows = conn.list()
    approved_buys = [r for r in rows if r["type"] == "buy" and r.get("status", "approved") == "approved"]
    if not approved_buys:
        log("No approved purchases yet: nothing to base the monthly amount on.")
        return []
    last = max(approved_buys, key=lambda r: str(r["date"]))
    currency = last.get("currency") or "DKK"

    added = []
    for date in due_purchase_dates(rows, today, purchase_day, weekend_rule):
        found = opening_price(symbol, date, fetch)
        if not found:
            log(f"{date}: no opening price yet, try again later.")
            continue
        price, traded = found
        amount, basis, ccy = amount_for(conn, traded, plan, approved_buys)
        currency = ccy or currency
        log(f"{traded}: monthly amount {amount} {currency} from {basis}.")
        shares = (amount / price).quantize(Decimal("0.00001"), ROUND_HALF_UP)
        trade = Trade(traded, "buy", shares, amount, currency, "pending")
        result = conn.add(trade)
        if result.get("created"):
            added.append(trade)
            log(f"{traded}: added pending purchase of {shares} shares for {amount} {currency} (open {price}).")
        else:
            log(f"{traded}: that month already has a purchase, nothing added.")
    if not added:
        log("Nothing new to add.")
    return added


# ---------------------------------------------------------------------------
# Command line
# ---------------------------------------------------------------------------


def _fmt(trade: Trade):
    price = trade.amount / trade.shares
    return f"{trade.date}  {trade.type:<4}  {trade.shares:>12} shares  {trade.amount:>12} {trade.currency}  (price {price:.2f})"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)

    p_add = sub.add_parser("add", help="add one trade")
    p_add.add_argument("date", help="YYYY-MM-DD")
    p_add.add_argument("type", choices=["buy", "sell"])
    p_add.add_argument("shares")
    p_add.add_argument("amount", help="buy: contribution, sell: value sold")
    p_add.add_argument("--currency", default="DKK")

    p_imp = sub.add_parser("import", help="add every trade from the monthly-log spreadsheet (CSV or tab-separated)")
    p_imp.add_argument("file", help="path, or - for standard input")
    p_imp.add_argument("--purchase-day", type=int, default=8, help="day of month purchases happen (default 8)")
    p_imp.add_argument("--currency", default="DKK")
    p_imp.add_argument("--dry-run", action="store_true", help="only show what would be added")

    sub.add_parser("auto", help="add due monthly purchases as pending (run by the scheduled job)")
    sub.add_parser("list", help="show all trades with running totals")

    p_sal = sub.add_parser("salary", help="the salary history behind the monthly amount")
    sal_sub = p_sal.add_subparsers(dest="salary_command", required=True)
    p_sal_add = sal_sub.add_parser("add", help="set the salary from a month on (replaces that month's entry)")
    p_sal_add.add_argument("month", help="YYYY-MM, the first month the salary applies")
    p_sal_add.add_argument("gross_salary", help="gross monthly salary")
    p_sal_add.add_argument("contribution_pct", help="share of the salary that buys shares, e.g. 15.068")
    p_sal_add.add_argument("--currency", default="DKK")
    sal_sub.add_parser("list", help="show the salary history")

    args = parser.parse_args(argv)

    if args.command == "import":
        raw = sys.stdin.buffer.read() if args.file == "-" else Path(args.file).read_bytes()
        text = raw.decode("utf-8-sig", errors="strict") if not raw.startswith((b"\xff\xfe", b"\xfe\xff")) else raw.decode("utf-16")
        trades = parse_spreadsheet(text, args.purchase_day, args.currency.upper())
        print(f"{len(trades)} trades found:")
        for t in trades:
            print("  " + _fmt(t))
        if args.dry_run:
            return 0
        conn = connect()
        created = 0
        for t in trades:
            result = conn.add(t)
            created += bool(result.get("created"))
        print(f"Added {created} new trades ({len(trades) - created} were already stored).")
        return 0

    conn = connect()
    if args.command == "auto":
        auto_purchases(conn)
        return 0
    if args.command == "salary":
        if args.salary_command == "add":
            salary = Salary(args.month, args.gross_salary, args.contribution_pct, args.currency)
            conn.set_salary(salary)
            print(f"From {salary.valid_from:%Y-%m}: {salary.gross_salary} x {salary.contribution_pct}% = "
                  f"{salary.contribution} {salary.currency} a month.")
        else:
            for row in conn.salaries():
                pct = Decimal(str(row["contribution_pct"]))
                gross = Decimal(str(row["gross_salary"]))
                monthly = Salary(row["valid_from"], gross, pct, row["currency"]).contribution
                print(f"from {str(row['valid_from'])[:7]}  {gross:>10} x {pct}%  = {monthly:>9} {row['currency']}")
        return 0
    if args.command == "add":
        result = add_transaction(conn, args.date, args.type, args.shares, args.amount, args.currency)
        print("Added." if result.get("created") else "Already stored, nothing added.", result.get("id"))
    elif args.command == "list":
        for row in conn.list():
            print(
                f"{row['date']}  {row['type']:<4}  {row['shares']:>12}  {row['amount']:>12} {row['currency']}"
                f"  price {row['price']}  held {row['shares_held']}"
                + ("  PENDING approval" if row.get("status") == "pending" else "")
            )
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (DatabaseError, ValueError) as err:
        sys.exit(f"Error: {err}")
