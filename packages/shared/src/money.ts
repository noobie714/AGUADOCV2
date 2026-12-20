/** Money helpers — always work in integer centavos */

export function pesosToCentavos(pesos: number): number {
  return Math.round(pesos * 100);
}

export function centavosToPesos(centavos: number): number {
  return centavos / 100;
}

export function formatPHP(centavos: number, locale = 'en-PH'): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
  }).format(centavosToPesos(centavos));
}

export function addMoney(...amounts: number[]): number {
  return amounts.reduce((sum, n) => sum + Math.round(n), 0);
}

export function subtractMoney(a: number, b: number): number {
  return Math.round(a) - Math.round(b);
}

export function multiplyMoney(centavos: number, qty: number): number {
  return Math.round(centavos) * Math.round(qty);
}

export function assertNonNegativeMoney(centavos: number, label = 'amount'): void {
  if (!Number.isInteger(centavos) || centavos < 0) {
    throw new Error(`${label} must be a non-negative integer (centavos)`);
  }
}
