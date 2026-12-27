import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const data = mkdtempSync(join(tmpdir(), 'gise-e2e-'));
const root = fileURLToPath(new URL('../..', import.meta.url));
const url = 'http://127.0.0.1:5187';
const child = spawn('dotnet', ['run', '--project', 'src/Gise.Web', '--no-launch-profile', '--urls', url], {
  cwd: root, stdio: 'inherit',
  env: {
    ...process.env, PORT: '', ASPNETCORE_ENVIRONMENT: 'Development', DOTNET_ENVIRONMENT: 'Development',
    ConnectionStrings__Postgres: process.env.GISE_E2E_POSTGRES || '', ConnectionStrings__Gise: `Data Source=${join(data, 'gise.db')};Default Timeout=30`,
    OPENROUTER_API_KEY: '', Gise__Ai__ApiKey: '', Gise__ShowDemoCodes: 'true',
  },
});
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => child.kill(signal));
child.on('exit', code => { rmSync(data, { recursive: true, force: true }); process.exitCode = code ?? 0; });
child.on('error', error => { rmSync(data, { recursive: true, force: true }); throw error; });
