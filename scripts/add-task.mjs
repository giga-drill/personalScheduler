#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const statusHeading = "## 本周做到了什么状态";

function parseArgs(argv) {
  const args = {
    date: todayInShanghai(),
    week: null,
    title: "",
    mainline: "待归类",
    project: "",
    status: "待开始",
    nextStep: "待补充",
    displayValue: "",
    startState: "",
    expectedProgress: "",
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => argv[++index] ?? "";
    if (arg === "--date") args.date = next();
    else if (arg.startsWith("--date=")) args.date = arg.slice("--date=".length);
    else if (arg === "--week") args.week = next();
    else if (arg.startsWith("--week=")) args.week = arg.slice("--week=".length);
    else if (arg === "--title") args.title = next();
    else if (arg.startsWith("--title=")) args.title = arg.slice("--title=".length);
    else if (arg === "--mainline") args.mainline = next();
    else if (arg.startsWith("--mainline=")) args.mainline = arg.slice("--mainline=".length);
    else if (arg === "--project") args.project = next();
    else if (arg.startsWith("--project=")) args.project = arg.slice("--project=".length);
    else if (arg === "--status") args.status = next();
    else if (arg.startsWith("--status=")) args.status = arg.slice("--status=".length);
    else if (arg === "--next-step") args.nextStep = next();
    else if (arg.startsWith("--next-step=")) args.nextStep = arg.slice("--next-step=".length);
    else if (arg === "--display-value") args.displayValue = next();
    else if (arg.startsWith("--display-value=")) args.displayValue = arg.slice("--display-value=".length);
    else if (arg === "--start-state") args.startState = next();
    else if (arg.startsWith("--start-state=")) args.startState = arg.slice("--start-state=".length);
    else if (arg === "--expected-progress") args.expectedProgress = next();
    else if (arg.startsWith("--expected-progress=")) args.expectedProgress = arg.slice("--expected-progress=".length);
  }

  if (!args.title.trim()) {
    throw new Error("Missing required --title");
  }

  if (!args.project.trim()) {
    args.project = args.title;
  }

  return args;
}

function todayInShanghai() {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  return formatter.format(new Date());
}

function nowInShanghai() {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
}

function isoWeekId(dateText) {
  const date = new Date(`${dateText}T00:00:00Z`);
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function normalize(value) {
  return value.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "");
}

function splitSection(markdown, heading) {
  const start = markdown.indexOf(heading);
  if (start === -1) return null;

  const bodyStart = start + heading.length;
  const nextSection = markdown.slice(bodyStart).search(/\n##\s+/);
  const end = nextSection === -1 ? markdown.length : bodyStart + nextSection;

  return {
    prefix: markdown.slice(0, bodyStart),
    body: markdown.slice(bodyStart, end),
    suffix: markdown.slice(end),
  };
}

function taskBlock(args, index) {
  const lines = [
    `### ${index}. ${args.title}`,
    "",
    "- 类型: 要做什么",
    `- 所属主线: ${args.mainline}`,
    `- 关联项目: ${args.project}`,
    `- 当前状态: ${args.status}`,
    `- 下一步: ${args.nextStep}`,
  ];

  if (args.displayValue) {
    lines.push(`- 是否有自媒体展示价值: ${args.displayValue}`);
  }

  return lines.join("\n");
}

function countExistingTasks(taskBody) {
  return taskBody.split(/\n(?=###\s+)/).filter((block) => block.trim().startsWith("### ")).length;
}

function insertTask(markdown, args) {
  const section = splitSection(markdown, "## 本周要做什么");
  if (!section) {
    throw new Error("Missing section: ## 本周要做什么");
  }

  const index = countExistingTasks(section.body) + 1;
  const nextBody = `${section.body.trimEnd()}\n\n${taskBlock(args, index)}\n`;
  return `${section.prefix}${nextBody}${section.suffix}`;
}

function findDayRange(body, date) {
  const heading = `\n\n### ${date}`;
  let start = body.indexOf(heading);
  let headingLength = heading.length;

  if (start === -1 && body.trimStart().startsWith(`### ${date}`)) {
    start = body.indexOf(`### ${date}`);
    headingLength = `### ${date}`.length;
  }

  if (start === -1) return null;

  const bodyStart = start + headingLength;
  const nextDay = body.slice(bodyStart).search(/\n###\s+\d{4}-\d{2}-\d{2}/);
  const end = nextDay === -1 ? body.length : bodyStart + nextDay;

  return {
    start,
    bodyStart,
    end,
    dayBody: body.slice(bodyStart, end),
  };
}

function defaultDailySummary() {
  return [
    "#### 当日总结",
    "",
    "- 生成方式: 手动触发",
    "- 当前状态: 暂无总结",
    "- 总结内容: 待生成",
  ].join("\n");
}

function startBlock(args) {
  const key = `${args.date}:${normalize(args.project || args.title)}`;
  return [
    `##### ${args.project}`,
    "",
    "- 类型: 当日起点",
    `- 关联事项: ${args.title}`,
    `- 起点时间: ${nowInShanghai()}`,
    `- 起点状态: ${args.startState || `新增时状态为「${args.status}」，尚未记录执行结果。`}`,
    `- 预期推进: ${args.expectedProgress || args.nextStep}`,
    `- 状态键: ${key}`,
  ].join("\n");
}

function upsertDayStart(dayBody, args) {
  const startHeading = "#### 当日起点";
  const itemHeading = `##### ${args.project}`;

  if (!dayBody.includes(startHeading)) {
    const insertAt = dayBody.search(/\n\n####\s+/);
    const addition = `${startHeading}\n\n${startBlock(args)}`;
    if (insertAt === -1) {
      return `${dayBody.trimEnd()}\n\n${addition}`;
    }

    return `${dayBody.slice(0, insertAt).trimEnd()}\n\n${addition}${dayBody.slice(insertAt)}`;
  }

  const start = dayBody.indexOf(startHeading);
  const nextLevel4 = dayBody.slice(start + startHeading.length).search(/\n####\s+/);
  const startEnd = nextLevel4 === -1 ? dayBody.length : start + startHeading.length + nextLevel4;
  const startSection = dayBody.slice(start, startEnd);

  if (startSection.includes(itemHeading)) {
    return dayBody;
  }

  const nextStartSection = `${startSection.trimEnd()}\n\n${startBlock(args)}`;
  return `${dayBody.slice(0, start)}${nextStartSection}${dayBody.slice(startEnd)}`;
}

function insertDayStart(markdown, args) {
  const section = splitSection(markdown, statusHeading);
  const dayStart = `${startBlock(args)}\n\n${defaultDailySummary()}`;

  if (!section) {
    return `${markdown.trimEnd()}\n\n${statusHeading}\n\n### ${args.date}\n\n#### 当日起点\n\n${dayStart}\n`;
  }

  let body = section.body.replace(/\n\n暂无记录。\s*$/, "");
  const dayRange = findDayRange(body, args.date);

  if (!dayRange) {
    body = `\n\n### ${args.date}\n\n#### 当日起点\n\n${dayStart}${body.trim() ? `\n${body}` : ""}`;
    return `${section.prefix}${body}${section.suffix}`;
  }

  const nextDayBody = upsertDayStart(dayRange.dayBody, args);
  body = `${body.slice(0, dayRange.bodyStart)}${nextDayBody}${body.slice(dayRange.end)}`;
  return `${section.prefix}${body}${section.suffix}`;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const weekId = args.week || isoWeekId(args.date);
  const planPath = join(process.cwd(), "plans", `${weekId}.md`);

  if (!existsSync(planPath)) {
    throw new Error(`Week plan not found: ${planPath}`);
  }

  const markdown = readFileSync(planPath, "utf8");
  const withTask = insertTask(markdown, args);
  const withStart = insertDayStart(withTask, args);
  writeFileSync(planPath, withStart, "utf8");
  console.log(`Added task and day start to ${planPath}.`);
}

main();
