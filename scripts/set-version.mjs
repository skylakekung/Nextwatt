#!/usr/bin/env node
/**
 * Sets the app version everywhere it is shown or shipped:
 *   package.json (root), app/package.json and package-lock.json → APP_VERSION in the app (via Vite)
 *   Android versionName, iOS MARKETING_VERSION → store / Settings version
 * and bumps the native build numbers (Android versionCode, iOS
 * CURRENT_PROJECT_VERSION), which must increase with every release.
 *
 *   npm run version:set -- 0.1.2
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) {
  console.error('usage: npm run version:set -- <major.minor.patch>');
  process.exit(1);
}

const edit = (rel, fn) => {
  const file = join(root, rel);
  const before = readFileSync(file, 'utf8');
  const after = fn(before);
  if (after === before) throw new Error(`${rel}: nothing changed (pattern not found or already ${version})`);
  writeFileSync(file, after);
  console.log(`✓ ${rel}`);
};

for (const rel of ['package.json', 'app/package.json']) {
  edit(rel, (s) => s.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`));
}

// Keep package-lock.json in step (root and the app workspace entries).
edit('package-lock.json', (s) => {
  const lock = JSON.parse(s);
  lock.version = version;
  lock.packages[''].version = version;
  lock.packages['app'].version = version;
  return JSON.stringify(lock, null, 2) + '\n';
});

let androidCode = 0;
edit('app/android/app/build.gradle', (s) =>
  s
    .replace(/versionCode (\d+)/, (_, n) => `versionCode ${(androidCode = Number(n) + 1)}`)
    .replace(/versionName "[^"]*"/, `versionName "${version}"`),
);

let iosBuild = 0;
edit('app/ios/App/App.xcodeproj/project.pbxproj', (s) => {
  const current = Math.max(...[...s.matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map((m) => Number(m[1])));
  iosBuild = current + 1;
  return s.replace(/CURRENT_PROJECT_VERSION = \d+;/g, `CURRENT_PROJECT_VERSION = ${iosBuild};`).replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`);
});

console.log(`\nVersion ${version} (Android versionCode ${androidCode}, iOS build ${iosBuild})`);
