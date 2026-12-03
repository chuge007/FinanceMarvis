import { describe, expect, it } from 'vitest';
import { groupedCrossSectionZ } from '../../src/modules/alpha/data';

describe('groupedCrossSectionZ', () => {
  it('无行业标签保持 null，不补 0', () => {
    const out = groupedCrossSectionZ([1, 2, 3], [null, 'A', 'A']);
    expect(out[0]).toBeNull();
  });

  it('同组少于 3 只时全组标缺', () => {
    const out = groupedCrossSectionZ([1, 2, 3], ['A', 'A', 'B']);
    expect(out.every((v) => v == null)).toBe(true);
  });

  it('同组至少 3 只时按组内均值标准化', () => {
    const out = groupedCrossSectionZ([1, 2, 3, 10, 20, 30], ['A', 'A', 'A', 'B', 'B', 'B']);
    expect(out[0]).toBeLessThan(0);
    expect(out[2]).toBeGreaterThan(0);
    expect(out[3]).toBeLessThan(0);
    expect(out[5]).toBeGreaterThan(0);
  });
});
