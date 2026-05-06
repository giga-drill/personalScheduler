import { parseWeekPlan } from "./planParser";
import type { WeekPlan } from "./types";

const planModules = import.meta.glob("../plans/*.md", {
  eager: true,
  import: "default",
  query: "?raw",
}) as Record<string, string>;

function getIsoWeekId(date: Date): string {
  const current = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = current.getUTCDay() || 7;

  current.setUTCDate(current.getUTCDate() + 4 - day);

  const yearStart = new Date(Date.UTC(current.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((current.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);

  return `${current.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export const weekPlans: WeekPlan[] = Object.entries(planModules)
  .map(([path, markdown]) => parseWeekPlan(path, markdown))
  .sort((left, right) => left.id.localeCompare(right.id));

export function getDefaultWeekId(plans: WeekPlan[]): string {
  const currentWeekId = getIsoWeekId(new Date());
  const currentWeek = plans.find((plan) => plan.id === currentWeekId);

  return currentWeek?.id ?? plans.at(-1)?.id ?? "";
}
