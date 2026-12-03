import { describe, expect, it } from "vitest";
import { computeMargin, computeTotals } from "./compute";
import { paymentState } from "./status";
import { addDays, formatDate, isIsoDay, monthLabel, monthRange, resolveMonth, shiftMonth, todayParis } from "./dates";

const line = (q: number, price: number, vat: number, cost: number | null, discount = 0) => ({
  quantity_milli: q,
  unit_price_cents: price,
  discount_bp: discount,
  vat_rate_bp: vat,
  unit_cost_cents: cost,
});

describe("totaux d'un document", () => {
  it("scénario de vérification : 10 × 10 € à 0 % de TVA", () => {
    const totals = computeTotals([line(10000, 1000, 0, 600)]);
    expect(totals).toEqual({
      totalHt: 10000,
      totalVat: 0,
      totalTtc: 10000,
      vatBreakdown: [{ rate_bp: 0, base_cents: 10000, vat_cents: 0 }],
    });
    expect(computeMargin([line(10000, 1000, 0, 600)])).toEqual({
      cost: 6000,
      complete: true,
      margin: 4000,
      rateBp: 4000,
    });
  });

  it("ventile la TVA par taux, arrondie une fois par taux", () => {
    const totals = computeTotals([
      line(1000, 333, 2000, null),
      line(1000, 333, 2000, null),
      line(1000, 1000, 550, null),
    ]);
    // Base 20 % : 6,66 € → TVA 1,332 → 1,33 € (et non 0,67 + 0,67).
    expect(totals.vatBreakdown).toEqual([
      { rate_bp: 550, base_cents: 1000, vat_cents: 55 },
      { rate_bp: 2000, base_cents: 666, vat_cents: 133 },
    ]);
    expect(totals.totalTtc).toBe(1666 + 188);
  });

  it("marge incomplète quand un coût manque (coût nul accepté)", () => {
    const margin = computeMargin([line(1000, 1000, 0, null), line(1000, 500, 0, 0)]);
    expect(margin.complete).toBe(false);
    expect(margin.cost).toBe(0);
    expect(margin.margin).toBe(1500);
    expect(computeMargin([line(1000, 500, 0, 0)]).complete).toBe(true);
  });
});

describe("statut de paiement", () => {
  const base = { total_ttc_cents: 10000, credited_cents: 0, due_date: "2026-01-31" };
  it("impayée, partiellement payée, payée, en retard", () => {
    expect(paymentState({ ...base, paid_cents: 0, balance_cents: 10000 }, "2026-01-20")).toEqual({
      status: "unpaid",
      overdue: false,
    });
    expect(paymentState({ ...base, paid_cents: 3000, balance_cents: 7000 }, "2026-02-05")).toEqual({
      status: "partial",
      overdue: true,
    });
    expect(paymentState({ ...base, paid_cents: 10000, balance_cents: 0 }, "2026-03-01")).toEqual({
      status: "paid",
      overdue: false,
    });
  });

  it("annulée par avoir, trop-perçu", () => {
    expect(
      paymentState({ ...base, credited_cents: 10000, paid_cents: 0, balance_cents: 0 }, "2026-02-01").status,
    ).toBe("credited");
    expect(
      paymentState({ ...base, credited_cents: 2000, paid_cents: 10000, balance_cents: -2000 }, "2026-02-01").status,
    ).toBe("overpaid");
  });
});

describe("dates (fuseau de Paris)", () => {
  it("jour courant à Paris, pas en UTC", () => {
    // 31 décembre 2025, 23 h 30 UTC = 1er janvier 2026, 0 h 30 à Paris.
    expect(todayParis(new Date("2025-12-31T23:30:00Z"))).toBe("2026-01-01");
  });

  it("valide et formate", () => {
    expect(isIsoDay("2026-02-29")).toBe(false);
    expect(isIsoDay("2028-02-29")).toBe(true);
    expect(formatDate("2026-01-15")).toBe("15/01/2026");
    expect(addDays("2026-01-15", 30)).toBe("2026-02-14");
  });

  it("mois", () => {
    expect(monthRange("2026-12")).toEqual({ from: "2026-12-01", to: "2027-01-01" });
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(monthLabel("2026-02")).toBe("février 2026");
    expect(resolveMonth("2026-13", "2026-05-10")).toBe("2026-05");
    expect(resolveMonth("2026-01", "2026-05-10")).toBe("2026-01");
  });
});
