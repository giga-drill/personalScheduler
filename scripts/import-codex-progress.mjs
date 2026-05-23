#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const collectorScript = "/Users/mac/.codex/skills/codex-progress-collector/scripts/extract_codex_progress.py";
const statusHeading = "## 本周做到了什么状态";
const personalSchedulerPath = "/Users/mac/projs/personalScheduler";

function parseArgs(argv) {
  const args = {
    date: todayInShanghai(),
    timezone: "Asia/Shanghai",
    week: null,
    dryRun: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--date") args.date = argv[++index];
    else if (arg.startsWith("--date=")) args.date = arg.slice("--date=".length);
    else if (arg === "--timezone") args.timezone = argv[++index];
    else if (arg.startsWith("--timezone=")) args.timezone = arg.slice("--timezone=".length);
    else if (arg === "--week") args.week = argv[++index];
    else if (arg.startsWith("--week=")) args.week = arg.slice("--week=".length);
    else if (arg === "--dry-run") args.dryRun = true;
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

function compact(value, limit = 260) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, limit - 1).trim()}…`;
}

function getSection(markdown, heading) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) return "";
  const section = [];

  for (let index = start + 1; index < lines.length; index += 1) {
    if (lines[index].startsWith("## ")) break;
    section.push(lines[index]);
  }

  return section.join("\n").trim();
}

function parseTasks(markdown) {
  const section = getSection(markdown, "## 本周要做什么");
  const blocks = section.split(/\n(?=###\s+)/).filter((block) => block.trim().startsWith("### "));

  return blocks.map((block) => {
    const lines = block.split(/\r?\n/);
    const title = lines[0].replace(/^###\s+\d+[.、]\s*/, "").trim();
    const fields = Object.fromEntries(
      lines
        .map((line) => line.match(/^-\s*([^:：]+)\s*[:：]\s*(.*)$/))
        .filter(Boolean)
        .map((match) => [match[1].trim(), match[2].trim()]),
    );

    return {
      title,
      project: fields["关联项目"] || title,
      status: fields["当前状态"] || "待确认",
      nextStep: fields["下一步"] || "",
    };
  });
}

function projectAliases(project) {
  const normalized = normalize(project);
  const aliases = new Set([normalized]);

  if (normalized === "personalscheduler") {
    aliases.add("dailyschedule");
    aliases.add("personalscheduler");
  }

  return aliases;
}

function isPersonalScheduler(project) {
  return projectAliases(project).has("personalscheduler");
}

function displayCwd(cwd, task) {
  if (isPersonalScheduler(task.project) && normalize(cwd).includes("usersmacprojsdailyschedule")) {
    return personalSchedulerPath;
  }

  return cwd || "";
}

function displaySourceProject(session, task) {
  if (isPersonalScheduler(task.project)) {
    return "Personal Scheduler";
  }

  return session.project || basename(session.cwd || "");
}

function normalizeSnapshotText(text, task) {
  if (!isPersonalScheduler(task.project)) {
    return text;
  }

  return String(text || "")
    .replaceAll("/Users/mac/projs/dailySchedule", personalSchedulerPath)
    .replace(/\bdailySchedule\b/g, "Personal Scheduler");
}

function matchTask(session, tasks) {
  const sessionValues = [
    session.project,
    basename(session.cwd || ""),
    session.cwd || "",
    session.progress?.latest_user_request || "",
    session.progress?.latest_assistant_final || "",
  ].map(normalize);

  return tasks.find((task) => {
    const aliases = projectAliases(task.project);
    return sessionValues.some((value) => Array.from(aliases).some((alias) => alias && value.includes(alias)));
  });
}

function runCollector(args) {
  if (!existsSync(collectorScript)) {
    throw new Error(`Collector script not found: ${collectorScript}`);
  }

  const raw = execFileSync("python3", [
    collectorScript,
    "--date",
    args.date,
    "--timezone",
    args.timezone,
    "--format",
    "json",
    "--max-chars",
    "700",
  ]);

  return JSON.parse(raw.toString("utf8"));
}

function latestTime(session) {
  const times = [...(session.entries || []), ...(session.commands || [])].map((entry) => entry.time).filter(Boolean);
  return times.sort().at(-1) || `${new Date().toISOString()}`;
}

function latestMessage(session) {
  return [...(session.entries || [])].sort((left, right) => String(left.time).localeCompare(String(right.time))).at(-1);
}

function formatSnapshot(session, task, date) {
  const statusKey = `${date}:${normalize(task.project || task.title)}`;
  const latestUser = compact(session.progress?.latest_user_request, 280);
  const latestAssistant = compact(session.progress?.latest_assistant_final, 320);
  const latest = latestMessage(session);
  const latestUserLooksSubstantive = latest?.kind === "user" && compact(latest.text, 320).length >= 40;
  const progressSummary = compact(session.progress?.progress_summary || session.progress?.status_summary, 520);
  const rawCurrentProgress =
    progressSummary ||
    (latestUserLooksSubstantive
      ? `最新请求: ${compact(latest.text, 320)}`
      : latestAssistant || latestUser || "已采集到目标日期内的 Codex 会话活动。");
  const currentProgress = normalizeSnapshotText(rawCurrentProgress, task);
  const nextStep = compact(task.nextStep, 260) || "按当前事项计划继续推进。";
  const time = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(latestTime(session)));

  const markdown = [
    `#### ${task.project}`,
    "",
    "- 类型: 做到了什么状态",
    `- 关联事项: ${task.title}`,
    `- 更新时间: ${time}`,
    `- 当前进展: ${currentProgress}`,
    `- 下一步: ${nextStep}`,
    `- 状态恢复提示: 来源项目 ${displaySourceProject(session, task)}，会话 ${session.id}，cwd=${displayCwd(session.cwd, task)}`,
    "- 采集来源: codex-progress-collector",
    `- 状态键: ${statusKey}`,
  ].join("\n");

  return { project: task.project, statusKey, time, markdown };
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

function upsertSnapshotInDay(dayBody, snapshot) {
  const heading = `#### ${snapshot.project}`;
  const start = dayBody.indexOf(`\n\n${heading}`);
  const normalizedStart = start === -1 && dayBody.trimStart().startsWith(heading) ? dayBody.indexOf(heading) : start;

  if (normalizedStart !== -1) {
    const blockStart = start === -1 ? normalizedStart : start + 2;
    const nextBlock = dayBody.slice(blockStart + heading.length).search(/\n####\s+/);
    const blockEnd = nextBlock === -1 ? dayBody.length : blockStart + heading.length + nextBlock;
    const existingBlock = dayBody.slice(blockStart, blockEnd);
    if (existingBlock.includes("codex-state-summarizer") && !snapshot.markdown.includes("codex-state-summarizer")) {
      return dayBody;
    }
    return `${dayBody.slice(0, blockStart)}${snapshot.markdown}${dayBody.slice(blockEnd)}`;
  }

  const summaryStart = dayBody.indexOf("\n\n#### 当日总结");
  if (summaryStart !== -1) {
    return `${dayBody.slice(0, summaryStart).trimEnd()}\n\n${snapshot.markdown}${dayBody.slice(summaryStart)}`;
  }

  return `${dayBody.trimEnd()}\n\n${snapshot.markdown}\n\n${defaultDailySummary()}`;
}

function insertSnapshots(markdown, snapshots, date) {
  if (!snapshots.length) return markdown;

  const section = splitSection(markdown, statusHeading);
  if (!section) {
    const dayBody = snapshots.map((snapshot) => snapshot.markdown).join("\n\n");
    return `${markdown.trim()}\n\n${statusHeading}\n\n### ${date}\n\n${dayBody}\n\n${defaultDailySummary()}\n`;
  }

  let body = section.body.replace(/\n\n暂无记录。\s*$/, "");
  const dayRange = findDayRange(body, date);

  if (!dayRange) {
    const dayBody = `${snapshots.map((snapshot) => snapshot.markdown).join("\n\n")}\n\n${defaultDailySummary()}`;
    body = `\n\n### ${date}\n\n${dayBody}${body.trim() ? `\n${body}` : ""}`;
    return `${section.prefix}${body}${section.suffix}`;
  }

  const nextDayBody = snapshots.reduce((current, snapshot) => upsertSnapshotInDay(current, snapshot), dayRange.dayBody);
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
  const tasks = parseTasks(markdown);
  const evidence = runCollector(args);
  const matched = evidence.sessions.map((session) => ({ session, task: matchTask(session, tasks) })).filter((item) => item.task);
  const latestByProject = new Map();

  for (const item of matched) {
    const key = normalize(item.task.project || item.task.title);
    const current = latestByProject.get(key);
    if (!current || latestTime(item.session) > latestTime(current.session)) {
      latestByProject.set(key, item);
    }
  }

  const snapshots = Array.from(latestByProject.values()).map((item) => formatSnapshot(item.session, item.task, args.date));

  if (args.dryRun) {
    console.log(JSON.stringify({ planPath, matched: matched.length, snapshots }, null, 2));
    return;
  }

  if (!snapshots.length) {
    console.log(`No new progress snapshots for ${weekId}.`);
    return;
  }

  writeFileSync(planPath, insertSnapshots(markdown, snapshots, args.date), "utf8");
  console.log(`Upserted ${snapshots.length} progress snapshot(s) into ${planPath}.`);
}

main();
