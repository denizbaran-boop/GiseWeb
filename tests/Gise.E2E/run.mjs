import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

// macOS restricts terminal-launched access to Firefox's shared app data.
// Playwright still creates a disposable browser profile inside each test run.
const env = { ...process.env };
if (process.platform === 'darwin') {
  const firefoxHome = join(homedir(), 'Library', 'Caches', 'Gise.E2E', 'Firefox');
  mkdirSync(firefoxHome, { recursive: true });
  env.GISE_TEST_FIREFOX_HOME = firefoxHome;
}

const cli = fileURLToPath(new URL('./node_modules/playwright/cli.js', import.meta.url));
const child = spawn(process.execPath, [cli, 'test', ...process.argv.slice(2)], { env, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
const [code, signal] = await once(child, 'exit');
process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1);
