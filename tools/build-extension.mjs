#!/usr/bin/env node
/**
 * Build the DSH Chrome Bridge unpacked extension.
 *
 * The build is deterministic for identical sources:
 *   1. hash manifest/package/src -> buildId (used for self-update detection)
 *   2. run Vite in extension-src
 *   3. publish the result to repo/extension while preserving the per-machine
 *      git-ignored extension/pairing.json.
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(repo, 'extension-src');
const distDir = path.join(srcDir, 'dist');
const outDir = path.join(repo, 'extension');

const manifest = JSON.parse(readFileSync(path.join(srcDir, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(path.join(srcDir, 'package.json'), 'utf8'));
if (manifest.version !== pkg.version) {
  console.error(`[build] version mismatch: manifest=${manifest.version} package=${pkg.version}`);
  process.exit(1);
}

function listSourceFiles(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    if (name === 'node_modules' || name === 'dist' || name === '.DS_Store')
      continue;
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory())
      out.push(...listSourceFiles(full, base));
    else if (st.isFile())
      out.push(path.relative(base, full).replaceAll(path.sep, '/'));
  }
  return out;
}

const hash = createHash('sha256');
const hashed = [
  ...listSourceFiles(path.join(srcDir, 'src')).map(file => `src/${file}`),
  ...listSourceFiles(path.join(srcDir, 'icons')).map(file => `icons/${file}`),
  'manifest.json',
  'package.json',
].sort();
for (const rel of hashed) {
  hash.update(rel);
  hash.update('\0');
  hash.update(readFileSync(path.join(srcDir, rel)));
  hash.update('\0');
}
const digest = hash.digest('hex').slice(0, 12);
const buildId = `${manifest.version}+${digest}`;
const buildInfo = {
  schemaVersion: 1,
  name: 'dsh-chrome-bridge',
  displayName: 'DSH Chrome Bridge',
  version: manifest.version,
  buildId,
  upstream: 'playwright-extension@0.7.0',
  protocolVersions: [2, 3],
};

const viteDir = path.join(srcDir, 'node_modules', 'vite');
if (!existsSync(viteDir)) {
  console.error('[build] vite is not installed. Run: npm ci --prefix extension-src --ignore-scripts');
  process.exit(1);
}
const vitePkg = JSON.parse(readFileSync(path.join(viteDir, 'package.json'), 'utf8'));
const viteBinRel = typeof vitePkg.bin === 'string' ? vitePkg.bin : vitePkg.bin.vite;
const viteBin = path.resolve(viteDir, viteBinRel);
if (!existsSync(viteBin)) {
  console.error(`[build] vite binary not found at ${viteBin}`);
  process.exit(1);
}

console.log(`[build] DSH Chrome Bridge ${buildId}`);
rmSync(distDir, { recursive: true, force: true });
const result = spawnSync(process.execPath, [viteBin, 'build', '--config', 'vite.config.mts'], {
  cwd: srcDir,
  stdio: 'inherit',
  env: { ...process.env, DSH_BRIDGE_BUILD_ID: buildId, DSH_BRIDGE_VERSION: manifest.version },
});
if (result.error) {
  console.error(result.error);
  process.exit(1);
}
if (result.status !== 0) {
  console.error(`[build] vite exited with ${result.status}`);
  process.exit(result.status ?? 1);
}

for (const rel of ['manifest.json', 'lib/background.js', 'lib/ui/connect.js', 'lib/ui/manage.js', 'connect.html', 'manage.html']) {
  if (!existsSync(path.join(distDir, rel))) {
    console.error(`[build] expected output missing: ${rel}`);
    process.exit(1);
  }
}

const infoJson = `${JSON.stringify(buildInfo, null, 2)}\n`;
writeFileSync(path.join(distDir, 'build-info.json'), infoJson);
if (existsSync(outDir)) {
  for (const name of readdirSync(outDir)) {
    if (name === 'pairing.json')
      continue;
    rmSync(path.join(outDir, name), { recursive: true, force: true });
  }
}
mkdirSync(outDir, { recursive: true });
cpSync(distDir, outDir, { recursive: true });
writeFileSync(path.join(outDir, 'build-info.json'), infoJson);
console.log(`[build] published ${path.relative(repo, outDir)} (${buildInfo.buildId})`);
