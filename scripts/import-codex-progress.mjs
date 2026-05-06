#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const collectorScript = "/Users/mac/.codex/skills/codex-progress-collector/scripts/extract_codex_progress.py";
const statusHeading = "## 本周做到了什么状态";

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
  const importKey = `${date}:${session.id}`;
  const latestUser = compact(session.progress?.latest_user_request, 280);
  const latestAssistant = compact(session.progress?.latest_assistant_final, 320);
  const latest = latestMessage(session);
  const latestUserLooksSubstantive = latest?.kind === "user" && compact(latest.text, 320).length >= 40;
  const progressSummary = compact(session.progress?.progress_summary || session.progress?.status_summary, 520);
  const currentProgress =
    progressSummary ||
    (latestUserLooksSubstantive
      ? `最新请求: ${compact(latest.text, 320)}`
      : latestAssistant || latestUser || "已采集到目标日期内的 Codex 会话活动。");
  const nextStep = compact(task.nextStep, 260) || "按当前事项计划继续推进。";
  const time = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(latestTime(session)));

  return [
    `### ${date} ${time} - ${task.project}`,
    "",
    "- 类型: 做到了什么状态",
    `- 关联事项: ${task.title}`,
    `- 当前进展: ${currentProgress}`,
    `- 下一步: ${nextStep}`,
    `- 状态恢复提示: 来源项目 ${session.project || basename(session.cwd || "")}，会话 ${session.id}，cwd=${session.cwd}`,
    `- 原始输入: ${latestUser || "无可用用户输入摘要"}`,
    "- 采集来源: codex-progress-collector",
    `- 采集键: ${importKey}`,
  ].join("\n");
}

function insertSnapshots(markdown, snapshots) {
  if (!snapshots.length) return markdown;

  const replacement = snapshots.join("\n\n");
  if (markdown.includes(`${statusHeading}\n\n暂无记录。`)) {
    return markdown.replace(`${statusHeading}\n\n暂无记录。`, `${statusHeading}\n\n${replacement}`);
  }

  if (markdown.includes(statusHeading)) {
    return markdown.replace(statusHeading, `${statusHeading}\n\n${replacement}`);
  }

  return `${markdown.trim()}\n\n${statusHeading}\n\n${replacement}\n`;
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
  const existingKeys = new Set([...markdown.matchAll(/^- 采集键:\s*(.+)$/gm)].map((match) => match[1].trim()));
  const matched = evidence.sessions
    .map((session) => ({ session, task: matchTask(session, tasks) }))
    .filter((item) => item.task)
    .filter((item) => !existingKeys.has(`${args.date}:${item.session.id}`));
  const snapshots = matched.map((item) => formatSnapshot(item.session, item.task, args.date));

  if (args.dryRun) {
    console.log(JSON.stringify({ planPath, matched: matched.length, snapshots }, null, 2));
    return;
  }

  if (!snapshots.length) {
    console.log(`No new progress snapshots for ${weekId}.`);
    return;
  }

  writeFileSync(planPath, insertSnapshots(markdown, snapshots), "utf8");
  console.log(`Imported ${snapshots.length} progress snapshot(s) into ${planPath}.`);
}

main();
