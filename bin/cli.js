#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const os = require("os");
const { execSync } = require("child_process");

const CLAUDE_DIR = path.join(os.homedir(), ".claude");
const HOOKS_DIR = path.join(CLAUDE_DIR, "hooks");
const HANDOFF_DIR = path.join(CLAUDE_DIR, "autohandoff");
const SETTINGS_PATH = path.join(CLAUDE_DIR, "settings.json");
const SRC_HOOKS = path.join(__dirname, "..", "hooks");

const PRE_COMPACT_CMD = "~/.claude/hooks/pre-compact.sh";
const POST_COMPACT_CMD = "~/.claude/hooks/post-compact.sh";

function log(msg) {
  console.log(msg);
}

function logOk(msg) {
  console.log(`  [OK] ${msg}`);
}

function logErr(msg) {
  console.error(`  [ERR] ${msg}`);
}

// --- install ---

function install() {
  log("\n=== Auto-Handoff Installer ===\n");

  // Check python3
  try {
    execSync("python3 --version", { stdio: "pipe" });
  } catch {
    logErr("python3 not found. Auto-handoff requires python3 (pre-installed on macOS).");
    process.exit(1);
  }

  // Create directories
  fs.mkdirSync(HOOKS_DIR, { recursive: true });
  fs.mkdirSync(HANDOFF_DIR, { recursive: true });

  // Copy hook scripts
  for (const name of ["pre-compact.sh", "post-compact.sh"]) {
    const src = path.join(SRC_HOOKS, name);
    const dst = path.join(HOOKS_DIR, name);
    fs.copyFileSync(src, dst);
    fs.chmodSync(dst, 0o755);
  }
  logOk("Hook scripts installed to " + HOOKS_DIR);

  // Merge into settings.json
  let settings = {};
  if (fs.existsSync(SETTINGS_PATH)) {
    try {
      settings = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf-8"));
    } catch {
      logErr("Failed to parse " + SETTINGS_PATH + ". Fix it manually and retry.");
      process.exit(1);
    }
  }

  if (!settings.hooks) settings.hooks = {};

  // PreCompact
  const preEntry = { matcher: "", hooks: [{ type: "command", command: PRE_COMPACT_CMD }] };
  const preList = settings.hooks.PreCompact || [];
  const hasPreCompact = preList.some((e) =>
    (e.hooks || []).some((h) => h.command === PRE_COMPACT_CMD)
  );
  if (!hasPreCompact) {
    preList.push(preEntry);
    settings.hooks.PreCompact = preList;
  }

  // SessionStart
  const postEntry = { matcher: "compact", hooks: [{ type: "command", command: POST_COMPACT_CMD }] };
  const ssList = settings.hooks.SessionStart || [];
  const hasSessionStart = ssList.some((e) =>
    (e.hooks || []).some((h) => h.command === POST_COMPACT_CMD)
  );
  if (!hasSessionStart) {
    ssList.push(postEntry);
    settings.hooks.SessionStart = ssList;
  }

  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2) + "\n");
  logOk("Hooks registered in " + SETTINGS_PATH);

  log("\n=== Installation Complete ===\n");
  log("Test: run /compact in Claude Code, then ask 'what was my last question?'\n");
}

// --- uninstall ---

function uninstall() {
  log("\n=== Auto-Handoff Uninstaller ===\n");

  // Remove hook scripts
  for (const name of ["pre-compact.sh", "post-compact.sh"]) {
    const p = path.join(HOOKS_DIR, name);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  logOk("Removed hook scripts");

  // Remove handoff data
  if (fs.existsSync(HANDOFF_DIR)) {
    fs.rmSync(HANDOFF_DIR, { recursive: true });
    logOk("Removed handoff data");
  }

  // Remove hooks from settings.json
  if (fs.existsSync(SETTINGS_PATH)) {
    try {
      const settings = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf-8"));
      const hooks = settings.hooks || {};

      if (hooks.PreCompact) {
        hooks.PreCompact = hooks.PreCompact.filter(
          (e) => !(e.hooks || []).some((h) => h.command && h.command.endsWith("pre-compact.sh"))
        );
        if (!hooks.PreCompact.length) delete hooks.PreCompact;
      }

      if (hooks.SessionStart) {
        hooks.SessionStart = hooks.SessionStart.filter(
          (e) => !(e.hooks || []).some((h) => h.command && h.command.endsWith("post-compact.sh"))
        );
        if (!hooks.SessionStart.length) delete hooks.SessionStart;
      }

      fs.writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2) + "\n");
      logOk("Removed hooks from settings.json");
    } catch {
      logErr("Failed to update settings.json");
    }
  }

  log("\n=== Uninstall Complete ===\n");
}

// --- status ---

function status() {
  log("\n=== Auto-Handoff Status ===\n");

  // Check hook scripts exist
  const preExists = fs.existsSync(path.join(HOOKS_DIR, "pre-compact.sh"));
  const postExists = fs.existsSync(path.join(HOOKS_DIR, "post-compact.sh"));
  log(`  pre-compact.sh:  ${preExists ? "installed" : "missing"}`);
  log(`  post-compact.sh: ${postExists ? "installed" : "missing"}`);

  // Check settings.json hooks
  let preRegistered = false;
  let postRegistered = false;
  if (fs.existsSync(SETTINGS_PATH)) {
    try {
      const settings = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf-8"));
      const hooks = settings.hooks || {};
      preRegistered = (hooks.PreCompact || []).some((e) =>
        (e.hooks || []).some((h) => h.command && h.command.endsWith("pre-compact.sh"))
      );
      postRegistered = (hooks.SessionStart || []).some((e) =>
        (e.hooks || []).some((h) => h.command && h.command.endsWith("post-compact.sh"))
      );
    } catch {}
  }
  log(`  PreCompact hook:  ${preRegistered ? "registered" : "not registered"}`);
  log(`  SessionStart hook: ${postRegistered ? "registered" : "not registered"}`);

  // Check python3
  let python3 = false;
  try {
    execSync("python3 --version", { stdio: "pipe" });
    python3 = true;
  } catch {}
  log(`  python3:          ${python3 ? "available" : "missing"}`);

  // Recent handoffs
  if (fs.existsSync(HANDOFF_DIR)) {
    const files = fs.readdirSync(HANDOFF_DIR).filter((f) => f.endsWith(".json"));
    if (files.length > 0) {
      const latest = files
        .map((f) => ({ name: f, mtime: fs.statSync(path.join(HANDOFF_DIR, f)).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime)[0];
      const ago = Math.round((Date.now() - latest.mtime) / 60000);
      log(`  Last handoff:     ${ago < 60 ? ago + "m ago" : Math.round(ago / 60) + "h ago"} (${files.length} total)`);
    } else {
      log("  Last handoff:     none yet");
    }
  } else {
    log("  Last handoff:     none yet");
  }

  // Overall
  const ok = preExists && postExists && preRegistered && postRegistered && python3;
  log(`\n  Status: ${ok ? "OK - ready" : "INCOMPLETE - run 'npx claude-auto-handoff install'"}\n`);
}

// --- main ---

const cmd = process.argv[2];

switch (cmd) {
  case "install":
    install();
    break;
  case "uninstall":
  case "remove":
    uninstall();
    break;
  case "status":
    status();
    break;
  default:
    log("\nclaude-auto-handoff - Prevent context loss during Claude Code compact\n");
    log("Usage:");
    log("  npx claude-auto-handoff install     Install hooks");
    log("  npx claude-auto-handoff uninstall    Remove hooks");
    log("  npx claude-auto-handoff status       Check installation\n");
    break;
}
