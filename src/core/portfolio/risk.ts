/**
 * 集中度规则：与 E8 检查项保持同一口径。
 *
 * 有目标权重时用 max(目标×1.5, 25%)，没有目标权重时用 25%。
 * 该函数只回答“是否超过检查阈值”，不生成减仓建议。
 */
export function concentrationLimit(input: { targetWeight?: number | null }): number {
  const target = Number(input.targetWeight);
  return Number.isFinite(target) && target > 0 ? Math.max(target * 1.5, 25) : 25;
}

export function concentrationExceeded(weight: number, targetWeight?: number | null): boolean {
  return Number.isFinite(weight) && weight > concentrationLimit({ targetWeight });
}
