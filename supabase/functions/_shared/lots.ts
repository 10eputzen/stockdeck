// Kaufposten nach FIFO: der Steuerreport (fifo.ts) und die Positionsrechnung je Depot (positions.ts) nutzen dieselbe Entnahme.

export type Lot = { date: string; quantity: number; cost_eur: number; transfer_cost: boolean };

const EPS = 1e-6;

/** Posten nach FIFO entnehmen; liefert die entnommenen Teile und den ungedeckten Rest. */
export function takeLots(list: Lot[], qty: number): { out: Lot[]; rest: number } {
  const out: Lot[] = [];
  let rest = qty;
  while (rest > EPS && list.length) {
    const lot = list[0];
    if (lot.quantity <= rest + EPS) {
      out.push(lot);
      rest -= lot.quantity;
      list.shift();
    } else {
      const share = rest / lot.quantity;
      out.push({ ...lot, quantity: rest, cost_eur: lot.cost_eur * share });
      lot.cost_eur -= lot.cost_eur * share;
      lot.quantity -= rest;
      rest = 0;
    }
  }
  return { out, rest: Math.max(0, rest) };
}
