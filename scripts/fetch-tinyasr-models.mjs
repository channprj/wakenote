#!/usr/bin/env node
// Puts the Tiny ASR models into src-tauri/resources/tinyasr, from where Tauri
// bundles them into the app. They are too large for Git, so each computer
// downloads them once into a cache that all its checkouts share.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const REVISION = '0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239';
const SOURCE = `https://huggingface.co/TelegramMessenger/TinyASR/resolve/${REVISION}/models`;

// SHA-256 of each uncompressed file.
const MODELS = {
  'ko.tzf': 'e35c44fd5da9f41daed7a7a2f18ef5cf3c00946a828de698258a28dce367dc4b',
  'en-ru-uk.tzf': '78ab8bfdf294829dcc804ec9403283bb9ce4e69483ea59812c49ea5934b7ee69',
  'ja.tzf': 'a26b9d0a81371d26fd8bb53feff6488051496d9843da86a74f5838dc560b6da8',
  'zh.tzf': '77e634e6b16298862169df056b9f279dc9d4fd13f982eccc4f690c86a35e1bdd',
  'en-es-it-pt.tzf': '93d31b5893148bc52012611ad0075fd84d1b51eee5b32bac8fca39fa1c8afdf3',
  'fr-de.tzf': '18d414e8063fc51930fde88790432d1072043f8a23962c494371471d3cdbb4dc',
  'vi.tzf': '6c4f2ad58ad6444bae8c636c98d0ed6ef8305f266bac5769d948dcb366ade31f',
  'tinylid.bin': 'fd4535843d26625a3267b5ca269e145007c62188da718672930bb409653e64bc',
  'silero_vad.onnx': 'f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31',
};
const MAX_MODEL_BYTES = 100 * 1024 * 1024;

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const destination = path.join(projectRoot, 'src-tauri', 'resources', 'tinyasr');
const cache = path.join(os.homedir(), '.cache', 'wakenote', 'tinyasr', REVISION);

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const isIntact = (file, checksum) =>
  fs.existsSync(file) && sha256(fs.readFileSync(file)) === checksum;

function writeAtomically(file, write) {
  const pending = `${file}.${process.pid}.part`;
  try {
    write(pending);
    fs.renameSync(pending, file);
  } finally {
    fs.rmSync(pending, { force: true });
  }
}

function download(name, checksum) {
  console.log(`==> Downloading Tiny ASR model ${name}`);
  // curl, unlike Node, trusts the certificates in the macOS keychain.
  const result = spawnSync(
    'curl',
    ['-fsSL', '--retry', '3', '--max-filesize', String(MAX_MODEL_BYTES), `${SOURCE}/${name}.gz`],
    { maxBuffer: MAX_MODEL_BYTES, stdio: ['ignore', 'pipe', 'inherit'] },
  );
  if (result.error || result.status !== 0) {
    throw new Error(`could not download ${name}.gz`);
  }
  const bytes = gunzipSync(result.stdout, { maxOutputLength: MAX_MODEL_BYTES });
  if (sha256(bytes) !== checksum) {
    throw new Error(`${name} does not match its checksum`);
  }
  writeAtomically(path.join(cache, name), (file) => fs.writeFileSync(file, bytes));
}

try {
  fs.mkdirSync(cache, { recursive: true });
  // Tauri bundles everything in the folder, also what an interrupted copy left.
  for (const name of fs.readdirSync(destination)) {
    if (name.endsWith('.part')) fs.rmSync(path.join(destination, name));
  }
  for (const [name, checksum] of Object.entries(MODELS)) {
    const file = path.join(destination, name);
    if (isIntact(file, checksum)) continue;
    const cached = path.join(cache, name);
    if (!isIntact(cached, checksum)) download(name, checksum);
    writeAtomically(file, (pending) =>
      fs.copyFileSync(cached, pending, fs.constants.COPYFILE_FICLONE),
    );
  }
} catch (error) {
  console.error(`error: Tiny ASR models are not ready: ${error.message}`);
  process.exit(1);
}
