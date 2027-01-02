#!/usr/bin/env node
// Copies the sherpa-onnx runtime DLLs next to the files Tauri bundles on Windows.
// WiX already picks these DLLs up from the Cargo output directory; NSIS does not.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DLLS = [
  'sherpa-onnx-c-api.dll',
  'sherpa-onnx-cxx-api.dll',
  'onnxruntime.dll',
  'onnxruntime_providers_shared.dll',
];

if (process.platform !== 'win32') {
  process.exit(0);
}

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const profile = process.env.TAURI_ENV_DEBUG === 'true' ? 'debug' : 'release';
const profileDir = path.join(projectRoot, 'src-tauri', 'target', profile);
const destination = path.join(projectRoot, 'src-tauri', 'resources', 'windows');

fs.mkdirSync(destination, { recursive: true });

const missing = [];
for (const name of DLLS) {
  const source = [profileDir, path.join(profileDir, 'deps')]
    .map((dir) => path.join(dir, name))
    .find((candidate) => fs.existsSync(candidate));
  if (!source) {
    missing.push(name);
    continue;
  }
  fs.copyFileSync(source, path.join(destination, name));
}

if (missing.length > 0) {
  console.error(`error: Windows bundle is missing runtime DLLs: ${missing.join(', ')}`);
  process.exit(1);
}

const ffmpeg = path.join(destination, 'ffmpeg.exe');
if (!fs.existsSync(ffmpeg)) {
  console.error('error: Windows bundle is missing resources/windows/ffmpeg.exe');
  process.exit(1);
}

console.log('==> Staged Windows runtime DLLs');
