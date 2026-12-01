"""Daily spin "+$1 limit" slice: Monte Carlo check of the pacing in 20261202110000_daily_spin_limit.sql.

A port of app_private.dsl_view's chance, run hour by hour for many borrowers who spin EVERY day (the worst case:
the most spins anyone can get), plus the early extra spin on every 5th day. Only spin wins use the allowance here
(in real life steps, quests and lucky tries use it too, which only lowers the spin's chance).

  python3 scripts/sim/daily_spin_limit_sim.py            # 10,000 people per tier, 60 days

Checks: nobody gets more than WEEK_CAP in any 7 days or more than the tier's number in any 30 days.
"""

import math
import random
import sys

BUDGET = {2: 3, 3: 5, 4: 10, 5: 10}  # the tier's 30-day number, $
WEEK_CAP = 2
MAX_CHANCE = 0.35
MIN_DAYS = 10
DAYS = 60
PEOPLE = int(sys.argv[1]) if len(sys.argv) > 1 else 10_000


def chance(budget, wins, now):
    """dsl_view: wins = list of win times (days, float)."""
    recent = [w for w in wins if w > now - 30]
    left = math.floor(budget - len(recent))
    if left < 1:
        return 0.0
    if sum(1 for w in wins if w > now - 7) + 1 > WEEK_CAP:
        return 0.0
    days_left = 30 if not recent else min(max(math.ceil(min(recent) + 30 + 1 / 86400 - now), 0), 30)
    return min(MAX_CHANCE, left / max(days_left, MIN_DAYS))


def person(budget, rng):
    wins = []
    for day in range(DAYS):
        spins = [day + rng.uniform(0.3, 0.9)]
        if day % 5 == 4:
            spins.append(spins[0] + 0.05)  # the early extra spin, same day
        for t in spins:
            if rng.random() < chance(budget, wins, t):
                wins.append(t)
    return wins


def window_max(wins, length):
    return max((sum(1 for w in wins if s <= w < s + length) for s in [0.0] + wins), default=0)


def pct(xs, p):
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(p * len(xs)))]


def main():
    rng = random.Random(20261201)
    print(f"{PEOPLE:,} people per tier, {DAYS} days, a spin every day (+ an extra every 5th day)\n")
    print("tier  $/30d  first30 avg  p95  max | any 7 days: avg  max | any 30 days max | weeks over $2 | months over")
    bad = 0
    for tier, budget in BUDGET.items():
        first30, week_max, month_max, over_w, over_m = [], [], [], 0, 0
        for _ in range(PEOPLE):
            w = person(budget, rng)
            first30.append(sum(1 for x in w if x < 30))
            wm, mm = window_max(w, 7), window_max(w, 30)
            week_max.append(wm)
            month_max.append(mm)
            over_w += wm > WEEK_CAP
            over_m += mm > budget
        bad += over_w + over_m
        print(f"  {tier}    ${budget:<3}   ${sum(first30) / PEOPLE:5.2f}    ${pct(first30, .95)}   ${max(first30)}  |"
              f"        ${sum(week_max) / PEOPLE:4.2f}  ${max(week_max)}  |        ${max(month_max)}        |"
              f"      {over_w}       |     {over_m}")
    print("\nOK: nobody over $2 in a week or over their monthly number" if bad == 0 else f"\nFAIL: {bad} breaches")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
