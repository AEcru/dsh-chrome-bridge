/**
 * DSH Chrome Bridge — native per-Session adapter for DeepSeek Harness.
 *
 * For each DSH Agent that starts a model step, this plugin mounts one
 * official @deepseek-ai/dsh-mcp-client (resolved from the running DSH
 * installation, so module identity stays intact) in that Agent's scope.
 * The client launches the pinned Playwright MCP in-process through
 * tools/mcp-entry.mjs with DSH_CHROME_SESSION_NAME set to the DSH session
 * title, so the extension gives that session its own background tab group
 * named after the session.
 *
 * Efficiency controls:
 *  - lazy attach at agent/pre-step (no processes for untouched sessions)
 *  - idle sessions are released after install.json idleDisposeMs
 *    (installer default: 1 minute); releasing removes their Chrome tab group
 *    and closes bridge-created tabs while keeping user-adopted tabs open
 *  - the next turn lazily reattaches with a fresh tab group
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const name = 'dsh-chrome-bridge';
export const inject = ['agents', 'tools'];

const bundleDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(bundleDir);
const logFile = path.join(root, 'state', 'native-plugin.log');
const COLORS = ['blue', 'green', 'orange', 'purple', 'cyan', 'pink', 'red', 'yellow'];
let mcpModulePromise;
let colorCounter = 0;

function diag(message) {
  try {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.appendFileSync(logFile, `${new Date().toISOString()} ${message}\n`);
  } catch { }
}

async function loadMcpClient() {
  if (!mcpModulePromise) {
    mcpModulePromise = (async () => {
      const candidates = [];
      const rel = ['dsh', 'node_modules', '@deepseek-ai', 'dsh-mcp-client', 'lib', 'index.js'];
      if (process.env.DSH_INSTALL_DIR)
        candidates.push(path.resolve(process.env.DSH_INSTALL_DIR, '..', 'dsh-mcp-client', 'lib', 'index.js'));
      if (process.resourcesPath)
        candidates.push(path.join(process.resourcesPath, 'app.asar', ...rel));
      candidates.push(path.join(path.dirname(process.execPath), 'resources', 'app.asar', ...rel));
      const entry = candidates.find(candidate => fs.existsSync(candidate));
      if (!entry)
        throw new Error(`在正在运行的 DSH 安装中未找到 dsh-mcp-client；已尝试：${candidates.join(' | ')}`);
      diag(`resolved @deepseek-ai/dsh-mcp-client -> ${entry}`);
      return await import(pathToFileURL(entry).href);
    })();
  }
  return await mcpModulePromise;
}

function readInstall() {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'state', 'install.json'), 'utf8'));
  } catch (error) {
    throw new Error(`无法读取 state/install.json：${error.message}`);
  }
}

function sessionLabel(ctx, agent) {
  let title;
  try { title = ctx.get('sessionTitle')?.get(agent.session)?.title; } catch (error) { diag(`sessionTitle.get failed: ${String(error)}`); }
  const fallback = `DSH ${String(agent.id).slice(0, 8)}`;
  return { label: String(title || fallback).replace(/\s+/g, ' ').trim().slice(0, 80) || fallback, hasTitle: Boolean(title) };
}

export async function apply(ctx) {
  diag('apply() entered');
  const states = new Map();
  const installForTiming = fs.existsSync(path.join(root, 'state', 'install.json')) ? readInstall() : {};
  const idleDisposeMs = Number.isFinite(installForTiming.idleDisposeMs) ? installForTiming.idleDisposeMs : 60000;

  function clearIdleTimer(state) {
    if (state && state.idleTimer) {
      clearTimeout(state.idleTimer);
      state.idleTimer = undefined;
    }
  }

  async function release(agent, reason) {
    const state = states.get(agent);
    if (!state)
      return;
    states.delete(agent);
    clearIdleTimer(state);
    try {
      if (state.promise)
        await state.promise;
      await state.instance?.dispose();
      diag(`released agent=${agent.id} reason=${reason}`);
    } catch (error) {
      diag(`release failed agent=${String(agent && agent.id)} reason=${reason}: ${String(error)}`);
    }
  }

  function scheduleIdle(agent) {
    const state = states.get(agent);
    if (!state || state.status !== 'ready' || idleDisposeMs <= 0)
      return;
    clearIdleTimer(state);
    state.idleTimer = setTimeout(() => { void release(agent, 'idle-timeout'); }, idleDisposeMs);
    state.idleTimer.unref?.();
  }

  async function attach(agent, signal) {
    const existing = states.get(agent);
    if (existing) {
      if (existing.promise && existing.status === 'starting')
        await existing.promise;
      return;
    }
    const state = { status: 'starting' };
    states.set(agent, state);
    const color = COLORS[colorCounter++ % COLORS.length];
    state.promise = (async () => {
      try {
        const McpClient = await loadMcpClient();
        const install = readInstall();
        const { label, hasTitle } = sessionLabel(ctx, agent);
        let cwd = install.repo;
        try {
          const wd = ctx.get('workingDirectory');
          const effectiveSignal = signal || new AbortController().signal;
          if (wd && typeof wd.ensure === 'function')
            cwd = await wd.ensure(agent, effectiveSignal);
        } catch (error) {
          diag(`workingDirectory.ensure failed, using repo: ${String(error)}`);
        }
        diag(`attaching agent=${agent.id} status=${agent.status} label=${JSON.stringify(label)} hasTitle=${hasTitle} color=${color}`);
        const host = new McpClient.McpClientHost(agent.ctx.isolate('mcpClientHost'));
        const config = McpClient.Config({
          transport: 'stdio',
          serverName: 'dsh-chrome',
          command: install.nodePath,
          args: [path.join(install.repo, 'tools', 'mcp-entry.mjs')],
          env: {
            DSH_CHROME_SESSION_NAME: label,
            DSH_CHROME_SESSION_COLOR: color,
          },
          cwd,
          toolCallTimeoutMs: 120000,
          failOnStartupError: true,
          toolLoading: 'eager',
          reconnect: { enabled: false },
        });
        const instance = host.mount(config);
        state.instance = instance;
        await instance.ready;
        state.status = 'ready';
        diag(`agent=${agent.id} MCP client ready (label=${label})`);
        if (agent.status === 'idle')
          scheduleIdle(agent);
      } catch (error) {
        states.delete(agent);
        state.status = 'failed';
        diag(`attach failed agent=${String(agent && agent.id)}: ${error && error.stack ? error.stack : String(error)}`);
      }
    })();
    await state.promise;
  }

  ctx.effect(() => async () => {
    diag(`plugin unloading; disposing ${states.size} agent clients`);
    for (const agent of [...states.keys()])
      await release(agent, 'plugin-unload');
  });

  ctx.on('agent/pre-step', async (payload, next) => {
    try {
      const state = states.get(payload.agent);
      if (state)
        clearIdleTimer(state);
      await attach(payload.agent, payload.signal);
    } catch (error) {
      diag(`pre-step attach error: ${String(error)}`);
    }
    return next();
  });

  ctx.on('agent/status', ({ agent, status }) => {
    const state = states.get(agent);
    if (!state)
      return;
    if (status === 'running')
      clearIdleTimer(state);
    else if (status === 'idle')
      scheduleIdle(agent);
  });

  // A turn already running during a hot reload never fires pre-step again.
  try {
    const live = ctx.agents.list ? ctx.agents.list() : [];
    const running = live.filter(agent => agent.status === 'running');
    diag(`existing live agents: ${live.length}; running: ${running.length}; idleDisposeMs=${idleDisposeMs}`);
    for (const agent of running)
      void attach(agent, undefined);
  } catch (error) {
    diag(`listing live agents failed: ${String(error)}`);
  }

  ctx.on('agent/disposed', async ({ agent }) => {
    await release(agent, 'agent-disposed');
  });
}
