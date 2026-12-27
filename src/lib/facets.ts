/**
 * 分面计数
 * ========
 *
 * 每个 chip 上显示"点了之后还剩几条"。
 *
 * 为什么要做这件事：筛选界面最常见的挫败是点了之后一片空白。
 * 让人在点之前就看见"这个条件会筛到 0 条"，比点完之后道歉好得多。
 *
 * 语义：count = 在当前筛选基础上**再叠加**这个选项后的命中数
 * （同一维度内部是"或"，所以已选中的选项计数等于当前结果数）。
 * 数据量很小（个位数到几十条），逐个组合查一遍完全无所谓。
 */

import { countRoutes, queryRoutes } from "./db";
import {
  ALTITUDE_STEPS,
  DAY_BUCKETS,
  NEED_CHIPS,
  type AltitudeStep,
  type DayBucket,
  type NeedChip,
  type RouteFilter,
} from "./filter";
import { REGION_GROUPS, type RegionGroup } from "./schema";

export interface Facets {
  total: number;
  regions: Record<RegionGroup, number>;
  days: Record<DayBucket, number>;
  alt: Record<AltitudeStep, number>;
  /** 1-12 月 */
  months: Record<number, number>;
  needs: Record<NeedChip, number>;
  /** 勾上「排除去不了的」之后还剩几条 */
  excludeBlocked: number;
}

/** 在当前筛选上叠加一个选项，返回命中数 */
function countWith(filter: RouteFilter, patch: Partial<RouteFilter>): number {
  return countRoutes({ ...filter, ...patch });
}

function merge<T>(current: T[], value: T): T[] {
  return current.includes(value) ? current : [...current, value];
}

export function computeFacets(filter: RouteFilter): Facets {
  const regions = {} as Record<RegionGroup, number>;
  for (const r of REGION_GROUPS) {
    regions[r] = countWith(filter, { regions: merge(filter.regions, r) });
  }

  const days = {} as Record<DayBucket, number>;
  for (const d of Object.keys(DAY_BUCKETS) as DayBucket[]) {
    days[d] = countWith(filter, { days: merge(filter.days, d) });
  }

  const alt = {} as Record<AltitudeStep, number>;
  for (const a of Object.keys(ALTITUDE_STEPS) as AltitudeStep[]) {
    // 海拔是单值（radio 语义）
    alt[a] = countWith(filter, { minAltitude: ALTITUDE_STEPS[a].min });
  }

  const months = {} as Record<number, number>;
  for (let m = 1; m <= 12; m++) {
    months[m] = countWith(filter, { months: merge(filter.months, m) });
  }

  const needs = {} as Record<NeedChip, number>;
  for (const n of Object.keys(NEED_CHIPS) as NeedChip[]) {
    needs[n] = countWith(filter, { needs: merge(filter.needs, n) });
  }

  return {
    total: countWith(filter, { regions: [] }),
    regions,
    days,
    alt,
    months,
    needs,
    excludeBlocked: countWith(filter, { excludeBlocked: true }),
  };
}
