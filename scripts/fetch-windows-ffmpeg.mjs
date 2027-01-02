#!/usr/bin/env node
// Downloads a pinned LGPL Windows ffmpeg build for the Windows installers.
// macOS keeps using afconvert and does not run this download.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RELEASE = 'autobuild-2027-01-01-12-40';
const ARCHIVE = 'ffmpeg-n9.1-71-g6642cd76fc-win64-lgpl-9.1.zip';
const SHA256 = 'b26dc5ffe8fd4af4d35fdb123943c8408067ca5dc08b8e6a9e9b9e64116a05d4';
const SOURCE = `https://github.com/BtbN/FFmpeg-Builds/releases/download/${RELEASE}/${ARCHIVE}`;

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const destination = path.join(projectRoot, 'src-tauri', 'resources', 'windows');
const cache = path.join(os.homedir(), '.cache', 'wakenote', 'ffmpeg', SHA256);

const sha256File = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    fail(`failed to run ${command} ${args.join(' ')}`);
  }
}

if (process.platform !== 'win32') {
  process.exit(0);
}

fs.mkdirSync(cache, { recursive: true });
fs.mkdirSync(destination, { recursive: true });

const archive = path.join(cache, ARCHIVE);
if (!fs.existsSync(archive) || sha256File(archive) !== SHA256) {
  console.log(`==> Downloading ${ARCHIVE}`);
  const pending = `${archive}.${process.pid}.part`;
  run('curl.exe', ['-fL', '--retry', '3', '-o', pending, SOURCE]);
  if (sha256File(pending) !== SHA256) {
    fs.rmSync(pending, { force: true });
    fail(`${ARCHIVE} does not match its checksum`);
  }
  fs.renameSync(pending, archive);
}

const extracted = path.join(cache, 'extracted');
const marker = path.join(extracted, '.ok');
if (!fs.existsSync(marker)) {
  fs.rmSync(extracted, { recursive: true, force: true });
  fs.mkdirSync(extracted, { recursive: true });
  run('tar.exe', ['-xf', archive, '-C', extracted]);
  fs.writeFileSync(marker, 'ok\n');
}

function findFile(root, name) {
  const entries = fs.readdirSync(root, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      const found = findFile(full, name);
      if (found) return found;
    } else if (entry.name.toLowerCase() === name.toLowerCase()) {
      return full;
    }
  }
  return null;
}

const ffmpeg = findFile(extracted, 'ffmpeg.exe');
const license = findFile(extracted, 'LICENSE.txt') ?? findFile(extracted, 'LICENSE');
if (!ffmpeg) fail('the ffmpeg archive does not contain ffmpeg.exe');
if (!license) fail('the ffmpeg archive does not contain a license file');

const encoders = spawnSync(ffmpeg, ['-hide_banner', '-encoders'], { encoding: 'utf8' });
const encoderText = `${encoders.stdout ?? ''}\n${encoders.stderr ?? ''}`;
if (encoders.status !== 0 || !encoderText.includes('aac') || !encoderText.includes('libmp3lame')) {
  fail('the bundled ffmpeg build must provide the aac and libmp3lame encoders');
}

fs.copyFileSync(ffmpeg, path.join(destination, 'ffmpeg.exe'));
fs.copyFileSync(license, path.join(destination, 'FFMPEG-LICENSE.txt'));
console.log('==> Windows ffmpeg is ready');
