import assert from 'node:assert/strict';
import { request } from 'node:http';

const target = new URL(process.argv[2] ?? 'http://127.0.0.1:5187/api/events');
assert.equal(target.protocol, 'http:');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname), 'Run this benchmark against the local instance.');

function measure() {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const req = request(target, { agent: false }, response => {
      response.resume();
      response.on('end', () => resolve({ status: response.statusCode, ms: performance.now() - start }));
      response.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(10_000, () => req.destroy(new Error('Timed out')));
    req.end();
  });
}

await measure();
const results = await Promise.all(Array.from({ length: 50 }, measure));
const times = results.map(item => item.ms).sort((a, b) => a - b);
const report = {
  requests: results.length,
  ok: results.filter(item => item.status === 200).length,
  averageMs: +(times.reduce((sum, time) => sum + time, 0) / times.length).toFixed(2),
  p95Ms: +times[Math.ceil(0.95 * times.length) - 1].toFixed(2),
  maxMs: +times.at(-1).toFixed(2),
};
console.log(JSON.stringify(report, null, 2));
if (report.ok !== 50 || report.maxMs >= 600) process.exitCode = 1;
