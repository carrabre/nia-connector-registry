import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { isPublicAddress, readConnectors, validateConnector } from '../scripts/validate.mjs';
import { buildCatalog } from '../scripts/build.mjs';
import { probe, probeTarget } from '../scripts/probe.mjs';

function fixture() {
  return {
    id: 'sample-mcp', kind: 'mcp', name: { zh: '示例', en: 'Example' },
    description: { zh: '查询资料。', en: 'Look up information.' }, category: 'office', tags: [],
    auth: { mode: 'none' }, mcp: { transport: 'sse', url: 'https://mcp.example.com/sse' },
  };
}

test('validates both kinds and the tracked catalog', async () => {
  assert.deepEqual(validateConnector(fixture()), []);
  const { mcp, ...entry } = fixture();
  assert.deepEqual(validateConnector({ ...entry, kind: 'cli', auth: { mode: 'cli-auth' }, cli: { binary: 'sample', install: 'npm install -g sample' } }), []);
  const all = await readConnectors();
  assert.equal(new Set(all.map(e => e.category)).size, 8);
  assert.ok(all.some(entry => entry.kind === 'cli'));
});

test('enforces kind, transport, brand and OAuth boundaries', () => {
  assert.ok(validateConnector({ ...fixture(), cli: { binary: 'sample' } }).length);
  assert.ok(validateConnector({ ...fixture(), mcp: { transport: 'stdio', url: 'https://mcp.example.com' } }).length);
  assert.match(validateConnector({ ...fixture(), auth: { mode: 'nia-oauth' } }).join(), /required property 'oauth'/);
  const entry = fixture();
  entry.name.en = '\u0077ork' + 'Buddy';
  assert.match(validateConnector(entry).join(), /forbidden brand/);
  entry.name.en = '\u0043ode' + 'Buddy';
  assert.match(validateConnector(entry).join(), /forbidden brand/);
  entry.name.en = '\u0042ai' + 'chuan';
  assert.match(validateConnector(entry).join(), /forbidden brand/);
});

test('permits discovered MCP OAuth on fixed remote endpoints only', () => {
  const entry = fixture();
  entry.auth = { mode: 'mcp-oauth' };
  entry.description.en = 'Sign in using OAuth 2.1 and PKCE.';
  assert.deepEqual(validateConnector(entry), []);
  assert.equal(probeTarget(entry), null);
  assert.match(validateConnector({ ...entry, auth: { mode: 'none' } }).join(), /OAuth/);
  assert.match(validateConnector({ ...entry, auth: { mode: 'nia-oauth' } }).join(), /required property 'oauth'/);
  assert.ok(validateConnector({ ...entry, mcp: { transport: 'stdio', command: 'npx' } }).length);
  assert.ok(validateConnector({ ...entry, mcp: { transport: 'streamable-http', url: 'https://${HOST}/mcp' } }).length);
  assert.ok(validateConnector({ ...entry, mcp: { ...entry.mcp, headers: { Authorization: 'Bearer ${TOKEN}' } } }).length);
  const fields = [{ key: 'APP_PASSWORD', label: 'App password', required: true, secret: true }];
  assert.ok(validateConnector({ ...entry, auth: { mode: 'mcp-oauth', fields } }).length);
  const { mcp, ...base } = entry;
  assert.ok(validateConnector({ ...base, kind: 'cli', cli: { binary: 'sample' } }).length);
});

test('validates pre-registered browser OAuth connectors and allows only public metadata', async () => {
  const all = await readConnectors();
  const broker = all.filter(entry => entry.auth.mode === 'nia-oauth');
  const ids = ['aholo-lux3d', 'cc-live', 'expmgr-saas-ai-mcp', 'ezr-crm', 'github', 'haier-assistant',
    'novai-studio', 'qisemierp', 'tripo-3d', 'yihook'];
  assert.deepEqual(broker.filter(entry => ids.includes(entry.id)).map(entry => entry.id), ids);
  const github = broker.find(entry => entry.id === 'github');
  assert.ok(github.order < all.find(entry => entry.id === 'gitee').order);
  assert.equal(github.mcp.url, 'https://api.githubcopilot.com/mcp/');
  assert.equal(github.auth.oauth.scope, 'read:user repo');
  assert.equal(github.auth.oauth.usePkce, false);
  const qisemi = broker.find(entry => entry.id === 'qisemierp');
  assert.equal(qisemi.auth.oauth.usePkce, true);
  assert.equal(qisemi.auth.oauth.resource, qisemi.mcp.url);
  assert(broker.every(entry => probeTarget(entry) === null));
  const entry = fixture();
  const oauth = { authorizeUrl: 'https://login.example.com/authorize', clientId: 'public-configuration-id' };
  entry.auth = { mode: 'nia-oauth', oauth };
  assert.deepEqual(validateConnector(entry), []);
  for (const invalid of [
    { authorizeUrl: 'not a URL' }, { clientId: '' }, { clientId: ' ' }, { usePkce: 'true' },
    { resource: '' }, { resource: 'http://mcp.example.com' }, { resource: 'https://10.0.0.1/mcp' },
    { ['client' + '_secret']: 'fixture-only-secret-value' },
  ]) assert.ok(validateConnector({ ...entry, auth: { mode: 'nia-oauth', oauth: { ...oauth, ...invalid } } }).length);
  assert.ok(validateConnector({ ...entry, auth: { mode: 'mcp-oauth', oauth } }).length);
  assert.ok(validateConnector({ ...entry, mcp: { transport: 'stdio', command: 'npx' } }).length);
  assert.ok(validateConnector({ ...entry, mcp: { ...entry.mcp, url: 'https://${HOST}/mcp' } }).length);

  const brandedUrl = 'https://login.example.com/' + '\u0077ork' + 'Buddy';
  assert.match(validateConnector({ ...entry, auth: { mode: 'nia-oauth', oauth: { ...oauth, authorizeUrl: brandedUrl } } }).join(), /forbidden brand/);
});

test('requires a public HTTPS broker authorization URL without userinfo or fragments', () => {
  const entry = fixture();
  const check = authorizeUrl => validateConnector({ ...entry,
    auth: { mode: 'nia-oauth', oauth: { authorizeUrl, clientId: 'public-configuration-id' } },
  }).join('; ');
  assert.equal(check('https://login.example.com/authorize'), '');
  for (const url of [
    'http://login.example.com/authorize', 'https:login.example.com/authorize',
    'https://user@login.example.com/authorize', 'https://:pass@login.example.com/authorize',
    'https://@login.example.com/authorize', 'https://login.example.com/authorize#fragment',
    'https://login.example.com/authorize#',
  ]) assert.match(check(url), /auth\.oauth\.authorizeUrl: URL must use HTTPS, with no user information or fragment/, url);
  for (const host of [
    'localhost', 'localhost.', 'login.localhost', '127.22.33.44', '127.1', '[::1]', '[::ffff:127.0.0.1]',
    '10.0.0.1', '172.16.0.1', '192.168.1.1', '[fd00::1]',
  ]) assert.match(check(`https://${host}/authorize`), /auth\.oauth\.authorizeUrl: URL must use a public hostname/, host);
});

test('rejects literal credentials and validates declared templates', () => {
  const entry = fixture();
  entry.mcp.headers = { Authorization: 'Bearer literal-value-for-test' };
  assert.match(validateConnector(entry).join(), /literal credential/);
  entry.mcp.headers.Authorization = 'Bearer ${API_KEY}';
  assert.match(validateConnector(entry).join(), /undeclared/);
  entry.auth = { mode: 'api-key', fields: [{ key: 'API_KEY', label: 'Key', required: true, secret: true }] };
  assert.deepEqual(validateConnector(entry), []);
  entry.mcp.url += '?key=${API_KEY}';
  assert.deepEqual(validateConnector(entry), []);
  entry.mcp.url = 'https://mcp.example.com/sse?key=literal-value-for-test';
  assert.match(validateConnector(entry).join(), /unreviewed URL query/);
  entry.mcp.url = 'https://mcp.example.com/sse?format=json?token=literal-value-for-test';
  assert.match(validateConnector(entry).join(), /unreviewed URL query/);
  entry.mcp.url = 'https://user:literal-value-for-test@mcp.example.com/sse';
  assert.match(validateConnector(entry).join(), /user information/);
});

test('rejects duplicate IDs and filename mismatches', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nia-registry-'));
  try {
    const value = JSON.stringify(fixture());
    await writeFile(join(dir, 'sample-mcp.json'), value);
    await writeFile(join(dir, 'another.json'), value);
    await assert.rejects(readConnectors(pathToFileURL(dir + sep)), /filename must match[\S\s]+duplicate id/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('accepts optional presentation metadata and rejects invalid values', () => {
  const entry = { ...fixture(), icon: 'icons/sample-mcp.svg', examples: ['查询资料', '列出检索结果'], order: 0 };
  assert.deepEqual(validateConnector(entry), []);
  for (const icon of ['../sample.svg', 'icons/../sample.svg', 'icons/%2e%2e/sample.svg', 'icons/other\\sample.svg', 'https://mcp.example.com/sample.svg']) {
    assert.match(validateConnector({ ...entry, icon }).join(), /\/icon/);
  }
  for (const examples of [['查询资料'], ['查询资料', '  '], ['一', '二', '三', '四', '五']]) {
    assert.match(validateConnector({ ...entry, examples }).join(), /\/examples/);
  }
  for (const order of [-1, 1.5, '1']) {
    assert.match(validateConnector({ ...entry, order }).join(), /\/order/);
  }
  assert.match(validateConnector({ ...entry, examples: ['查询资料', '\u0077ork' + 'Buddy'] }).join(), /forbidden brand/);
});

const sampleSvg = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="5"/></svg>';

async function temporaryRegistry(t) {
  const directory = await mkdtemp(join(tmpdir(), 'nia-registry-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = pathToFileURL(directory + sep);
  await mkdir(new URL('connectors/', root));
  await mkdir(new URL('icons/', root));
  return root;
}

test('requires a regular icon file and scans even unreferenced SVGs', async t => {
  const root = await temporaryRegistry(t);
  const connectors = new URL('connectors/', root);
  const icon = 'icons/sample-mcp.svg';
  const asset = new URL(icon, root);
  await writeFile(new URL('sample-mcp.json', connectors), JSON.stringify({ ...fixture(), icon }));
  await assert.rejects(readConnectors(connectors), /icon does not exist/);
  await writeFile(new URL('outside.svg', root), sampleSvg);
  await symlink('../outside.svg', asset);
  await assert.rejects(readConnectors(connectors), /expected a regular \.svg or \.png file/);
  await rm(asset);
  await writeFile(asset, sampleSvg);
  assert.equal((await readConnectors(connectors))[0].icon, icon);
  const extra = new URL('icons/extra.svg', root);
  await writeFile(extra, '<svg><desc>&#x77;ork' + 'Buddy</desc><title>secret=fixture-123</title></svg>');
  await assert.rejects(readConnectors(connectors), /icons\/extra\.svg: forbidden brand[\s\S]+icons\/extra\.svg: possible plaintext credential/);
  await writeFile(extra, '<svg><image href="https://mcp.example.com/logo.png"/></svg>');
  await assert.rejects(readConnectors(connectors), /unexpected SVG resource reference/);
});

test('builds in curated order, breaks ties by name, and publishes current icons', async t => {
  const root = await temporaryRegistry(t);
  const icon = 'icons/sample-mcp.svg';
  const examples = ['查询资料', '列出检索结果'];
  for (const [id, en, order] of [
    ['alpha', 'Zebra', undefined], ['bravo', 'Alfa', undefined], ['charlie', 'Service 10', 1],
    ['delta', 'Service 2', 1], ['echo', 'Last alphabetical name', 0],
  ]) {
    const entry = { ...fixture(), id, name: { zh: '示例', en }, icon, examples, order };
    await writeFile(new URL(`connectors/${id}.json`, root), JSON.stringify(entry));
  }
  await writeFile(new URL(icon, root), sampleSvg);
  const distIcons = new URL('dist/icons/', root);
  await mkdir(distIcons, { recursive: true });
  await writeFile(new URL('stale.svg', distIcons), sampleSvg);
  await buildCatalog(root);
  const catalog = JSON.parse(await readFile(new URL('dist/catalog.json', root), 'utf8'));
  assert.deepEqual(catalog.connectors.map(entry => entry.id), ['echo', 'delta', 'charlie', 'bravo', 'alpha']);
  assert.deepEqual(catalog.connectors[0].examples, examples);
  assert.equal(catalog.connectors[0].icon, icon);
  assert.deepEqual(await readdir(distIcons), ['sample-mcp.svg']);
  assert.equal(await readFile(new URL(`dist/${icon}`, root), 'utf8'), sampleSvg);
});

test('probe selection skips credentials, stdio and private URLs', () => {
  assert.ok(probeTarget(fixture()));
  assert.equal(probeTarget({ ...fixture(), auth: { mode: 'api-key' } }), null);
  assert.equal(probeTarget({ ...fixture(), mcp: { transport: 'stdio', command: 'npx' } }), null);
  assert.equal(probeTarget({ ...fixture(), mcp: { transport: 'sse', url: 'https://169.254.169.254/sse' } }), null);
  assert.equal(isPublicAddress('::ffff:127.0.0.1'), false);
  assert.equal(isPublicAddress('192.0.2.1'), false);
});

test('probe pins the validated address, uses HEAD, and does not follow redirects', async () => {
  const url = probeTarget(fixture());
  const ipv4 = { address: '8.8.4.4', family: 4 };
  assert.deepEqual(await probe(url, async () => [ipv4, { address: '10.0.0.8', family: 4 }], () => assert.fail()), { state: 'blocked' });
  let calls = 0;
  const send = (_url, options, onResponse) => {
    calls++;
    assert.equal(options.method, 'HEAD');
    assert.equal(options.headers.Authorization, undefined);
    options.lookup('mcp.example.com', {}, (error, address, family) => {
      assert.equal(error, null);
      assert.deepEqual({ address, family }, ipv4);
    });
    const req = new EventEmitter();
    req.end = () => onResponse({ statusCode: 302, destroy() {} });
    return req;
  };
  assert.deepEqual(await probe(url, async () => [ipv4], send), { state: 'reachable', status: 302 });
  assert.equal(calls, 1);
});
