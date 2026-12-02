import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * 启动一个独立的本地服务用于 API 测试。
 * 每个测试进程使用独立临时数据目录，绝不读写用户的 %APPDATA%/Marvis。
 */
export async function startServer({ driver = 'jsonl', port, dataDir: providedDir = null }) {
  const dataDir = providedDir ?? fs.mkdtempSync(path.join(process.cwd(), `.tmp-test-${driver}-`));
  const child = spawn(process.execPath, ['server/index.mjs'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      MARVIS_DATA_DIR: dataDir,
      MARVIS_DB_DRIVER: driver,
      MARVIS_PROFILE: 'lean',
      MARVIS_NO_BACKFILL: '1',
      MARVIS_STOCK_UNIVERSE: 'off',
    },
    stdio: 'ignore',
  });

  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/__marvis_ping`);
      if (res.ok) return { child, dataDir, base };
    } catch {
      /* 服务尚未就绪 */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  child.kill('SIGKILL');
  throw new Error(`${driver} test server did not start`);
}

export async function stopServer(ctx, { keepData = false } = {}) {
  if (!ctx) return;
  const { child, dataDir } = ctx;
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 500));
  try {
    child.kill('SIGKILL');
  } catch {
    /* 已退出 */
  }
  if (keepData) return;
  try {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {
    /* Windows 偶发占用，临时目录可保留 */
  }
}
