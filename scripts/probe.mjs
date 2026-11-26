import { Resolver } from 'node:dns/promises';
import { request } from 'node:https';
import { isIP } from 'node:net';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isPublicAddress, isPublicHostname, readConnectors } from './validate.mjs';

const dns = new Resolver({ timeout: 3000, tries: 1 });
const maxParallel = 8;
const hostOf = url => url.hostname.replace(/^\[|\]$/g, '');

export function probeTarget(connector) {
  if (connector.kind !== 'mcp' || connector.auth.mode !== 'none' || !connector.mcp.url) return null;
  if (/[{}]/.test(connector.mcp.url)) return null;
  const url = new URL(connector.mcp.url);
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash || !isPublicHostname(hostOf(url))) return null;
  return url;
}

async function resolveHost(host) {
  const literalFamily = isIP(host);
  if (literalFamily) return [{ address: host, family: literalFamily }];
  const families = await Promise.allSettled([dns.resolve4(host), dns.resolve6(host)]);
  return families.flatMap((result, i) => result.status === 'fulfilled' ?
    result.value.map(address => ({ address, family: i === 0 ? 4 : 6 })) : []);
}

export async function probe(url, lookup = resolveHost, send = request) {
  const candidates = await lookup(hostOf(url));
  if (!candidates.length) return { state: 'unresolved' };
  if (candidates.some(({ address, family }) => !isPublicAddress(address) || isIP(address) !== family)) return { state: 'blocked' };
  const { address, family } = candidates[0];
  return new Promise(resolveResult => {
    const req = send(url, {
      method: 'HEAD', agent: false, autoSelectFamily: false,
      signal: AbortSignal.timeout(5000),
      lookup: (_host, _options, callback) => callback(null, address, family),
      headers: { 'User-Agent': 'Nia-Connectors-Reachability/1.0' },
    }, res => {
      // A response proves reachability, including 401, 405 and redirects.
      resolveResult({ state: 'reachable', status: res.statusCode });
      res.destroy();
    });
    req.on('error', () => resolveResult({ state: 'unreachable' }));
    req.end();
  });
}

async function main(args) {
  const dryRun = args.includes('--dry-run');
  const unknown = args.find(arg => arg.startsWith('-') && arg !== '--dry-run');
  if (unknown) throw new Error('Usage: npm run probe -- [--dry-run] [connector-id ...]');
  const ids = new Set(args.filter(arg => arg !== '--dry-run'));
  const connectors = await readConnectors();
  if ([...ids].some(id => !connectors.some(entry => entry.id === id))) throw new Error('Unknown connector ID');
  const selected = connectors.filter(entry => !ids.size || ids.has(entry.id));
  const targets = selected.map(entry => ({ id: entry.id, url: probeTarget(entry) })).filter(entry => entry.url);
  const skipped = selected.length - targets.length;
  if (dryRun) {
    console.log(`Dry run: ${targets.length} eligible, ${skipped} skipped; no requests sent.`);
    return;
  }
  const results = new Array(targets.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(maxParallel, targets.length) }, async () => {
    while (next < targets.length) {
      const index = next++;
      const { id, url } = targets[index];
      results[index] = { id, ...await probe(url) };
    }
  }));
  console.log(JSON.stringify({ skipped, results }, null, 2));
  process.exitCode = results.some(result => result.state !== 'reachable') ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { await main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
