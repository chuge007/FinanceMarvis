import { describe, expect, it } from 'vitest';
import { concentrationExceeded, concentrationLimit } from '../../src/core/portfolio/risk';

describe('concentration rules', () => {
  it('有目标权重时取 max(目标×1.5, 25%)', () => {
    expect(concentrationLimit({ targetWeight: 10 })).toBe(25);
    expect(concentrationLimit({ targetWeight: 30 })).toBe(45);
    expect(concentrationLimit({ targetWeight: 20 })).toBe(30);
  });

  it('无目标权重时用 25%', () => {
    expect(concentrationLimit({})).toBe(25);
    expect(concentrationLimit({ targetWeight: null })).toBe(25);
    expect(concentrationLimit({ targetWeight: Number.NaN })).toBe(25);
  });

  it('只判断是否超过检查阈值', () => {
    expect(concentrationExceeded(26, 10)).toBe(true);
    expect(concentrationExceeded(24, 10)).toBe(false);
    expect(concentrationExceeded(40, 30)).toBe(false);
    expect(concentrationExceeded(46, 30)).toBe(true);
  });
});
