/**
 * Solutions de RÉFÉRENCE des exercices inventés du catalogue — pour prouver qu'ils sont
 * jouables (`prep-exercises.test.mts`). Jamais servies par l'app.
 */
export const SOLUTIONS: Record<string, string> = {
  "minute-bars": `import pandas as pd


def minute_bars(trades):
    t = trades.sort_values("timestamp", kind="stable").set_index("timestamp")
    g = t.resample("1min")
    bars = pd.DataFrame({
        "open": g["price"].first(),
        "high": g["price"].max(),
        "low": g["price"].min(),
        "close": g["price"].last(),
        "volume": g["quantity"].sum(),
    })
    return bars[g["price"].count() > 0]
`,
  "rolling-vwap": `def rolling_vwap(trades, window):
    t = trades.sort_values("timestamp", kind="stable")
    pq = (t["price"] * t["quantity"]).groupby(t["asset"]).rolling(window, min_periods=1).sum().reset_index(level=0, drop=True)
    q = t["quantity"].groupby(t["asset"]).rolling(window, min_periods=1).sum().reset_index(level=0, drop=True)
    return (pq / q).reindex(trades.index)
`,
  "book-imbalance": `import pandas as pd


def imbalance_share(quotes, threshold):
    total = quotes["bid_size"] + quotes["ask_size"]
    imbalance = (quotes["bid_size"] - quotes["ask_size"]) / total.where(total != 0)
    over = (imbalance.abs() > threshold).astype(float).where(imbalance.notna())
    share = over.groupby(quotes["asset"]).mean()
    return {asset: (round(float(v), 4) if pd.notna(v) else 0.0) for asset, v in share.items()}
`,
  "max-drawdown": `def max_drawdown(equity):
    drawdown = equity / equity.cummax() - 1
    if drawdown.min() >= 0:
        first = equity.index[0]
        return (0.0, first, first)
    trough = drawdown.idxmin()
    return (round(float(drawdown.min()), 4), equity.loc[:trough].idxmax(), trough)
`,
  "average-cost-pnl": `def realized_pnl(fills):
    position, average, pnl = 0.0, 0.0, 0.0
    for side, price, quantity in zip(fills["side"], fills["price"], fills["quantity"]):
        signed = quantity if side == "buy" else -quantity
        if position == 0 or (position > 0) == (signed > 0):
            new = position + signed
            average = (average * abs(position) + price * abs(signed)) / abs(new)
            position = new
            continue
        closing = min(abs(signed), abs(position))
        pnl += closing * ((price - average) if position > 0 else (average - price))
        rest = abs(signed) - closing
        position += closing if position < 0 else -closing
        if rest > 0:
            position = rest if signed > 0 else -rest
            average = price
        elif position == 0:
            average = 0.0
    return round(pnl, 2)
`,
  "inventory-skew": `def quotes(mid, half_spread, inventory, max_inventory, skew):
    centre = mid - skew * half_spread * inventory / max_inventory
    bid = round(centre - half_spread, 4)
    ask = round(centre + half_spread, 4)
    if inventory >= max_inventory:
        bid = None
    if inventory <= -max_inventory:
        ask = None
    return (bid, ask)
`,
  "at-least-one-six": `from fractions import Fraction


def p_at_least_one_six(n):
    return 1 - Fraction(5, 6) ** n
`,
  "bayes-positive-test": `def p_sick_given_positive(prevalence, sensitivity, specificity):
    true_positive = prevalence * sensitivity
    positive = true_positive + (1 - prevalence) * (1 - specificity)
    return true_positive / positive if positive else 0.0
`,
  "expected-max-two-dice": `from fractions import Fraction


def expected_max(faces):
    return sum(Fraction(k * (k * k - (k - 1) * (k - 1)), faces * faces) for k in range(1, faces + 1))
`,
  "three-heads-run": `from fractions import Fraction


def p_three_heads_run(n):
    half = Fraction(1, 2)
    states, done = [Fraction(1), Fraction(0), Fraction(0)], Fraction(0)
    for _ in range(n):
        states, done = [(states[0] + states[1] + states[2]) * half, states[0] * half, states[1] * half], done + states[2] * half
    return done
`,
  "least-squares-line": `def fit_line(x, y):
    xm, ym = x.mean(), y.mean()
    sxx = ((x - xm) ** 2).sum()
    if sxx == 0:
        raise ValueError("x constant")
    b = ((x - xm) * (y - ym)).sum() / sxx
    a = ym - b * xm
    ss_res = ((y - (a + b * x)) ** 2).sum()
    ss_tot = ((y - ym) ** 2).sum()
    r2 = 1.0 - ss_res / ss_tot if ss_tot else 1.0
    return (round(float(a), 4), round(float(b), 4), round(float(r2), 4))
`,
  "walk-forward": `def walk_forward(n, train_start, step):
    folds, end = [], train_start
    while end + step <= n:
        folds.append((list(range(end)), list(range(end, end + step))))
        end += step
    return folds
`,
};
