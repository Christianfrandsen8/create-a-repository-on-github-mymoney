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
        # 8 Feb 2026 is a Sunday -> Monday the 9th
        self.assertEqual(d.parse_date("feb-26"), dt.date(2026, 2, 9))
        # 8 Apr 2026 is a Wednesday
        self.assertEqual(d.parse_date("Apr 2026"), dt.date(2026, 4, 8))
        self.assertEqual(d.parse_date("2026-03"), dt.date(2026, 3, 9))

    def test_spreadsheet_rows_become_buys_and_sells(self):
        trades = d.parse_spreadsheet(SHEET)
        self.assertEqual(
            [(t.date.isoformat(), t.type, t.shares, t.amount) for t in trades],
            [
                ("2026-02-09", "buy", Decimal("13.12336"), Decimal("3750")),
                ("2026-03-09", "buy", Decimal("12.5"), Decimal("3750")),
                ("2026-03-09", "sell", Decimal("10"), Decimal("2950")),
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
            "select public.add_demant_transaction(date '2026-02-10', 'buy', 10::numeric, 3750.5::numeric, 'DKK', 'approved') as result",
        )


def chart(day_opens):
    """A Yahoo daily chart payload: [(date, open), ...]."""
    stamps = [int(dt.datetime(d.year, d.month, d.day, 7, tzinfo=dt.timezone.utc).timestamp()) for d, _ in day_opens]
    return {"chart": {"result": [{"timestamp": stamps, "indicators": {"quote": [{"open": [o for _, o in day_opens]}]}}]}}


class AutoPurchaseTests(unittest.TestCase):
    ROWS = [
        {"date": "2026-09-08", "type": "buy", "amount": "9129.00", "currency": "DKK", "status": "approved"},
        {"date": "2026-09-14", "type": "sell", "amount": "80960.00", "currency": "DKK", "status": "approved"},
        {"date": "2026-10-08", "type": "buy", "amount": "9129.00", "currency": "DKK", "status": "approved"},
    ]

    def test_purchase_day_moves_to_the_next_trading_day(self):
        self.assertEqual(d.purchase_date(2026, 11, 8), dt.date(2026, 11, 9))  # Sunday -> Monday
        self.assertEqual(d.purchase_date(2025, 2, 8), dt.date(2025, 2, 10))  # Saturday -> Monday
        self.assertEqual(d.purchase_date(2026, 12, 8), dt.date(2026, 12, 8))  # Tuesday

    def test_due_dates_are_months_after_the_last_purchase_whose_day_has_passed(self):
        self.assertEqual(d.due_purchase_dates(self.ROWS, dt.date(2026, 11, 8)), [])
        self.assertEqual(d.due_purchase_dates(self.ROWS, dt.date(2026, 11, 9)), [dt.date(2026, 11, 9)])
        self.assertEqual(
            d.due_purchase_dates(self.ROWS, dt.date(2026, 12, 9)), [dt.date(2026, 11, 9), dt.date(2026, 12, 8)]
        )

    def test_a_holiday_moves_the_purchase_to_the_next_day_with_a_price(self):
        payload = chart([(dt.date(2026, 12, 28), 380.0)])  # 24-26 Dec closed
        self.assertEqual(d.opening_price("DEMANT.CO", dt.date(2026, 12, 24), lambda url: payload),
                         (Decimal("380.0000"), dt.date(2026, 12, 28)))

    def test_opening_price_takes_the_first_trading_day_on_or_after_the_date(self):
        payload = chart([(dt.date(2026, 11, 9), 340.0), (dt.date(2026, 11, 10), 351.2), (dt.date(2026, 11, 11), 355.0)])
        self.assertEqual(d.opening_price("DEMANT.CO", dt.date(2026, 11, 10), lambda url: payload),
                         (Decimal("351.2000"), dt.date(2026, 11, 10)))
        self.assertIsNone(d.opening_price("DEMANT.CO", dt.date(2026, 11, 12), lambda url: payload))

    def test_auto_adds_pending_purchase_with_last_approved_amount(self):
        class Conn(FakeConnection):
            def plan(self):
                return {"isDemo": True, "settings": {"purchaseDay": 8,
                                                     "marketSymbol": "DEMANT.CO", "grossMonthlySalary": 52000,
                                                     "contributionPct": 10}}

            def list(self):
                return AutoPurchaseTests.ROWS

        conn = Conn()
        payload = chart([(dt.date(2026, 11, 9), 351.2)])
        added = d.auto_purchases(conn, today=dt.date(2026, 11, 12), fetch=lambda url: payload, log=lambda *_: None)
        self.assertEqual(
            added, [d.Trade(dt.date(2026, 11, 9), "buy", Decimal("25.99374"), Decimal("9129.00"), "DKK", "pending")]
        )

    def test_amount_comes_from_plan_settings_when_a_real_salary_is_set(self):
        buys = [r for r in self.ROWS if r["type"] == "buy"]
        plan = {"settings": {"grossMonthlySalary": 65000, "contributionPct": 15.0673}}
        self.assertEqual(d.monthly_amount(plan, buys)[0], Decimal("9793.75"))
        # example plan or no salary: repeat the last approved purchase
        self.assertEqual(d.monthly_amount({**plan, "isDemo": True}, buys)[0], Decimal("9129.00"))
        self.assertEqual(d.monthly_amount({"settings": {"grossMonthlySalary": 0}}, buys)[0], Decimal("9129.00"))


class SalaryTests(unittest.TestCase):
    def test_salary_month_and_whole_kroner_contribution(self):
        s = d.Salary("2026-06", "60.585", "15.068")
        self.assertEqual(s.valid_from, dt.date(2026, 6, 1))
        self.assertEqual(s.gross_salary, Decimal("60585.00"))
        self.assertEqual(s.contribution_pct, Decimal("15.068"))  # not 15068
        self.assertEqual(s.contribution, Decimal("9129"))
        # reproduces every amount actually paid
        for salary, paid in [(53000, 7986), (56180, 8465), (57585, 8677), (65000, 9794)]:
            self.assertEqual(d.Salary("2025-01", salary, "15.068").contribution, Decimal(paid))
        self.assertEqual(d.Salary(dt.date(2026, 11, 15), 65000, 15).valid_from, dt.date(2026, 11, 1))

    def test_salary_validation(self):
        for args in [("2026-06", 0, 15), ("2026-06", 60000, 0), ("2026-06", 60000, 101), ("June", 60000, 15)]:
            with self.assertRaises(ValueError):
                d.Salary(*args)

    def test_management_sql_upserts_on_month(self):
        class Conn(d.ManagementConnection):
            def __init__(self):
                self.sql = []

            def query(self, sql):
                self.sql.append(sql)
                return []

        conn = Conn()
        conn.set_salary(d.Salary("2026-11", 65000, "15.068"))
        self.assertIn("values (date '2026-11-01', 65000.00, 15.068, 'DKK') on conflict (valid_from)", conn.sql[0])

    def test_auto_uses_the_salary_for_each_month(self):
        rows = AutoPurchaseTests.ROWS
        history = [d.Salary("2025-02", 53000, "15.068"), d.Salary("2026-12", 70000, "15.068")]

        class Conn(FakeConnection):
            def plan(self):
                return {"isDemo": True, "settings": {}}

            def list(self):
                return rows

            def contribution_for(self, date):
                s = max((s for s in history if s.valid_from <= date), key=lambda s: s.valid_from)
                return {"valid_from": str(s.valid_from), "gross_salary": str(s.gross_salary),
                        "contribution_pct": str(s.contribution_pct), "contribution": str(s.contribution),
                        "currency": "DKK"}

        payload = chart([(dt.date(2026, 11, 9), 350.0), (dt.date(2026, 12, 8), 400.0)])
        added = d.auto_purchases(Conn(), today=dt.date(2026, 12, 9), fetch=lambda url: payload, log=lambda *_: None)
        self.assertEqual([(t.date, t.amount) for t in added],
                         [(dt.date(2026, 11, 9), Decimal("7986")), (dt.date(2026, 12, 8), Decimal("10548"))])
        self.assertEqual(added[1].shares, Decimal("26.37000"))
        self.assertTrue(all(t.status == "pending" for t in added))


if __name__ == "__main__":
    unittest.main()
