#!/usr/bin/env python3
"""Offline unit tests for scripts/update_portfolio.py."""

from __future__ import annotations

import copy
import datetime as dt
import json
import math
import tempfile
import unittest
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import update_portfolio as up  # noqa: E402

REPO_JSON = Path(__file__).resolve().parent.parent / "src" / "data" / "portfolio.json"


class UpdatePortfolioTests(unittest.TestCase):
    def setUp(self) -> None:
        with REPO_JSON.open("r", encoding="utf-8") as fh:
            self.snapshot = json.load(fh)

    def test_invariants_and_exact_metrics_reference_match(self) -> None:
        up.validate_snapshot_invariants(self.snapshot)
        recomputed = up.compute_metrics_reference(
            self.snapshot["series"], self.snapshot["metrics_reference"]
        )
        self.assertEqual(recomputed, self.snapshot["metrics_reference"])

    def test_anchor_weights_match_hamilton_rounding(self) -> None:
        raw_values = [
            p["virtual_units"] * p["anchor_nav"] for p in self.snapshot["positions"]
        ]
        weights = up.round_position_weights(raw_values)
        self.assertEqual(weights, [p["weight_pct"] for p in self.snapshot["positions"]])
        self.assertAlmostEqual(sum(weights), 100.00, places=2)

    def test_idempotency_before_first_managed_month(self) -> None:
        pending = up.resolve_pending_months(
            self.snapshot, dt.date(2026, 12, 26), "2026-12", None
        )
        self.assertEqual(pending, [])

    def test_starts_at_2026_12_when_jan_2027(self) -> None:
        pending = up.resolve_pending_months(
            self.snapshot, dt.date(2027, 1, 3), "2026-12", None
        )
        self.assertEqual(pending, ["2026-12"])

    def test_rejects_future_or_open_month(self) -> None:
        with self.assertRaises(up.UpdateAbortError):
            up.resolve_pending_months(
                self.snapshot, dt.date(2026, 12, 26), "2026-12", "2026-12"
            )

    def test_happy_path_with_benchmark_fallback_and_2day_tolerance(self) -> None:
        fake: Dict[str, Tuple[List[Tuple[dt.date, float]], Optional[str]]] = {
            "0P0001XF42.F": ([(dt.date(2026, 12, 30), 12.80)], "EUR"),
            "0P0001XF3Z.F": ([(dt.date(2026, 12, 31), 13.25)], "EUR"),
            "0P0001XF40.F": ([(dt.date(2026, 12, 30), 12.70)], "EUR"),
            "VWCE.DE": ([], "EUR"),  # force fallback to VWCE.MI
            "VWCE.MI": ([(dt.date(2026, 12, 29), 171.50)], "EUR"),  # 2 days from 12-31
        }

        updated, summary = up.apply_month_close(
            self.snapshot,
            "2026-12",
            lambda t, m: fake[t],
            updated_at_iso="2027-01-05T07:30:00Z",
        )

        expected_port = round(
            4.99551718 * 12.80 + 3.01359023 * 13.25 + 2.28748778 * 12.70, 3
        )
        expected_bench = round(0.95492992 * 171.50, 3)

        self.assertEqual(summary["benchmark_ticker_used"], "VWCE.MI")
        self.assertEqual(summary["spread_days"], 2)
        self.assertEqual(updated["last_closed_month"], "2026-12")
        self.assertEqual(updated["last_closed_date"], "2026-12-31")
        self.assertEqual(updated["updated_at"], "2027-01-05T07:30:00Z")
        self.assertEqual(updated["series"][-1]["portfolio"], expected_port)
        self.assertEqual(updated["series"][-1]["benchmark"], expected_bench)
        self.assertAlmostEqual(
            sum(p["weight_pct"] for p in updated["positions"]), 100.00, places=2
        )
        for dim in ("asset_class", "region", "currency"):
            self.assertAlmostEqual(
                sum(x["weight_pct"] for x in updated["exposure"][dim]), 100.00, places=2
            )
        # Anchor fields preserved, latest_nav recorded.
        for orig, new in zip(self.snapshot["positions"], updated["positions"]):
            self.assertEqual(new["anchor_nav"], orig["anchor_nav"])
            self.assertEqual(new["anchor_nav_date"], orig["anchor_nav_date"])
            self.assertIn("latest_nav", new)
            self.assertIn("latest_nav_date", new)

        # Idempotent on second run.
        pending_after = up.resolve_pending_months(
            updated, dt.date(2027, 1, 7), "2026-12", None
        )
        self.assertEqual(pending_after, [])

    def test_fail_closed_on_missing_or_stale_or_non_eur_or_invalid_price(self) -> None:
        base_fake: Dict[str, Tuple[List[Tuple[dt.date, float]], Optional[str]]] = {
            "0P0001XF42.F": ([(dt.date(2026, 12, 30), 12.80)], "EUR"),
            "0P0001XF3Z.F": ([(dt.date(2026, 12, 30), 13.25)], "EUR"),
            "0P0001XF40.F": ([(dt.date(2026, 12, 30), 12.70)], "EUR"),
            "VWCE.DE": ([(dt.date(2026, 12, 30), 171.50)], "EUR"),
            "VWCE.MI": ([(dt.date(2026, 12, 30), 171.50)], "EUR"),
        }

        cases = [
            ("non_positive", "0P0001XF42.F", ([(dt.date(2026, 12, 30), 0.0)], "EUR")),
            ("nan_close", "0P0001XF42.F", ([(dt.date(2026, 12, 30), math.nan)], "EUR")),
            ("non_eur", "0P0001XF3Z.F", ([(dt.date(2026, 12, 30), 13.25)], "USD")),
            ("stale_mid_month", "0P0001XF40.F", ([(dt.date(2026, 12, 22), 12.70)], "EUR")),
            ("spread_gt_2_days", "VWCE.DE", ([(dt.date(2026, 12, 28), 171.50)], "EUR")),
        ]
        for label, bad_ticker, bad_val in cases:
            with self.subTest(label=label):
                fake = copy.deepcopy(base_fake)
                fake[bad_ticker] = bad_val
                if label == "spread_gt_2_days":
                    fake["VWCE.MI"] = bad_val
                with self.assertRaises(up.UpdateAbortError):
                    up.apply_month_close(self.snapshot, "2026-12", lambda t, m: fake[t])

    def test_weekend_and_good_friday_month_end_acceptance(self) -> None:
        # 2027-01-31 is Sunday -> last weekday is 2027-01-29 (Fri).
        d, v = up.select_confirmed_month_end_close(
            "VWCE.DE", "2027-01", [(dt.date(2027, 1, 29), 175.0)], "EUR"
        )
        self.assertEqual((d, v), (dt.date(2027, 1, 29), 175.0))

        # 2024-03-31 is Sunday with Good Friday on 2024-03-29 -> Thu 2024-03-28 (lag=1).
        d2, v2 = up.select_confirmed_month_end_close(
            "VWCE.DE", "2024-03", [(dt.date(2024, 3, 28), 112.0)], "EUR"
        )
        self.assertEqual((d2, v2), (dt.date(2024, 3, 28), 112.0))

    def test_privacy_guard_rejects_eur_or_real_shares_keys(self) -> None:
        bad = copy.deepcopy(self.snapshot)
        bad["positions"][0]["amount_eur"] = 12345.67
        with self.assertRaises(up.UpdateAbortError):
            up.validate_snapshot_invariants(bad)

    def test_cli_validate_only_and_no_op_idempotency(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            copy_path = Path(tmp) / "portfolio.json"
            original_bytes = REPO_JSON.read_bytes()
            copy_path.write_bytes(original_bytes)

            rc_val = up.main(["--file", str(copy_path), "--validate-only"])
            self.assertEqual(rc_val, 0)

            rc_noop = up.main(["--file", str(copy_path), "--as-of", "2026-12-26"])
            self.assertEqual(rc_noop, 0)
            self.assertEqual(copy_path.read_bytes(), original_bytes)


if __name__ == "__main__":
    unittest.main()
