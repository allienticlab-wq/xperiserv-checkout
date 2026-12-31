import React from 'react';
import { TrendingUp, TrendingDown, Minus, Sparkles } from 'lucide-react';

export interface GrowthComputation {
  percent: number | null;
  direction: 'up' | 'down' | 'flat' | 'new' | 'none';
  label: string;
}

export function computePeriodGrowth(currentValue: number, previousValue: number): GrowthComputation {
  const curr = Number.isFinite(currentValue) ? currentValue : 0;
  const prev = Number.isFinite(previousValue) ? previousValue : 0;

  if (curr === 0 && prev === 0) {
    return { percent: 0, direction: 'none', label: '0.0%' };
  }
  if (prev === 0 && curr > 0) {
    return { percent: null, direction: 'new', label: 'New' };
  }
  if (prev < 0 && curr === 0) {
    return { percent: 0, direction: 'flat', label: '0.0%' };
  }

  const raw = ((curr - prev) / Math.abs(prev)) * 100;
  const rounded = Math.round(raw * 10) / 10;

  if (rounded > 0) {
    return { percent: rounded, direction: 'up', label: `+${rounded.toFixed(1)}%` };
  }
  if (rounded < 0) {
    return { percent: rounded, direction: 'down', label: `${rounded.toFixed(1)}%` };
  }
  return { percent: 0, direction: 'flat', label: '0.0%' };
}

export function computePointDelta(currentPct: number, previousPct: number): GrowthComputation {
  const curr = Number.isFinite(currentPct) ? currentPct : 0;
  const prev = Number.isFinite(previousPct) ? previousPct : 0;
  const delta = Math.round((curr - prev) * 10) / 10;

  if (delta > 0) {
    return { percent: delta, direction: 'up', label: `+${delta.toFixed(1)} pp` };
  }
  if (delta < 0) {
    return { percent: delta, direction: 'down', label: `${delta.toFixed(1)} pp` };
  }
  return { percent: 0, direction: 'flat', label: '0.0 pp' };
}

interface KpiGrowthBadgeProps {
  growth: GrowthComputation;
  comparisonLabel: string;
  invertColors?: boolean;
  tooltip?: string;
}

export const KpiGrowthBadge: React.FC<KpiGrowthBadgeProps> = ({
  growth,
  comparisonLabel,
  invertColors = false,
  tooltip,
}) => {
  const isPositive = invertColors
    ? growth.direction === 'down'
    : growth.direction === 'up' || growth.direction === 'new';
  const isNegative = invertColors
    ? growth.direction === 'up' || growth.direction === 'new'
    : growth.direction === 'down';

  const toneClass = isPositive
    ? 'text-emerald-700 bg-emerald-50 border-emerald-200/80'
    : isNegative
      ? 'text-rose-700 bg-rose-50 border-rose-200/80'
      : 'text-slate-600 bg-slate-100 border-slate-200/80';

  const Icon =
    growth.direction === 'new'
      ? Sparkles
      : growth.direction === 'up'
        ? TrendingUp
        : growth.direction === 'down'
          ? TrendingDown
          : Minus;

  return (
    <div className="flex flex-wrap items-center gap-1.5" title={tooltip}>
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-mono font-semibold tabular-nums whitespace-nowrap ${toneClass}`}
      >
        <Icon className="w-3 h-3 shrink-0" />
        <span>{growth.label}</span>
      </span>
      <span className="text-[11px] text-slate-400 whitespace-nowrap">{comparisonLabel}</span>
    </div>
  );
};
