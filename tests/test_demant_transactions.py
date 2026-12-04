"""Tests for scripts/demant_transactions.py (run: npm run test:py)."""

import datetime as dt
import sys
import unittest
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import demant_transactions as d  # noqa: E402

SHEET = (
    'Date\tYear\tGross salary\tContribution\t"Net cost (cash not paid out)"\tShares bought\t'
    '"Buy price (implied)"\tShares sold\tSell price\tValue sold\n'
    "feb-26\t2026\t25.000\t3.750\t2.175\t13,12336\t285,75\t\t\t\n"
    "mar-26\t2026\t25.000\t3.750\t2.175\t12,5\t300\t10\t295\t2.950\n"
    "apr-26\t2026\t25.000\t3.750\t2.175\t\t\t\t\t\n"
)


class FakeConnection:
    def __init__(self):
        self.added = []

    def add(self, trade):
        created = trade not in self.added
        if created:
            self.added.append(trade)
        return {"id": "x", "created": created}


class ParseTests(unittest.TestCase):
    def test_numbers(self):
        self.assertEqual(d.parse_number("3.750"), Decimal("3750"))
        self.assertEqual(d.parse_number("3.750", decimal_dot_only=True), Decimal("3.750"))
        self.assertEqual(d.parse_number("13,12336"), Decimal("13.12336"))
        self.assertEqual(d.parse_number("1.234,56"), Decimal("1234.56"))
        self.assertEqual(d.parse_number("1,234.56"), Decimal("1234.56"))
        self.assertEqual(d.parse_number("2.950 kr."), Decimal("2950"))
        self.assertIsNone(d.parse_number(""))

    def test_dates_follow_the_purchase_day_rule(self):
        self.assertEqual(d.parse_date("2026-02-10"), dt.date(2026, 2, 10))
        self.assertEqual(d.parse_date("16-03-2026"), dt.date(2026, 3, 16))
        # 8 Feb 2026 is a Sunday -> the 10th
        self.assertEqual(d.parse_date("feb-26"), dt.date(2026, 2, 10))
        # 8 Apr 2026 is a Wednesday
        self.assertEqual(d.parse_date("Apr 2026"), dt.date(2026, 4, 8))
        self.assertEqual(d.parse_date("2026-03"), dt.date(2026, 3, 10))

    def test_spreadsheet_rows_become_buys_and_sells(self):
        trades = d.parse_spreadsheet(SHEET)
        self.assertEqual(
            [(t.date.isoformat(), t.type, t.shares, t.amount) for t in trades],
            [
                ("2026-02-10", "buy", Decimal("13.12336"), Decimal("3750")),
                ("2026-03-10", "buy", Decimal("12.5"), Decimal("3750")),
                ("2026-03-10", "sell", Decimal("10"), Decimal("2950")),
            ],
        )

    def test_value_sold_falls_back_to_shares_times_price(self):
        sheet = "Date,Contribution,Shares bought,Shares sold,Sell price\n2026-05-08,0,,4,301.25\n"
        (sell,) = d.parse_spreadsheet(sheet)
        self.assertEqual((sell.type, sell.amount), ("sell", Decimal("1205.00")))

    def test_missing_header_is_reported(self):
        with self.assertRaises(ValueError):
            d.parse_spreadsheet("a,b,c\n1,2,3\n")


class AddTransactionTests(unittest.TestCase):
    def test_validates_and_passes_a_clean_trade(self):
        conn = FakeConnection()
        result = d.add_transaction(conn, "2026-02-10", "BUY", "13.12336", 3750, "dkk")
        self.assertTrue(result["created"])
        self.assertEqual(conn.added[0], d.Trade(dt.date(2026, 2, 10), "buy", Decimal("13.12336"), Decimal("3750"), "DKK"))
        self.assertFalse(d.add_transaction(conn, "2026-02-10", "buy", "13.12336", 3750)["created"])

    def test_rejects_bad_input_before_calling_the_database(self):
        conn = FakeConnection()
        for args in [
            ("2026-02-10", "hold", 1, 1),
            ("2026-02-10", "buy", 0, 1),
            ("2026-02-10", "buy", 1, -5),
            ("not a date", "buy", 1, 1),
        ]:
            with self.assertRaises(ValueError):
                d.add_transaction(conn, *args)
        with self.assertRaises(ValueError):
            d.add_transaction(conn, "2026-02-10", "buy", 1, 1, "kroner")
        self.assertEqual(conn.added, [])

    def test_management_sql_uses_only_validated_literals(self):
        captured = {}

        class Capture(d.ManagementConnection):
            def query(self, sql):
                captured["sql"] = sql
                return [{"result": {"id": "x", "created": True}}]

        Capture("ref", "token").add(d.Trade(dt.date(2026, 2, 10), "buy", Decimal("1E+1"), Decimal("3750.5")))
        self.assertEqual(
            captured["sql"],
            "select public.add_demant_transaction(date '2026-02-10', 'buy', 10::numeric, 3750.5::numeric, 'DKK') as result",
        )


if __name__ == "__main__":
    unittest.main()
