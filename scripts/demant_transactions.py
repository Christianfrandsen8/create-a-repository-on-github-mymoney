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
  python3 scripts/demant_transactions.py list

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
from decimal import Decimal, InvalidOperation
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG_JS = ROOT / "src" / "config.js"
FUNCTION = "add_demant_transaction"
VIEW = "demant_transactions_running"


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

    def __post_init__(self):
        if self.type not in ("buy", "sell"):
            raise ValueError(f"type must be buy or sell, not {self.type!r}")
        if not self.shares > 0:
            raise ValueError("shares must be more than 0")
        if self.amount < 0:
            raise ValueError("amount must be 0 or more")
        if not re.fullmatch(r"[A-Z]{3}", self.currency):
            raise ValueError(f"currency must be a 3-letter code like DKK, not {self.currency!r}")


def add_transaction(conn, date, type, shares, amount, currency="DKK") -> dict:
    """Adds one trade through public.add_demant_transaction.

    Returns {"id": "<uuid>", "created": True}, or created False if it was already stored.
    Raises DatabaseError with the database's message if the trade is refused.
    """
    trade = Trade(
        date=_to_date(date),
        type=str(type).strip().lower(),
        shares=Decimal(str(shares)),
        amount=Decimal(str(amount)),
        currency=str(currency or "DKK").strip().upper(),
    )
    return conn.add(trade)


# ---------------------------------------------------------------------------
# Connections
# ---------------------------------------------------------------------------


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
            },
        )

    def list(self) -> list[dict]:
        return _request("GET", f"{self.url}/rest/v1/{VIEW}?select=*&order=date,type,id", self._headers())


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
            f"{trade.shares:f}::numeric, {trade.amount:f}::numeric, '{trade.currency}') as result"
        )
        rows = self.query(sql)
        result = rows[0]["result"]
        return json.loads(result) if isinstance(result, str) else result

    def list(self) -> list[dict]:
        return self.query(f"select * from public.{VIEW} order by date, type, id")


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


def purchase_date(year, month, purchase_day=8):
    """The plan buys on day 8; if that is a Saturday or Sunday, on the 10th."""
    d = dt.date(year, month, purchase_day)
    return d.replace(day=purchase_day + 2) if d.weekday() >= 5 else d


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

    sub.add_parser("list", help="show all trades with running totals")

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
    if args.command == "add":
        result = add_transaction(conn, args.date, args.type, args.shares, args.amount, args.currency)
        print("Added." if result.get("created") else "Already stored, nothing added.", result.get("id"))
    elif args.command == "list":
        for row in conn.list():
            print(
                f"{row['date']}  {row['type']:<4}  {row['shares']:>12}  {row['amount']:>12} {row['currency']}"
                f"  price {row['price']}  held {row['shares_held']}"
            )
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (DatabaseError, ValueError) as err:
        sys.exit(f"Error: {err}")
