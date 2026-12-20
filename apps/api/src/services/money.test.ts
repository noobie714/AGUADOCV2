import { describe, expect, it } from 'vitest';
import { addMoney, formatPHP, multiplyMoney, pesosToCentavos, subtractMoney } from '@aguadoc/shared';

describe('money helpers', () => {
  it('converts pesos without float drift', () => {
    expect(pesosToCentavos(25.5)).toBe(2550);
    expect(pesosToCentavos(0.1 + 0.2)).toBe(30);
  });

  it('adds and multiplies in centavos', () => {
    expect(addMoney(2500, 2000)).toBe(4500);
    expect(multiplyMoney(2500, 3)).toBe(7500);
    expect(subtractMoney(45000, 2500)).toBe(42500);
  });

  it('formats PHP', () => {
    expect(formatPHP(2500)).toContain('25.00');
  });
});
