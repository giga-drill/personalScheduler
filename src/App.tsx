import { Fragment, useMemo, useState, type ReactNode } from "react";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  ClipboardList,
  Compass,
  ExternalLink,
  FolderKanban,
  Layers3,
  Map,
  PauseCircle,
  Sparkles,
} from "lucide-react";
import { getDefaultWeekId, weekPlans } from "./planData";
import type { DailySummary, DayStart, GroupedTask, MainlineDefinition, MainlineId, StatusSnapshot, TaskItem } from "./types";

type ViewMode = "week" | "day";

const MAINLINES: Record<MainlineId, MainlineDefinition> = {
  "ai-execution": {
    id: "ai-execution",
    title: "AI 实现想法 / 项目执行",
    subtitle: "个人项目、ToB 交付、产品探索",
    marker: "AI",
  },
  "media-growth": {
    id: "media-growth",
    title: "自媒体展示 / 影响力增长",
    subtitle: "把项目过程转成内容资产",
    marker: "内容",
  },
  unclassified: {
    id: "unclassified",
    title: "待归类",
    subtitle: "等待挂回长期主线",
    marker: "待定",
  },
};

const statusMeta = {
  待开始: { className: "status-idle", icon: CircleDashed },
  待讨论: { className: "status-discuss", icon: Compass },
  待部署: { className: "status-deploy", icon: ExternalLink },
  进行中: { className: "status-active", icon: PauseCircle },
  卡住了: { className: "status-blocked", icon: AlertCircle },
  已完成: { className: "status-done", icon: CheckCircle2 },
} as const;

function classifyMainline(task: TaskItem): MainlineId {
  const source = `${task.mainline} ${task.project} ${task.title}`;

  if (source.includes("自媒体")) {
    return "media-growth";
  }

  if (
    source.includes("AI 实现想法") ||
    source.includes("个人项目") ||
    source.includes("个人 AI 项目") ||
    source.includes("ToB")
  ) {
    return "ai-execution";
  }

  return "unclassified";
}

function getTaskTags(task: TaskItem): string[] {
  const tags = new Set<string>();

  if (task.mainline.includes("ToB")) {
    tags.add("ToB");
  }

  if (task.mainline.includes("个人项目") || task.mainline.includes("个人 AI 项目")) {
    tags.add("个人 AI 项目");
  }

  if (task.mainline.includes("自媒体") || task.displayValue) {
    tags.add("可展示");
  }

  if (task.project && task.project !== "未关联项目") {
    tags.add(task.project);
  }

  return Array.from(tags);
}

function groupTasks(tasks: TaskItem[]): GroupedTask[] {
  const groups = Object.values(MAINLINES).map((mainline) => ({
    mainline,
    tasks: tasks.filter((task) => classifyMainline(task) === mainline.id),
  }));

  return groups.filter((group) => group.tasks.length > 0 || group.mainline.id !== "unclassified");
}

function getAvailableDays(snapshots: StatusSnapshot[], summaries: Array<{ date: string }>, starts: Array<{ date: string }>): string[] {
  const days = new Set<string>();

  snapshots.forEach((snapshot) => {
    if (snapshot.date) days.add(snapshot.date);
  });

  summaries.forEach((summary) => {
    if (summary.date) days.add(summary.date);
  });

  starts.forEach((start) => {
    if (start.date) days.add(start.date);
  });

  return Array.from(days).sort((left, right) => right.localeCompare(left));
}

function hasGeneratedDailySummary(summary?: DailySummary): boolean {
  if (!summary) {
    return false;
  }

  const emptyValues = new Set(["", "暂无总结", "待生成", "待补充"]);
  const content = summary.content.trim();
  const status = summary.status.trim();

  return !emptyValues.has(content) || !emptyValues.has(status);
}

function compareSnapshotsByRecency(left: StatusSnapshot, right: StatusSnapshot): number {
  const leftKey = `${left.date} ${left.updatedAt}`;
  const rightKey = `${right.date} ${right.updatedAt}`;

  return rightKey.localeCompare(leftKey) || right.title.localeCompare(left.title);
}

function compareStartsByTime(left: DayStart, right: DayStart): number {
  return left.startTime.localeCompare(right.startTime) || left.project.localeCompare(right.project);
}

function renderInlineMarkdown(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, index) => {
    if (part.startsWith("`") && part.endsWith("`")) {
      return <code key={index}>{part.slice(1, -1)}</code>;
    }

    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }

    return <Fragment key={index}>{part}</Fragment>;
  });
}

function MarkdownBlocks({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.split(/\r?\n/);
  let listItems: string[] = [];

  const flushList = () => {
    if (!listItems.length) {
      return;
    }

    blocks.push(
      <ul key={`list-${blocks.length}`}>
        {listItems.map((item, index) => (
          <li key={`${item}-${index}`}>{renderInlineMarkdown(item)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((line, index) => {
    const trimmed = line.trim();

    if (!trimmed) {
      flushList();
      return;
    }

    const listMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (listMatch) {
      listItems.push(listMatch[1]);
      return;
    }

    flushList();
    blocks.push(<p key={`paragraph-${index}`}>{renderInlineMarkdown(trimmed)}</p>);
  });

  flushList();

  return <>{blocks}</>;
}

function StatusBadge({ status }: { status: string }) {
  const meta = statusMeta[status as keyof typeof statusMeta] ?? {
    className: "status-unknown",
    icon: CircleDashed,
  };
  const Icon = meta.icon;

  return (
    <span className={`status-badge ${meta.className}`}>
      <Icon size={14} aria-hidden="true" />
      {status}
    </span>
  );
}

function App() {
  const [selectedWeekId, setSelectedWeekId] = useState(getDefaultWeekId(weekPlans));
  const [viewMode, setViewMode] = useState<ViewMode>("week");
  const [selectedDay, setSelectedDay] = useState("");
  const selectedWeek = weekPlans.find((plan) => plan.id === selectedWeekId) ?? weekPlans.at(-1);
  const groupedTasks = useMemo(() => groupTasks(selectedWeek?.tasks ?? []), [selectedWeek]);
  const availableDays = useMemo(
    () => getAvailableDays(selectedWeek?.snapshots ?? [], selectedWeek?.dailySummaries ?? [], selectedWeek?.dayStarts ?? []),
    [selectedWeek],
  );
  const currentDay = selectedDay && availableDays.includes(selectedDay) ? selectedDay : availableDays[0] ?? "";
  const dayStarts =
    viewMode === "day" && currentDay
      ? [...(selectedWeek?.dayStarts ?? [])].filter((start) => start.date === currentDay).sort(compareStartsByTime)
      : [];
  const scopedSnapshots =
    viewMode === "day" && currentDay
      ? (selectedWeek?.snapshots ?? []).filter((snapshot) => snapshot.date === currentDay)
      : (selectedWeek?.snapshots ?? []);
  const visibleSnapshots = [...scopedSnapshots].sort(compareSnapshotsByRecency);
  const latestSnapshots = visibleSnapshots.slice(0, viewMode === "day" ? visibleSnapshots.length : 3);
  const latestDailySummary = selectedWeek
    ? [...selectedWeek.dailySummaries].sort((left, right) => right.date.localeCompare(left.date)).at(0)
    : undefined;
  const visibleDailySummary =
    viewMode === "day" && currentDay
      ? selectedWeek?.dailySummaries.find((summary) => summary.date === currentDay)
      : latestDailySummary;
  const isDailySummaryGenerated = hasGeneratedDailySummary(visibleDailySummary);

  if (!selectedWeek) {
    return (
      <main className="empty-app">
        <FolderKanban size={32} aria-hidden="true" />
        <h1>Personal Scheduler</h1>
        <p>还没有找到 `plans/YYYY-Www.md` 周计划文件。</p>
      </main>
    );
  }

  const activeNextSteps = selectedWeek.tasks.filter((task) => task.nextStep && task.nextStep !== "待补充");

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="identity">
          <div className="app-mark" aria-hidden="true">
            <Map size={22} />
          </div>
          <div>
            <p className="eyebrow">进程状态仪表盘</p>
            <h1>Personal Scheduler</h1>
          </div>
        </div>

        <div className="topbar-actions">
          <div className="segmented-control" aria-label="视图切换">
            <button
              type="button"
              className={viewMode === "week" ? "active" : ""}
              onClick={() => setViewMode("week")}
            >
              周
            </button>
            <button
              type="button"
              className={viewMode === "day" ? "active" : ""}
              onClick={() => setViewMode("day")}
            >
              日
            </button>
          </div>

          <label className="week-switcher">
            <CalendarDays size={17} aria-hidden="true" />
            <span>周视图</span>
            <select value={selectedWeek.id} onChange={(event) => setSelectedWeekId(event.target.value)}>
              {weekPlans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.id}
                </option>
              ))}
            </select>
          </label>

          {viewMode === "day" ? (
            <label className="week-switcher day-switcher">
              <span>天视图</span>
              <select value={currentDay} onChange={(event) => setSelectedDay(event.target.value)}>
                {availableDays.length > 0 ? (
                  availableDays.map((day) => (
                    <option key={day} value={day}>
                      {day}
                    </option>
                  ))
                ) : (
                  <option value="">暂无日期</option>
                )}
              </select>
            </label>
          ) : null}
        </div>
      </header>

      <section className="week-summary" aria-label={viewMode === "day" ? "当天概览" : "本周概览"}>
        <div className="summary-copy">
          <p className="eyebrow">{viewMode === "day" ? "当前日" : "当前周"}</p>
          <h2>{viewMode === "day" ? currentDay || "暂无日期" : selectedWeek.id}</h2>
          <p>{viewMode === "day" ? `${selectedWeek.id} / ${selectedWeek.timeRange}` : selectedWeek.timeRange}</p>
        </div>

        <div className="metric-grid">
          <div className="metric-card">
            <ClipboardList size={18} aria-hidden="true" />
            <span>本周事项</span>
            <strong>{selectedWeek.tasks.length}</strong>
          </div>
          <div className="metric-card">
            <Layers3 size={18} aria-hidden="true" />
            <span>{viewMode === "day" ? "当天状态" : "主线分组"}</span>
            <strong>{viewMode === "day" ? visibleSnapshots.length : groupedTasks.filter((group) => group.tasks.length > 0).length}</strong>
          </div>
          <div className="metric-card">
            <Sparkles size={18} aria-hidden="true" />
            <span>{viewMode === "day" ? "当日总结" : "状态记录"}</span>
            <strong>{viewMode === "day" ? (isDailySummaryGenerated ? "已生成" : "待生成") : selectedWeek.snapshots.length}</strong>
          </div>
        </div>
      </section>

      <div className="dashboard-grid">
        {viewMode === "week" ? (
          <section className="mainline-map" aria-labelledby="mainline-map-title">
            <div className="section-heading">
              <div>
                <p className="eyebrow">主线地图</p>
                <h2 id="mainline-map-title">当前进程分布</h2>
              </div>
              <span className="quiet-pill">{selectedWeek.tasks.length} 个事项</span>
            </div>

            <div className="mainline-list">
              {groupedTasks.map((group) => (
                <section key={group.mainline.id} className={`mainline-section ${group.mainline.id}`}>
                  <div className="mainline-header">
                    <span className="mainline-marker">{group.mainline.marker}</span>
                    <div>
                      <h3>{group.mainline.title}</h3>
                      <p>{group.mainline.subtitle}</p>
                    </div>
                    <strong>{group.tasks.length}</strong>
                  </div>

                  {group.tasks.length > 0 ? (
                    <div className="task-stack">
                      {group.tasks.map((task) => (
                        <article key={task.id} className="task-card">
                          <div className="task-card-head">
                            <h4>{task.title}</h4>
                            <StatusBadge status={task.status} />
                          </div>
                          <div className="tag-row">
                            {getTaskTags(task).map((tag) => (
                              <span key={tag} className="tag-chip">
                                {tag}
                              </span>
                            ))}
                          </div>
                          <p className="next-step">
                            <span>下一步</span>
                            {task.nextStep}
                          </p>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <p className="inline-empty">本周暂无归入这条主线的事项。</p>
                  )}
                </section>
              ))}
            </div>
          </section>
        ) : (
          <section className="day-status-board" aria-labelledby="day-status-title">
            <div className="section-heading">
              <div>
                <p className="eyebrow">天视图</p>
                <h2 id="day-status-title">{currentDay || "暂无日期"} 的状态</h2>
              </div>
              <span className="quiet-pill">{visibleSnapshots.length} 个状态</span>
            </div>

            {visibleSnapshots.length > 0 || dayStarts.length > 0 ? (
              <div className="day-status-list">
                {dayStarts.length > 0 ? (
                  <section className="day-start-panel" aria-label="当日起点">
                    <div className="subsection-heading">
                      <p className="eyebrow">当日起点</p>
                      <span>{dayStarts.length} 个起点</span>
                    </div>
                    <div className="day-start-list">
                      {dayStarts.map((start) => (
                        <article key={start.id} className="day-start-card">
                          <div>
                            <span>{start.startTime || "开始时"}</span>
                            <h3>{start.project}</h3>
                          </div>
                          <p>{start.startState}</p>
                          {start.expectedProgress ? (
                            <p className="expected-progress">
                              <span>预期推进</span>
                              {start.expectedProgress}
                            </p>
                          ) : null}
                        </article>
                      ))}
                    </div>
                  </section>
                ) : null}

                {visibleSnapshots.map((snapshot) => (
                  <article key={snapshot.id} className="day-status-card">
                    <div className="snapshot-card-head">
                      <div>
                        <span>{snapshot.updatedAt || snapshot.date}</span>
                        <h3>{snapshot.relatedItem}</h3>
                      </div>
                    </div>
                    <p>{snapshot.currentProgress || snapshot.recoveryHint || snapshot.nextStep}</p>
                    {snapshot.nextStep ? (
                      <p className="next-step compact-next">
                        <span>下一步</span>
                        {snapshot.nextStep}
                      </p>
                    ) : null}
                  </article>
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <PauseCircle size={24} aria-hidden="true" />
                <h3>当天暂无状态</h3>
                <p>保存进展后会显示在这里。</p>
              </div>
            )}
          </section>
        )}

        <aside className="side-rail" aria-label="本周待办和状态">
          <details className="rail-panel collapsible-panel">
            <summary className="collapsible-summary">
              <span className="summary-title-group">
                <span className="eyebrow">当前待办</span>
                <span className="summary-title">下一步清单</span>
              </span>
              <span className="quiet-pill">{activeNextSteps.length} 项</span>
              <ChevronRight className="collapse-icon" size={18} aria-hidden="true" />
            </summary>
            <ol className="next-list">
              {activeNextSteps.map((task) => (
                <li key={task.id}>
                  <span>{task.project}</span>
                  <p>{task.nextStep}</p>
                </li>
              ))}
            </ol>
          </details>

          <details className="rail-panel collapsible-panel">
            <summary className="collapsible-summary">
              <span className="summary-title-group">
                <span className="eyebrow">状态恢复</span>
                <span className="summary-title">{viewMode === "day" ? "当天状态记录" : "最新状态记录"}</span>
              </span>
              <span className="quiet-pill">{latestSnapshots.length} 条</span>
              <ChevronRight className="collapse-icon" size={18} aria-hidden="true" />
            </summary>

            {latestSnapshots.length > 0 ? (
              <div className="snapshot-list">
                {latestSnapshots.map((snapshot) => (
                  <article key={snapshot.id} className="snapshot-item">
                    <h3>{snapshot.relatedItem}</h3>
                    <p>{snapshot.currentProgress || snapshot.recoveryHint || snapshot.nextStep}</p>
                  </article>
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <PauseCircle size={24} aria-hidden="true" />
                <h3>暂无状态记录</h3>
                <p>等待下一次保存现场。</p>
              </div>
            )}
          </details>

          <section className="rail-panel">
            <div className="section-heading compact">
              <div>
                <p className="eyebrow">手动触发</p>
                <h2>当日总结</h2>
              </div>
            </div>

            {visibleDailySummary ? (
              <article className="daily-summary">
                <span>{visibleDailySummary.date}</span>
                {visibleDailySummary.scope ? <p className="summary-scope">{visibleDailySummary.scope}</p> : null}
                <div className="summary-markdown">
                  <MarkdownBlocks text={visibleDailySummary.content || visibleDailySummary.status} />
                </div>
                {visibleDailySummary.nextItems ? (
                  <div className="summary-next">
                    <h3>可接续事项</h3>
                    <MarkdownBlocks text={visibleDailySummary.nextItems} />
                  </div>
                ) : null}
              </article>
            ) : (
              <div className="empty-state compact-empty">
                <PauseCircle size={20} aria-hidden="true" />
                <h3>暂无当日总结</h3>
                <p>手动触发后写入周文件。</p>
              </div>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}

export default App;
