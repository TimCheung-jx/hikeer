import { COVERAGE_FLOOR } from "./geometry-metrics";
import type { Route } from "./schema";

type DailyRoute = Pick<Route, "altitudeProfile" | "intensity" | "exampleItinerary">;

export function partialDays({ altitudeProfile: days, intensity }: DailyRoute) {
  return days.length < (intensity.daysMin ?? 0) || days.some((d, i) => d.day !== i + 1);
}

// 稀疏记录不能拉伸到整条轨迹。首尾接驳日可以没有徒步里程。
export function mappedDays(route: DailyRoute & Partial<Pick<Route, "geometry">>) {
  const g = route.geometry;
  if (g?.breaks?.length || (g?.coverage != null && g.coverage < COVERAGE_FLOOR)) return [];
  const days = route.altitudeProfile;
  if (route.exampleItinerary || partialDays(route) || days.slice(1, -1).some(d => d.distanceKm == null)) return [];
  return days;
}
