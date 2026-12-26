#!/usr/bin/env python3
"""Idempotent, fail-closed monthly portfolio updater using yfinance.

Appends closed monthly index points (starting from 2026-12) to
src/data/portfolio.json using the immutable `continuation` anchor:

    portfolio = sum(p.virtual_units * NAV_p(t))
    benchmark = continuation.benchmark_virtual_units * CLOSE_bench(t)

Guarantees:
- Never writes partial data: aborts with non-zero exit code if any fund or
  benchmark lacks a confirmed, finite, positive EUR month-end close or if the
  calendar spread across market/NAV dates exceeds ±2 days.
- Never overwrites `anchor_nav` / `anchor_nav_date` (records `latest_nav` /
  `latest_nav_date` instead).
- Recalculates `positions[].weight_pct` and `exposure.*` using largest-remainder
  rounding so every group sums to exactly 100.00.
- Recalculates `metrics_reference` (all, 3y, 1y), `last_closed_month`,
  `last_closed_date`, and `updated_at`.
- Writes atomically via temp file + os.replace and enforces a privacy key guard.
"""

from __future__ import annotations

import argparse
import calendar
import copy
import datetime as dt
import json
import math
import os
import random
import re
import sys
import tempfile
import time
from pathlib import Path
from typing import Callable, Dict, List, Optional, Tuple

MONTH_RE = re.compile(r"^(\d{4})-(\d{2})$")

# Hard privacy guard: never allow real EUR values or real unit counts in JSON.
FORBIDDEN_KEYS = {
    "amount_eur",
    "eur_amount",
    "eur_value",
    "value_eur",
    "market_value",
    "total_value",
    "total_eur",
    "invested_eur",
    "pnl_eur",
    "shares",
    "real_units",
    "units_real",
    "participaciones",
    "cost_basis",
}

MAX_CROSS_TICKER_SPREAD_DAYS = 2


class UpdateAbortError(RuntimeError):
    """Raised on any fail-closed validation or fetch error."""


def parse_month(month_str: str) -> Tuple[int, int]:
    match = MONTH_RE.match(month_str.strip())
    if not match:
        raise UpdateAbortError(f"Invalid YYYY-MM month format: {month_str!r}")
    year, month = int(match.group(1)), int(match.group(2))
    if not (1 <= month <= 12):
        raise UpdateAbortError(f"Month out of range: {month_str!r}")
    return year, month


def format_month(year: int, month: int) -> str:
    return f"{year:04d}-{month:02d}"


def shift_month(month_str: str, delta: int) -> str:
    year, month = parse_month(month_str)
    total = year * 12 + (month - 1) + delta
    new_year, new_month0 = divmod(total, 12)
    return format_month(new_year, new_month0 + 1)


def previous_closed_month(today: dt.date) -> str:
    first_of_this = dt.date(today.year, today.month, 1)
    last_of_prev = first_of_this - dt.timedelta(days=1)
    return format_month(last_of_prev.year, last_of_prev.month)


def month_end_date(month_str: str) -> dt.date:
    year, month = parse_month(month_str)
    last_day = calendar.monthrange(year, month)[1]
    return dt.date(year, month, last_day)


def last_weekday_on_or_before(day: dt.date) -> dt.date:
    cur = day
    while cur.weekday() >= 5:  # Sat=5, Sun=6
        cur -= dt.timedelta(days=1)
    return cur


def max_eom_lag_days(last_bday: dt.date) -> int:
    # Allow up to 2 calendar days before last weekday (covers Dec 30 closes when
    # Dec 31 is Tue-Fri and Good Friday / bank holiday month-ends). When Dec 31
    # falls on Monday, the last European session is Friday Dec 28 (lag = 3).
    if last_bday.month == 12 and last_bday.weekday() == 0:
        return 3
    return 2


def months_range_inclusive(start_month: str, end_month: str) -> List[str]:
    result: List[str] = []
    cur = start_month
    while cur <= end_month:
        result.append(cur)
        cur = shift_month(cur, 1)
    return result


def round_weights_to_100(items: List[Tuple[str, float]]) -> Dict[str, float]:
    """Largest-remainder (Hamilton) rounding to 2 decimals summing to 100.00."""
    if not items:
        raise UpdateAbortError("Cannot normalize empty weight list.")
    total = sum(val for _, val in items)
    if not math.isfinite(total) or total <= 0:
        raise UpdateAbortError(f"Non-positive total value for weight normalization: {total}")

    scaled = []
    for idx, (key, val) in enumerate(items):
        if not math.isfinite(val) or val < 0:
            raise UpdateAbortError(f"Invalid weight component for {key!r}: {val}")
        exact_bp = (val / total) * 10000.0
        floor_bp = math.floor(exact_bp)
        rem = exact_bp - floor_bp
        scaled.append((idx, key, floor_bp, rem))

    deficit = 10000 - sum(x[2] for x in scaled)
    order = sorted(scaled, key=lambda x: (-x[3], x[0]))
    bumps = {x[0]: (1 if rank < deficit else 0) for rank, x in enumerate(order)}

    return {key: round((floor_bp + bumps[idx]) / 100.0, 2) for idx, key, floor_bp, _ in scaled}


def round_position_weights(values: List[float]) -> List[float]:
    if not values:
        raise UpdateAbortError("No positions to weight.")
    total = sum(values)
    if not math.isfinite(total) or total <= 0:
        raise UpdateAbortError(f"Invalid portfolio total value: {total}")

    scaled = []
    for idx, val in enumerate(values):
        if not math.isfinite(val) or val <= 0:
            raise UpdateAbortError(f"Invalid position value at index {idx}: {val}")
        exact_bp = (val / total) * 10000.0
        floor_bp = math.floor(exact_bp)
        rem = exact_bp - floor_bp
        scaled.append((idx, floor_bp, rem))

    deficit = 10000 - sum(x[1] for x in scaled)
    order = sorted(scaled, key=lambda x: (-x[2], x[0]))
    bumps = {x[0]: (1 if rank < deficit else 0) for rank, x in enumerate(order)}

    return [round((floor_bp + bumps[idx]) / 100.0, 2) for idx, floor_bp, _ in scaled]


def compute_exposure(positions: List[dict], raw_values: List[float]) -> dict:
    exposure: dict = {}
    for dim in ("asset_class", "region", "currency"):
        totals: Dict[str, float] = {}
        first_seen: Dict[str, int] = {}
        for idx, (pos, val) in enumerate(zip(positions, raw_values)):
            label = str(pos.get(dim) or "").strip()
            if not label:
                raise UpdateAbortError(f"Position {pos.get('isin')!r} missing {dim!r}.")
            if label not in first_seen:
                first_seen[label] = idx
            totals[label] = totals.get(label, 0.0) + val

        ordered = sorted(totals.items(), key=lambda kv: (-kv[1], first_seen[kv[0]]))
        rounded = round_weights_to_100(ordered)
        exposure[dim] = [{"label": label, "weight_pct": rounded[label]} for label, _ in ordered]
    return exposure


def compute_series_metrics(
    points: List[dict],
    key: str,
    annualization_factor: int = 12,
    risk_free_rate_pct: float = 0.0,
) -> dict:
    if len(points) < 2:
        raise UpdateAbortError(f"Need at least 2 points to compute metrics for {key!r}.")

    vals = [float(p[key]) for p in points]
    if any((not math.isfinite(v) or v <= 0) for v in vals):
        raise UpdateAbortError(f"Series {key!r} contains non-finite or non-positive values.")

    rets = [vals[i] / vals[i - 1] - 1.0 for i in range(1, len(vals))]
    n = len(rets)
    rf_monthly = (risk_free_rate_pct / 100.0) / annualization_factor
    excess = [r - rf_monthly for r in rets]
    mean_excess = sum(excess) / n
    variance = sum((r - mean_excess) ** 2 for r in excess) / (n - 1) if n > 1 else 0.0
    std = math.sqrt(variance)

    vol_pct = std * math.sqrt(annualization_factor) * 100.0
    sharpe = (mean_excess / std) * math.sqrt(annualization_factor) if std > 0 else 0.0

    pos_sum = sum(r for r in rets if r > 0)
    neg_sum = abs(sum(r for r in rets if r < 0))
    profit_factor = round(pos_sum / neg_sum, 2) if neg_sum > 0 else None
    pos_months_pct = (sum(1 for r in rets if r > 0) / n) * 100.0
    cum_ret_pct = (vals[-1] / vals[0] - 1.0) * 100.0

    peak = vals[0]
    max_dd_pct = 0.0
    for v in vals:
        if v > peak:
            peak = v
        dd = (v / peak - 1.0) * 100.0
        if dd < max_dd_pct:
            max_dd_pct = dd

    return {
        "months": n,
        "start_date": points[0]["date"],
        "end_date": points[-1]["date"],
        "cumulative_return_pct": round(cum_ret_pct, 2),
        "max_drawdown_pct": round(max_dd_pct, 2),
        "annual_volatility_pct": round(vol_pct, 2),
        "sharpe_annualized": round(sharpe, 2),
        "profit_factor": profit_factor,
        "positive_months_pct": round(pos_months_pct, 1),
    }


def compute_metrics_reference(series: List[dict], existing_ref: dict) -> dict:
    ann = int(existing_ref.get("annualization_factor", 12))
    rf = float(existing_ref.get("risk_free_rate_pct", 0.0))

    windows = {
        "all": series,
        "3y": series[-37:] if len(series) >= 37 else series,
        "1y": series[-13:] if len(series) >= 13 else series,
    }
    out = {
        "risk_free_rate_pct": rf,
        "annualization_factor": ann,
    }
    for name, slice_pts in windows.items():
        out[name] = {
            "portfolio": compute_series_metrics(slice_pts, "portfolio", ann, rf),
            "benchmark": compute_series_metrics(slice_pts, "benchmark", ann, rf),
        }
    return out


def check_no_forbidden_keys(obj, path: str = "$") -> None:
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k.lower() in FORBIDDEN_KEYS:
                raise UpdateAbortError(f"Privacy guard triggered: forbidden key {k!r} at {path}")
            check_no_forbidden_keys(v, f"{path}.{k}")
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            check_no_forbidden_keys(item, f"{path}[{i}]")


def validate_snapshot_invariants(data: dict) -> None:
    check_no_forbidden_keys(data)

    positions = data.get("positions")
    if not isinstance(positions, list) or not positions:
        raise UpdateAbortError("Snapshot missing non-empty positions[].")

    pos_sum = round(sum(float(p["weight_pct"]) for p in positions), 2)
    if abs(pos_sum - 100.00) > 1e-6:
        raise UpdateAbortError(f"positions[].weight_pct must sum to 100.00, got {pos_sum:.2f}")

    exposure = data.get("exposure") or {}
    for dim in ("asset_class", "region", "currency"):
        items = exposure.get(dim)
        if not isinstance(items, list) or not items:
            raise UpdateAbortError(f"exposure.{dim} must be a non-empty list.")
        dim_sum = round(sum(float(x["weight_pct"]) for x in items), 2)
        if abs(dim_sum - 100.00) > 1e-6:
            raise UpdateAbortError(f"exposure.{dim} must sum to 100.00, got {dim_sum:.2f}")

    series = data.get("series")
    if not isinstance(series, list) or len(series) < 2:
        raise UpdateAbortError("series[] must contain at least 2 points.")

    prev_month = ""
    prev_date = ""
    for p in series:
        m = str(p["month"])
        d = str(p["date"])
        parse_month(m)
        dt.date.fromisoformat(d)
        if m <= prev_month:
            raise UpdateAbortError(f"series[] months not strictly ascending: {prev_month} -> {m}")
        if d <= prev_date:
            raise UpdateAbortError(f"series[] dates not strictly ascending: {prev_date} -> {d}")
        for key in ("portfolio", "benchmark"):
            val = float(p[key])
            if not math.isfinite(val) or val <= 0:
                raise UpdateAbortError(f"Invalid series {key} at {m}: {val}")
        prev_month, prev_date = m, d

    if data.get("last_closed_month") != series[-1]["month"]:
        raise UpdateAbortError("last_closed_month does not match last entry in series[].")
    if data.get("last_closed_date") != series[-1]["date"]:
        raise UpdateAbortError("last_closed_date does not match last entry in series[].")


def select_confirmed_month_end_close(
    ticker: str,
    month_str: str,
    bars: List[Tuple[dt.date, float]],
    currency: Optional[str],
) -> Tuple[dt.date, float]:
    """Validate EUR currency and return the confirmed month-end close."""
    if (currency or "").upper() != "EUR":
        raise UpdateAbortError(
            f"{ticker}: expected currency EUR, got {currency!r} (fail-closed)."
        )

    year, month = parse_month(month_str)
    eom = month_end_date(month_str)
    last_bday = last_weekday_on_or_before(eom)
    max_lag = max_eom_lag_days(last_bday)

    in_month: List[Tuple[dt.date, float]] = []
    for bar_date, close in bars:
        if bar_date.year != year or bar_date.month != month or bar_date > eom:
            continue
        if not isinstance(close, (int, float)) or not math.isfinite(close) or close <= 0:
            raise UpdateAbortError(
                f"{ticker}: invalid close value {close!r} on {bar_date.isoformat()}."
            )
        in_month.append((bar_date, float(close)))

    if not in_month:
        raise UpdateAbortError(
            f"{ticker}: no valid positive closes found inside {month_str} (<= {eom.isoformat()})."
        )

    in_month.sort(key=lambda item: item[0])
    latest_date, latest_close = in_month[-1]
    lag = (last_bday - latest_date).days
    if lag > max_lag:
        raise UpdateAbortError(
            f"{ticker}: latest bar {latest_date.isoformat()} is {lag} days before expected "
            f"month-end weekday {last_bday.isoformat()} (max allowed {max_lag}). "
            f"Month {month_str} not yet confirmed."
        )
    return latest_date, latest_close


def fetch_yfinance_bars_eur(
    ticker_symbol: str,
    month_str: str,
    max_attempts: int = 3,
    base_delay_s: float = 2.0,
) -> Tuple[List[Tuple[dt.date, float]], Optional[str]]:
    """Fetch daily closes via yfinance with exponential backoff retries."""
    import yfinance as yf  # Lazy import so offline tests/validation run with stdlib only.

    eom = month_end_date(month_str)
    start_date = eom - dt.timedelta(days=20)
    end_exclusive = eom + dt.timedelta(days=5)

    last_err: Optional[Exception] = None
    for attempt in range(1, max_attempts + 1):
        try:
            ticker = yf.Ticker(ticker_symbol)
            currency: Optional[str] = None
            try:
                fi = ticker.fast_info
                if fi is not None:
                    raw_ccy = fi.get("currency") if hasattr(fi, "get") else getattr(fi, "currency", None)
                    if raw_ccy:
                        currency = str(raw_ccy).upper()
            except Exception:
                currency = None

            if not currency:
                try:
                    info = ticker.info or {}
                    raw_ccy = info.get("currency")
                    if raw_ccy:
                        currency = str(raw_ccy).upper()
                except Exception:
                    currency = None

            df = ticker.history(
                start=start_date.isoformat(),
                end=end_exclusive.isoformat(),
                interval="1d",
                auto_adjust=False,
                actions=False,
            )
            if df is None or df.empty:
                raise UpdateAbortError(f"{ticker_symbol}: yfinance returned empty dataframe.")

            close_col = None
            if "Close" in df.columns:
                close_col = df["Close"]
            elif hasattr(df.columns, "get_level_values"):
                # Handle unexpected MultiIndex columns from newer yfinance versions.
                if "Close" in df.columns.get_level_values(0):
                    sub = df["Close"]
                    close_col = sub.iloc[:, 0] if hasattr(sub, "iloc") and getattr(sub, "ndim", 1) > 1 else sub

            if close_col is None:
                raise UpdateAbortError(f"{ticker_symbol}: 'Close' column missing in yfinance data.")

            bars: List[Tuple[dt.date, float]] = []
            for idx_ts, raw_val in close_col.items():
                bar_date = idx_ts.date() if hasattr(idx_ts, "date") else dt.date.fromisoformat(str(idx_ts)[:10])
                try:
                    val = float(raw_val)
                except (TypeError, ValueError):
                    raise UpdateAbortError(
                        f"{ticker_symbol}: non-numeric close {raw_val!r} on {bar_date.isoformat()}."
                    )
                if math.isnan(val):
                    continue
                if not math.isfinite(val) or val <= 0:
                    raise UpdateAbortError(
                        f"{ticker_symbol}: invalid close {val!r} on {bar_date.isoformat()}."
                    )
                bars.append((bar_date, val))

            return bars, currency
        except UpdateAbortError as exc:
            last_err = exc
        except Exception as exc:  # noqa: BLE001 — network/Yahoo errors retried with backoff
            last_err = exc

        if attempt < max_attempts:
            delay = base_delay_s * (2 ** (attempt - 1)) + random.uniform(0.0, 0.5)
            print(
                f"[retry {attempt}/{max_attempts}] {ticker_symbol} failed ({last_err}); "
                f"waiting {delay:.1f}s...",
                file=sys.stderr,
            )
            time.sleep(delay)

    raise UpdateAbortError(f"{ticker_symbol}: failed after {max_attempts} attempts: {last_err}")


FetchFn = Callable[[str, str], Tuple[List[Tuple[dt.date, float]], Optional[str]]]


def apply_month_close(
    data: dict,
    month_str: str,
    fetch_fn: FetchFn,
    updated_at_iso: Optional[str] = None,
) -> Tuple[dict, dict]:
    """Return (updated_snapshot, summary_log) for a single closed month.

    Does NOT mutate the input `data` dict. Raises UpdateAbortError on any failure.
    """
    existing_months = {p["month"] for p in data["series"]}
    if month_str in existing_months:
        raise UpdateAbortError(f"Month {month_str} already exists in series[].")

    expected_next = shift_month(data["series"][-1]["month"], 1)
    if month_str != expected_next:
        raise UpdateAbortError(
            f"Cannot append {month_str}: expected sequential next month {expected_next} "
            f"(last closed is {data['series'][-1]['month']})."
        )

    positions = data["positions"]
    fund_results: List[Tuple[str, dt.date, float]] = []
    for pos in positions:
        ticker = str(pos.get("ticker_yahoo") or "").strip()
        if not ticker:
            raise UpdateAbortError(f"Position {pos.get('isin')!r} missing ticker_yahoo.")
        bars, ccy = fetch_fn(ticker, month_str)
        close_date, close_val = select_confirmed_month_end_close(ticker, month_str, bars, ccy)
        fund_results.append((ticker, close_date, close_val))

    benchmark = data["benchmark"]
    bench_candidates = [str(benchmark.get("ticker") or "").strip()]
    fallback = str(benchmark.get("fallback_ticker") or "").strip()
    if fallback and fallback not in bench_candidates:
        bench_candidates.append(fallback)
    bench_candidates = [t for t in bench_candidates if t]
    if not bench_candidates:
        raise UpdateAbortError("benchmark.ticker is missing.")

    bench_ticker_used: Optional[str] = None
    bench_date: Optional[dt.date] = None
    bench_close: Optional[float] = None
    bench_errors: List[str] = []
    for cand in bench_candidates:
        try:
            bars, ccy = fetch_fn(cand, month_str)
            b_date, b_close = select_confirmed_month_end_close(cand, month_str, bars, ccy)
            bench_ticker_used = cand
            bench_date = b_date
            bench_close = b_close
            break
        except UpdateAbortError as exc:
            bench_errors.append(f"{cand}: {exc}")
            print(f"[benchmark fallback] {cand} unavailable: {exc}", file=sys.stderr)

    if bench_ticker_used is None or bench_date is None or bench_close is None:
        raise UpdateAbortError(
            "All benchmark tickers failed for "
            f"{month_str}: {'; '.join(bench_errors)}"
        )

    all_dates = [r[1] for r in fund_results] + [bench_date]
    min_date, max_date = min(all_dates), max(all_dates)
    spread_days = (max_date - min_date).days
    if spread_days > MAX_CROSS_TICKER_SPREAD_DAYS:
        detail = ", ".join(
            [f"{t}={d.isoformat()}" for t, d, _ in fund_results]
            + [f"{bench_ticker_used}={bench_date.isoformat()}"]
        )
        raise UpdateAbortError(
            f"Date spread across funds and benchmark is {spread_days} calendar days "
            f"(max allowed {MAX_CROSS_TICKER_SPREAD_DAYS}): {detail}"
        )

    point_date = max_date.isoformat()
    if point_date <= data["series"][-1]["date"]:
        raise UpdateAbortError(
            f"Computed close date {point_date} does not advance past {data['series'][-1]['date']}."
        )

    continuation = data["continuation"]
    bench_vunits = float(continuation["benchmark_virtual_units"])
    if not math.isfinite(bench_vunits) or bench_vunits <= 0:
        raise UpdateAbortError(f"Invalid continuation.benchmark_virtual_units: {bench_vunits}")

    raw_values: List[float] = []
    for pos, (_, _, nav) in zip(positions, fund_results):
        vunits = float(pos["virtual_units"])
        if not math.isfinite(vunits) or vunits <= 0:
            raise UpdateAbortError(f"Invalid virtual_units for {pos.get('isin')!r}: {vunits}")
        raw_values.append(vunits * nav)

    portfolio_index = round(sum(raw_values), 3)
    benchmark_index = round(bench_vunits * bench_close, 3)
    if not (math.isfinite(portfolio_index) and portfolio_index > 0):
        raise UpdateAbortError(f"Computed invalid portfolio_index: {portfolio_index}")
    if not (math.isfinite(benchmark_index) and benchmark_index > 0):
        raise UpdateAbortError(f"Computed invalid benchmark_index: {benchmark_index}")

    updated = copy.deepcopy(data)
    new_weights = round_position_weights(raw_values)
    for pos, weight, (_, nav_date, nav_val) in zip(updated["positions"], new_weights, fund_results):
        pos["weight_pct"] = weight
        # Preserve anchor_nav and anchor_nav_date for full traceability.
        pos["latest_nav"] = round(nav_val, 6)
        pos["latest_nav_date"] = nav_date.isoformat()

    updated["exposure"] = compute_exposure(updated["positions"], raw_values)
    updated["series"].append(
        {
            "month": month_str,
            "date": point_date,
            "portfolio": portfolio_index,
            "benchmark": benchmark_index,
        }
    )
    updated["last_closed_month"] = month_str
    updated["last_closed_date"] = point_date
    updated["updated_at"] = updated_at_iso or dt.datetime.now(dt.timezone.utc).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )
    updated["metrics_reference"] = compute_metrics_reference(
        updated["series"], updated.get("metrics_reference", {})
    )

    validate_snapshot_invariants(updated)

    summary = {
        "month": month_str,
        "date": point_date,
        "portfolio": portfolio_index,
        "benchmark": benchmark_index,
        "benchmark_ticker_used": bench_ticker_used,
        "benchmark_date": bench_date.isoformat(),
        "benchmark_close": round(bench_close, 6),
        "fund_dates": {t: d.isoformat() for t, d, _ in fund_results},
        "spread_days": spread_days,
    }
    return updated, summary


def atomic_write_json(path: Path, data: dict) -> None:
    text = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=str(path.parent), prefix=".portfolio.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(text)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def write_github_output(kv: Dict[str, str]) -> None:
    out_path = os.environ.get("GITHUB_OUTPUT")
    if not out_path:
        return
    with open(out_path, "a", encoding="utf-8", newline="\n") as fh:
        for k, v in kv.items():
            fh.write(f"{k}={v}\n")


def resolve_pending_months(
    data: dict,
    today: dt.date,
    first_managed_month: str,
    requested_month: Optional[str],
) -> List[str]:
    latest_closed = previous_closed_month(today)
    existing = {p["month"] for p in data["series"]}
    last_in_file = data["series"][-1]["month"]

    if requested_month:
        parse_month(requested_month)
        if requested_month > latest_closed:
            raise UpdateAbortError(
                f"Requested month {requested_month} is not closed yet "
                f"(latest closed month as of {today.isoformat()} is {latest_closed})."
            )
        if requested_month in existing:
            return []
        if requested_month < first_managed_month:
            raise UpdateAbortError(
                f"Requested month {requested_month} is before first managed month {first_managed_month}."
            )
        return [requested_month]

    if latest_closed < first_managed_month:
        return []

    start_month = max(first_managed_month, shift_month(last_in_file, 1))
    if start_month > latest_closed:
        return []

    return [m for m in months_range_inclusive(start_month, latest_closed) if m not in existing]


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Update monthly public portfolio JSON via yfinance.")
    parser.add_argument("--file", default="src/data/portfolio.json", help="Path to portfolio JSON.")
    parser.add_argument("--target-month", default="", help="Optional YYYY-MM target month.")
    parser.add_argument("--as-of", default="", help="Optional YYYY-MM-DD override for UTC today.")
    parser.add_argument("--first-managed-month", default="2026-12", help="First month managed by updater.")
    parser.add_argument("--dry-run", action="store_true", help="Compute and print without writing file.")
    parser.add_argument("--validate-only", action="store_true", help="Validate JSON invariants and exit.")
    args = parser.parse_args(argv)

    target_path = Path(args.file)
    if not target_path.exists():
        print(f"ERROR: portfolio JSON not found: {target_path}", file=sys.stderr)
        return 1

    with target_path.open("r", encoding="utf-8") as fh:
        data = json.load(fh)

    try:
        validate_snapshot_invariants(data)
    except UpdateAbortError as exc:
        print(f"ERROR: initial JSON validation failed: {exc}", file=sys.stderr)
        return 1

    if args.validate_only:
        recomputed = compute_metrics_reference(data["series"], data.get("metrics_reference", {}))
        if recomputed != data.get("metrics_reference"):
            print("ERROR: metrics_reference mismatch!", file=sys.stderr)
            print(json.dumps({"expected": recomputed, "actual": data.get("metrics_reference")}, indent=2), file=sys.stderr)
            return 1
        print(
            f"OK: {target_path} passed invariant checks and exact metrics_reference match "
            f"(last_closed_month={data['last_closed_month']}, points={len(data['series'])})."
        )
        return 0

    today = (
        dt.date.fromisoformat(args.as_of)
        if args.as_of
        else dt.datetime.now(dt.timezone.utc).date()
    )
    requested = args.target_month.strip() or None

    try:
        pending = resolve_pending_months(data, today, args.first_managed_month, requested)
    except UpdateAbortError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        write_github_output({"updated": "false"})
        return 1

    if not pending:
        latest_closed = previous_closed_month(today)
        print(
            f"No update needed (as_of={today.isoformat()}, latest_closed={latest_closed}, "
            f"file_last_closed={data['last_closed_month']}, first_managed={args.first_managed_month})."
        )
        write_github_output({"updated": "false", "month": data["last_closed_month"]})
        return 0

    current = data
    summaries: List[dict] = []
    for month_str in pending:
        print(f"Processing closed month {month_str}...")
        try:
            current, summary = apply_month_close(current, month_str, fetch_yfinance_bars_eur)
            summaries.append(summary)
        except UpdateAbortError as exc:
            print(f"ABORT (fail-closed, JSON untouched): {exc}", file=sys.stderr)
            write_github_output({"updated": "false"})
            return 1

    if args.dry_run:
        print("DRY RUN — would append:", json.dumps(summaries, indent=2))
        print("DRY RUN — updated weights:", json.dumps(
            [{"isin": p["isin"], "weight_pct": p["weight_pct"], "latest_nav": p["latest_nav"], "latest_nav_date": p["latest_nav_date"]} for p in current["positions"]],
            indent=2,
        ))
        write_github_output({"updated": "false", "month": summaries[-1]["month"]})
        return 0

    atomic_write_json(target_path, current)
    print("UPDATED:", json.dumps(summaries, indent=2))
    write_github_output({"updated": "true", "month": summaries[-1]["month"]})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
