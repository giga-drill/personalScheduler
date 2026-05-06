import type { StatusSnapshot, TaskItem, WeekPlan } from "./types";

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

function parseFields(body: string): Record<string, string> {
  return body.split(/\r?\n/).reduce<Record<string, string>>((fields, line) => {
    const match = line.match(FIELD_PATTERN);

    if (!match) {
      return fields;
    }

    fields[match[1].trim()] = match[2].trim();
    return fields;
  }, {});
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

function parseSnapshots(section: string, weekId: string): StatusSnapshot[] {
  if (!section || section.includes("暂无记录")) {
    return [];
  }

  return splitHeadingBlocks(section).map((block, index) => {
    const fields = parseFields(block.body);
    const relatedItem = fields["关联事项"] ?? fields["事项"] ?? cleanNumberedTitle(block.heading);

    return {
      id: `${weekId}-snapshot-${index + 1}-${slugify(relatedItem)}`,
      title: cleanNumberedTitle(block.heading),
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
    rawMarkdown: markdown,
  };
}
