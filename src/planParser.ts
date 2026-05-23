import type { DailySummary, DayStart, StatusSnapshot, TaskItem, WeekPlan } from "./types";

const FIELD_PATTERN = /^-\s*([^:：]+)\s*[:：]\s*(.*)$/;

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

function getSection(markdown: string, heading: string): string {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === `## ${heading}`);

  if (start === -1) {
    return "";
  }

  const collected: string[] = [];

  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];

    if (line.startsWith("## ")) {
      break;
    }

    collected.push(line);
  }

  return collected.join("\n").trim();
}

function splitHeadingBlocks(section: string): Array<{ heading: string; body: string }> {
  const lines = section.split(/\r?\n/);
  const blocks: Array<{ heading: string; body: string }> = [];
  let current: { heading: string; bodyLines: string[] } | null = null;

  for (const line of lines) {
    if (line.startsWith("### ")) {
      if (current) {
        blocks.push({
          heading: current.heading,
          body: current.bodyLines.join("\n").trim(),
        });
      }

      current = {
        heading: line.replace(/^###\s+/, "").trim(),
        bodyLines: [],
      };
      continue;
    }

    if (current) {
      current.bodyLines.push(line);
    }
  }

  if (current) {
    blocks.push({
      heading: current.heading,
      body: current.bodyLines.join("\n").trim(),
    });
  }

  return blocks;
}

function splitHeadingBlocksByLevel(section: string, level: number): Array<{ heading: string; body: string }> {
  const marker = "#".repeat(level);
  const nextHeading = new RegExp(`^#{1,${level}}\\s+`);
  const lines = section.split(/\r?\n/);
  const blocks: Array<{ heading: string; body: string }> = [];
  let current: { heading: string; bodyLines: string[] } | null = null;

  for (const line of lines) {
    if (line.startsWith(`${marker} `)) {
      if (current) {
        blocks.push({
          heading: current.heading,
          body: current.bodyLines.join("\n").trim(),
        });
      }

      current = {
        heading: line.replace(new RegExp(`^${marker}\\s+`), "").trim(),
        bodyLines: [],
      };
      continue;
    }

    if (current) {
      if (nextHeading.test(line) && !line.startsWith(`${marker} `)) {
        blocks.push({
          heading: current.heading,
          body: current.bodyLines.join("\n").trim(),
        });
        current = null;
        continue;
      }

      current.bodyLines.push(line);
    }
  }

  if (current) {
    blocks.push({
      heading: current.heading,
      body: current.bodyLines.join("\n").trim(),
    });
  }

  return blocks;
}

function parseFields(body: string): Record<string, string> {
  const fields: Record<string, string> = {};
  let activeKey = "";

  body.split(/\r?\n/).forEach((line) => {
    const match = line.match(FIELD_PATTERN);

    if (match) {
      activeKey = match[1].trim();
      fields[activeKey] = match[2].trim();
      return;
    }

    if (activeKey && line.trim()) {
      fields[activeKey] = `${fields[activeKey] ? `${fields[activeKey]}\n` : ""}${line}`;
    }
  });

  return fields;
}

function cleanNumberedTitle(value: string): string {
  return value.replace(/^\d+[.、]\s*/, "").trim();
}

function parseTasks(section: string, weekId: string): TaskItem[] {
  return splitHeadingBlocks(section).map((block, index) => {
    const fields = parseFields(block.body);
    const title = cleanNumberedTitle(block.heading);

    return {
      id: `${weekId}-task-${index + 1}-${slugify(title)}`,
      title,
      type: fields["类型"] ?? "要做什么",
      mainline: fields["所属主线"] ?? "待归类",
      project: fields["关联项目"] ?? "未关联项目",
      status: fields["当前状态"] ?? "待确认",
      nextStep: fields["下一步"] ?? "待补充",
      displayValue: fields["是否有自媒体展示价值"] ?? fields["可展示价值"] ?? "",
      rawFields: fields,
    };
  });
}

function looksLikeDateHeading(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function normalizeDateFromLegacyHeading(value: string): { date: string; updatedAt: string } {
  const match = value.match(/^(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}))?/);
  return {
    date: match?.[1] ?? "",
    updatedAt: match?.[2] ?? "",
  };
}

function statusKey(fields: Record<string, string>, date: string, fallback: string): string {
  return fields["状态键"] ?? fields["采集键"] ?? `${date}:${slugify(fields["关联事项"] ?? fallback)}`;
}

function parseDayStarts(section: string, weekId: string): DayStart[] {
  if (!section || section.includes("暂无记录")) {
    return [];
  }

  return splitHeadingBlocksByLevel(section, 3)
    .filter((block) => looksLikeDateHeading(block.heading))
    .flatMap((dayBlock) =>
      splitHeadingBlocksByLevel(dayBlock.body, 4)
        .filter((block) => block.heading === "当日起点")
        .flatMap((startBlock) =>
          splitHeadingBlocksByLevel(startBlock.body, 5).map((block) => {
            const fields = parseFields(block.body);
            const project = cleanNumberedTitle(block.heading);
            const relatedItem = fields["关联事项"] ?? project;
            const key = statusKey(fields, dayBlock.heading, project);

            return {
              id: `${weekId}-day-start-${key}`,
              date: dayBlock.heading,
              project,
              relatedItem,
              startTime: fields["起点时间"] ?? "",
              startState: fields["起点状态"] ?? "",
              expectedProgress: fields["预期推进"] ?? "",
              statusKey: key,
              rawFields: fields,
            };
          }),
        ),
    );
}

function parseSnapshots(section: string, weekId: string): StatusSnapshot[] {
  if (!section || section.includes("暂无记录")) {
    return [];
  }

  const dayBlocks = splitHeadingBlocksByLevel(section, 3).filter((block) => looksLikeDateHeading(block.heading));

  if (dayBlocks.length > 0) {
    return dayBlocks.flatMap((dayBlock) =>
      splitHeadingBlocksByLevel(dayBlock.body, 4)
        .filter((block) => block.heading !== "当日总结" && block.heading !== "当日起点")
        .map((block, index) => {
          const fields = parseFields(block.body);
          const relatedItem = fields["关联事项"] ?? fields["事项"] ?? cleanNumberedTitle(block.heading);
          const updatedAt = fields["更新时间"] ?? "";
          const title = updatedAt ? `${dayBlock.heading} ${updatedAt} - ${cleanNumberedTitle(block.heading)}` : `${dayBlock.heading} - ${cleanNumberedTitle(block.heading)}`;

          return {
            id: `${weekId}-snapshot-${statusKey(fields, dayBlock.heading, block.heading)}`,
            title,
            date: dayBlock.heading,
            updatedAt,
            relatedItem,
            currentProgress: fields["当前进展"] ?? "",
            completed: fields["已完成什么"] ?? "",
            confirmed: fields["已确定什么"] ?? "",
            blockedBy: fields["卡在哪里"] ?? "",
            nextStep: fields["下一步"] ?? "",
            recoveryHint: fields["状态恢复提示"] ?? "",
            rawInput: fields["原始输入"] ?? "",
            rawFields: fields,
          };
        }),
    );
  }

  return splitHeadingBlocks(section).map((block, index) => {
    const fields = parseFields(block.body);
    const relatedItem = fields["关联事项"] ?? fields["事项"] ?? cleanNumberedTitle(block.heading);
    const { date, updatedAt } = normalizeDateFromLegacyHeading(block.heading);

    return {
      id: `${weekId}-snapshot-${index + 1}-${slugify(relatedItem)}`,
      title: cleanNumberedTitle(block.heading),
      date,
      updatedAt,
      relatedItem,
      currentProgress: fields["当前进展"] ?? "",
      completed: fields["已完成什么"] ?? "",
      confirmed: fields["已确定什么"] ?? "",
      blockedBy: fields["卡在哪里"] ?? "",
      nextStep: fields["下一步"] ?? "",
      recoveryHint: fields["状态恢复提示"] ?? "",
      rawInput: fields["原始输入"] ?? "",
      rawFields: fields,
    };
  });
}

function parseDailySummaries(section: string, weekId: string): DailySummary[] {
  if (!section || section.includes("暂无记录")) {
    return [];
  }

  return splitHeadingBlocksByLevel(section, 3)
    .filter((block) => looksLikeDateHeading(block.heading))
    .flatMap((dayBlock) =>
      splitHeadingBlocksByLevel(dayBlock.body, 4)
        .filter((block) => block.heading === "当日总结")
        .map((block) => {
          const fields = parseFields(block.body);

          return {
            id: `${weekId}-daily-summary-${dayBlock.heading}`,
            date: dayBlock.heading,
            status: fields["当前状态"] ?? "暂无总结",
            scope: fields["采集范围"] ?? "",
            content: fields["总结内容"] ?? "",
            nextItems: fields["可接续事项"] ?? "",
            rawFields: fields,
          };
        }),
    );
}

export function parseWeekPlan(path: string, markdown: string): WeekPlan {
  const weekId = markdown.match(/^#\s+(.+)$/m)?.[1].trim() ?? path.match(/(\d{4}-W\d{2})/)?.[1] ?? path;
  const timeRange = markdown.match(/^时间范围\s*[:：]\s*(.+)$/m)?.[1].trim() ?? "未设置时间范围";
  const taskSection = getSection(markdown, "本周要做什么");
  const snapshotSection = getSection(markdown, "本周做到了什么状态");

  return {
    id: weekId,
    path,
    timeRange,
    tasks: parseTasks(taskSection, weekId),
    snapshots: parseSnapshots(snapshotSection, weekId),
    dayStarts: parseDayStarts(snapshotSection, weekId),
    dailySummaries: parseDailySummaries(snapshotSection, weekId),
    rawMarkdown: markdown,
  };
}
