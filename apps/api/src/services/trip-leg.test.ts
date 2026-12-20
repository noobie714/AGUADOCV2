import { describe, expect, it } from 'vitest';
import { TRIP_LEGS } from '@aguadoc/shared';

describe('refill trip legs', () => {
  it('follows pickup → to_station → deliver', () => {
    expect(TRIP_LEGS).toEqual(['pickup', 'to_station', 'deliver']);
  });

  it('blocks delivered until final leg conceptually', () => {
    const canDeliver = (leg: string | null, hasRefill: boolean) =>
      !hasRefill || leg === 'deliver';
    expect(canDeliver('pickup', true)).toBe(false);
    expect(canDeliver('to_station', true)).toBe(false);
    expect(canDeliver('deliver', true)).toBe(true);
    expect(canDeliver(null, false)).toBe(true);
  });
});
