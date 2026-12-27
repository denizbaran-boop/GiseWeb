// Local TLS 1.3 entry point for platforms without native Kestrel TLS 1.3 support.
// Only the loopback address is exposed. The certificate and key stay in a temporary directory.
import { createServer } from 'node:https';
import { request } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';

const folder = mkdtempSync(join(tmpdir(), 'gise-https-'));
const key = join(folder, 'local.key'), cert = join(folder, 'local.crt');
process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
  '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
  '-keyout', key, '-out', cert], { stdio: ['ignore', 'ignore', 'pipe'] });

const server = createServer({ minVersion: 'TLSv1.3', key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
  const headers = { ...req.headers, 'x-forwarded-proto': 'https' };
  delete headers['x-forwarded-for'];
  const upstream = request({ hostname: '127.0.0.1', port: 5193, method: req.method, path: req.url, headers }, reply => {
    res.writeHead(reply.statusCode, reply.headers);
    reply.pipe(res);
  });
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    res.end('Gişe başlatılıyor. Birkaç saniye sonra tekrar dene.');
  });
  req.pipe(upstream);
});
const app = spawn('dotnet', ['run', '--project', 'src/Gise.Web', '--no-launch-profile', '--urls', 'http://127.0.0.1:5193'], {
  cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: ['ignore', 'pipe', 'inherit'],
  env: { ...process.env, PORT: '', ASPNETCORE_ENVIRONMENT: 'Development', DOTNET_ENVIRONMENT: 'Development' }
});
app.stdout.pipe(process.stdout);
let ready = false;
app.stdout.on('data', chunk => {
  if (ready || !chunk.toString().includes('Now listening on: http://127.0.0.1:5193')) return;
  ready = true;
  server.listen(7291, '127.0.0.1', () => console.log('TLS 1.3 · https://127.0.0.1:7291'));
});
server.on('error', error => { console.error(error.message); app.kill(); });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => app.kill(signal));
app.on('exit', code => { server.close(); process.exitCode = code ?? 0; });
