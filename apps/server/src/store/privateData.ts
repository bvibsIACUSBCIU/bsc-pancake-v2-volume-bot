import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const appName = 'bsc-pancake-v2-volume-bot';
const instanceFiles = ['config.json', 'env-overrides.json', 'logs.jsonl', 'state.json', 'trades.jsonl', 'wallets.json'];

export function userDataDirectory(projectDir: string): string {
  const home = os.homedir();
  const projectId = createHash('sha256').update(projectDir).digest('hex').slice(0, 12);
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', appName, projectId);
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), appName, projectId);
  }
  const xdg = process.env.XDG_DATA_HOME;
  return path.join(xdg && path.isAbsolute(xdg) ? xdg : path.join(home, '.local', 'share'), appName, projectId);
}

export function ensurePrivateDirectory(dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() ||
      (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0))) {
    throw new Error(`数据目录必须由当前用户拥有，权限为 0700：${dir}`);
  }
}

export function writePrivateText(file: string, content: string): void {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function copyFiles(source: string, target: string, names: readonly string[]): void {
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (!names.includes(entry.name)) continue;
    if (!entry.isFile()) throw new Error(`旧数据文件格式无效：${entry.name}`);
    const dest = path.join(target, entry.name);
    fs.copyFileSync(path.join(source, entry.name), dest);
    fs.chmodSync(dest, 0o600);
  }
}

export function prepareDataDirectory(dir: string, legacyDir?: string): void {
  if (fs.existsSync(dir) || !legacyDir || !fs.existsSync(legacyDir)) {
    ensurePrivateDirectory(dir);
    return;
  }

  if (!fs.lstatSync(legacyDir).isDirectory()) throw new Error('旧数据目录必须是普通目录');
  fs.mkdirSync(path.dirname(dir), { recursive: true, mode: 0o700 });
  const staged = fs.mkdtempSync(`${dir}.migration-`);
  try {
    copyFiles(legacyDir, staged, [...instanceFiles, 'instances.json']);
    const legacyInstances = path.join(legacyDir, 'instances');
    if (fs.existsSync(legacyInstances)) {
      if (!fs.lstatSync(legacyInstances).isDirectory()) throw new Error('旧实例目录必须是普通目录');
      for (const entry of fs.readdirSync(legacyInstances, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const target = path.join(staged, 'instances', entry.name);
        ensurePrivateDirectory(target);
        copyFiles(path.join(legacyInstances, entry.name), target, instanceFiles);
      }
    }
    fs.chmodSync(legacyDir, 0o700);
    fs.renameSync(staged, dir);
  } finally {
    fs.rmSync(staged, { recursive: true, force: true });
  }
}
