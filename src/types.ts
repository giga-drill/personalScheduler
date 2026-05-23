export type MainlineId = "ai-execution" | "media-growth" | "unclassified";

export interface TaskItem {
  id: string;
  title: string;
  type: string;
  mainline: string;
  project: string;
  status: string;
  nextStep: string;
  displayValue: string;
  rawFields: Record<string, string>;
}

export interface StatusSnapshot {
  id: string;
  title: string;
  date: string;
  updatedAt: string;
  relatedItem: string;
  currentProgress: string;
  completed: string;
  confirmed: string;
  blockedBy: string;
  nextStep: string;
  recoveryHint: string;
  rawInput: string;
  rawFields: Record<string, string>;
}

export interface DayStart {
  id: string;
  date: string;
  project: string;
  relatedItem: string;
  startTime: string;
  startState: string;
  expectedProgress: string;
  statusKey: string;
  rawFields: Record<string, string>;
}

export interface DailySummary {
  id: string;
  date: string;
  status: string;
  scope: string;
  content: string;
  nextItems: string;
  rawFields: Record<string, string>;
}

export interface WeekPlan {
  id: string;
  path: string;
  timeRange: string;
  tasks: TaskItem[];
  snapshots: StatusSnapshot[];
  dayStarts: DayStart[];
  dailySummaries: DailySummary[];
  rawMarkdown: string;
}

export interface MainlineDefinition {
  id: MainlineId;
  title: string;
  subtitle: string;
  marker: string;
}

export interface GroupedTask {
  mainline: MainlineDefinition;
  tasks: TaskItem[];
}
