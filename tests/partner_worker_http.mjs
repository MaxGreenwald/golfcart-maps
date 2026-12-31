// The real gcm-partner Worker over plain HTTP, like its workers.dev URL (no Pages proxy, so
// Authorization reaches it). For CLI tests. Env JSON in PARTNER_DEV_ENV; prints "READY <url>".
// Seeds one shop with no owner and prints "SHOP <id>".
import http from 'node:http';
import { makePartner } from './partner_worker_harness.mjs';

const partner = makePartner({ env: JSON.parse(process.env.PARTNER_DEV_ENV || '{}') });
const boss = await partner.login('max@golfcartmap.com');
const made = await partner.call('/admin/shops', { as: boss, json: { name: 'CLI Test Shop', slug: 'clitestshop', region_id: 'sd' } });

const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);
  const headers = {};
  for (const k of ['authorization', 'content-type', 'cookie']) if (req.headers[k]) headers[k] = req.headers[k];
  const r = await partner.call(req.url, { method: req.method, headers, body: raw.length ? raw : undefined });
  res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'application/json' });
  res.end(r.bytes);
});
server.listen(0, '127.0.0.1', () => {
  console.log('SHOP ' + made.body.shop.id);
  console.log('READY http://127.0.0.1:' + server.address().port);
});
