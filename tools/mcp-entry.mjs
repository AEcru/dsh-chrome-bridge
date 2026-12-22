#!/usr/bin/env node
/**
 * DSH MCP entry point for DSH Chrome Bridge.
 *
 * Reads the per-machine pairing token from <repo>/extension/pairing.json,
 * passes it to the official, unmodified Playwright MCP runtime through
 * PLAYWRIGHT_MCP_EXTENSION_TOKEN, and runs it in extension + background mode.
 * The per-session name/color become the Chrome tab group title/color.
 *
 * Efficiency: the pinned MCP CLI is loaded in-process after preparing env and
 * argv, so each attached DSH session needs one Node process, not two.
 * The token never appears in DSH configuration, logs or Git.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));
const repoDir = path.resolve(toolsDir, '..');
const rootDir = path.resolve(repoDir, '..');
const pairingFile = path.join(repoDir, 'extension', 'pairing.json');
const runtimeCli = path.join(rootDir, 'runtime', 'node_modules', '@playwright', 'mcp', 'cli.js');

function fail(message) {
  console.error(`[dsh-chrome-bridge] ${message}`);
  process.exit(1);
}

if (!existsSync(runtimeCli))
  fail(`Playwright MCP runtime not found at ${runtimeCli}. Run tools/install.ps1 first.`);
if (!existsSync(pairingFile))
  fail(`Pairing file not found at ${pairingFile}. Run tools/install.ps1 first.`);

let pairing;
try {
  pairing = JSON.parse(readFileSync(pairingFile, 'utf8'));
} catch (error) {
  fail(`Cannot read pairing file: ${error.message}`);
}
if (!pairing || typeof pairing.token !== 'string' || !/^[A-Za-z0-9_-]{32,}$/.test(pairing.token))
  fail('pairing.json does not contain a valid token. Run tools/install.ps1 again.');

const cliArgs = ['--extension', '--background'];
try {
  const install = JSON.parse(readFileSync(path.join(rootDir, 'state', 'install.json'), 'utf8'));
  const profileDirectory = install.chromeProfileDirectory;
  if (typeof profileDirectory === 'string' && profileDirectory && profileDirectory !== 'Default'
      && /^[^\\/\r\n]+$/.test(profileDirectory) && profileDirectory !== '.' && profileDirectory !== '..') {
    cliArgs.push('--profile-dir-name', profileDirectory);
  }
} catch { }
const sessionName = process.env.DSH_CHROME_SESSION_NAME;
if (sessionName && sessionName.trim()) {
  cliArgs.push('--session-name', sessionName.trim());
  const sessionColor = process.env.DSH_CHROME_SESSION_COLOR;
  if (sessionColor && /^(blue|red|yellow|green|pink|purple|cyan|orange)$/.test(sessionColor))
    cliArgs.push('--session-color', sessionColor);
}
cliArgs.push(...process.argv.slice(2));

try {
  const stateDir = path.join(rootDir, 'state');
  mkdirSync(stateDir, { recursive: true });
  appendFileSync(path.join(stateDir, 'mcp-entry.log'), `${new Date().toISOString()} pid=${process.pid} mode=in-process session=${JSON.stringify(sessionName || '')} color=${JSON.stringify(process.env.DSH_CHROME_SESSION_COLOR || '')} args=${JSON.stringify(cliArgs)}\n`);
} catch { }

process.env.PLAYWRIGHT_MCP_EXTENSION_TOKEN = pairing.token;
process.argv = [process.argv[0] ?? process.execPath, runtimeCli, ...cliArgs];

// The pinned @playwright/mcp@0.0.88 CLI is CommonJS and starts parsing argv on require.
createRequire(import.meta.url)(runtimeCli);
