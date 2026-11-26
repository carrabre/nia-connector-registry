import { lstat, readFile, readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import ipaddr from 'ipaddr.js';

const root = new URL('../', import.meta.url);
export const schema = JSON.parse(await readFile(new URL('schema/connector.schema.json', root), 'utf8'));
const schemaCheck = new Ajv2020({ allErrors: true, strictRequired: false })
  .addFormat('uri', value => URL.canParse(value)).compile(schema);
const iconPath = new RegExp(schema.properties.icon.pattern);
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const forbiddenBrand = /\u0077ork[\W_]*buddy|\u0063ode[\W_]*buddy|\u0062aichuan|\u767e\u5ddd|(?:^|[./])woa\.com\b|\u0078-wmcp-client/i;
const oauthMarker = /oauth[0-9.]*|\bpkce\b/i;
const tokenSignature = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-(?:proj-|live-|ant-)?[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16}|xox[baprs]-[A-Za-z0-9-]{12,}|eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/;
const credentialWord = /api.?key|(?:^|[-_])(?:password|passwd|secret|signature|token|authorization|authkey|access.?key)(?:$|[-_])|^(?:key|ak|sig|credential)$/i;
const credentialAssignment = /(?:\b(?:bearer|basic)\s+(?=[A-Za-z0-9/+_=-]*[0-9/+_=-])[A-Za-z0-9/+_=-]{12,}|\b(?:api[_-]?key|access[_-]?token|password|secret|client[_-]?secret)["']?\s*[=:]\s*["']?(?!(?:Bearer|Basic|NIS)\s+\$\{)[A-Za-z0-9/+_.=-]{6,})/i;
const placeholderPattern = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const placeholderOnly = /^(?:(?:Bearer|Basic|NIS) )?\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/i;
const headers = {
  accept: /^(?:application\/json|text\/event-stream)(?:, (?:application\/json|text\/event-stream))?$/,
  'content-type': /^application\/json$/,
  'mcp-protocol-version': /^20\d\d-\d\d-\d\d$/,
  'x-connector-version': /^\d+\.\d+\.\d+$/,
  'x-mcp-biz-scene-code': /^MCP_TOOL_ALL$/,
  'x-mcp-credential-mode': /^header$/,
};
const envSetting = {
  scrm_base_url: 'url', ucpin_base_url: 'url', ucpin_web_base_url: 'url',
  ad_host: 'host', ad_port: 'port',
  no_proxy: /^localhost,127\.0\.0\.1,::1$/,
  pythonutf8: /^1$/, pythonioencoding: /^utf-8$/i,
};
const querySetting = {
  format: /^[a-z0-9-]{1,20}$/i,
  includeTools: /^[a-z0-9_,.-]{1,160}$/i,
};
const installSyntax = /^(?:npm(?:\.cmd)? install|npx|python -m pip install) [a-z0-9@/.+:= _-]+$/i;
const commandSyntax = /^[a-z0-9@/.+:= _~-]+$/i;
const launcherSyntax = /^(?:npx|uvx|(?:[A-Z]:\\)[^%\n\r;&|]+\.exe)$/i;
const stdioArgSyntax = /^[a-z0-9@/.+:= _-]+$/i;
const safeRead = (dictionary, name) => Object.hasOwn(dictionary, name) ? dictionary[name] : undefined;

function normalized(value) {
  let result = value.normalize('NFKC');
  for (let i = 0; i < 2; i++) {
    try { const decoded = decodeURIComponent(result); if (decoded === result) break; result = decoded; }
    catch { break; }
  }
  return result;
}

function* strings(value) {
  if (typeof value === 'string') yield value;
  else if (Array.isArray(value)) for (const member of value) yield* strings(member);
  else if (value && typeof value === 'object') for (const [key, member] of Object.entries(value)) {
    yield key;
    yield* strings(member);
  }
}

function scanContent(value, issues) {
  const text = normalized(value);
  if (forbiddenBrand.test(text)) issues.add('forbidden brand or internal metadata');
  if (tokenSignature.test(text) || credentialAssignment.test(text)) issues.add('possible plaintext credential');
  return text;
}

function scanSvg(svg, issues) {
  scanContent(svg.replace(/&#(x[\da-f]+|\d+);/gi, (entity, value) => {
    const code = /^x/i.test(value) ? Number.parseInt(value.slice(1), 16) : Number(value);
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  }), issues);
  if (!/^\s*(?:<\?xml\b[^?]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s/>]/.test(svg)) {
    issues.add('expected SVG content');
  }
  if (/<!(?:DOCTYPE|ENTITY)\b|<\?xml-stylesheet\b|<(?:[\w.-]+:)?(?:script|foreignObject)\b|\son[\w.-]+\s*=|@import\b/i.test(svg)) {
    issues.add('expected a static SVG without active content');
  }
  const references = /\b(?:href|src)\s*=\s*(["'])([\s\S]*?)\1|\burl\(\s*([^)]*)\)/gi;
  for (const [, , attr, css] of svg.matchAll(references)) {
    const target = (attr ?? css).trim().replace(/^["']|["']$/g, '');
    if (!/^#[^\s]+$|^data:image\/(?:png|jpeg);base64,[a-z\d+/=\s]+$/i.test(target)) issues.add('unexpected SVG resource reference');
  }
}

async function readIcons(directory, issues) {
  const icons = new Set();
  let type;
  try { type = await lstat(directory); }
  catch (error) { if (error.code === 'ENOENT') return icons; throw error; }
  if (!type.isDirectory()) {
    issues.push('icons/: expected a regular directory');
    return icons;
  }
  for (const file of await readdir(directory, { withFileTypes: true })) {
    const path = `icons/${file.name}`;
    if (!file.isFile() || !iconPath.test(path)) {
      issues.push(`${path}: expected a regular .svg or .png file with a valid name`);
      continue;
    }
    const content = await readFile(new URL(file.name, directory));
    const assetIssues = new Set();
    scanContent(path, assetIssues);
    if (path.endsWith('.svg')) scanSvg(content.toString('utf8'), assetIssues);
    else if (!content.subarray(0, pngSignature.length).equals(pngSignature)) assetIssues.add('expected PNG content');
    for (const issue of assetIssues) issues.push(`${path}: ${issue}`);
    icons.add(path);
  }
  return icons;
}

export function isPublicAddress(address) {
  try {
    const ip = ipaddr.process(address);
    return ip.range() === 'unicast' && (ip.kind() === 'ipv4' || ip.match(ipaddr.parse('2000::'), 3));
  } catch { return false; }
}

export function isPublicHostname(hostname) {
  const hostnameNorm = hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
  if (ipaddr.isValid(hostnameNorm)) return isPublicAddress(hostnameNorm);
  return hostnameNorm.includes('.') &&
    !/\.(?:localhost|local|internal|test|example|invalid|onion|corp|lan|home|arpa)$|^example\.(?:com|net|org)$/i.test(hostnameNorm);
}

function urlIssues(value, { template = false } = {}) {
  const issues = [];
  // Parse symbolic templates without resolving field values or contacting a host.
  const candidate = template ? value.replace(placeholderPattern, (_, key, index) => {
    if (index === 0 && value.slice(key.length + 3).startsWith('://')) return 'https';
    if (value[index - 1] === ':' && key.endsWith('_PORT')) return '443';
    return 'nia-field';
  }) : value;
  if (/[\s{}\\]/.test(candidate)) return ['invalid URL or template syntax'];
  let url;
  try { url = new URL(candidate); } catch { return ['invalid URL']; }
  const authority = /^https:\/\/([^/?#]+)/i.exec(candidate)?.[1];
  if (url.protocol !== 'https:' || !authority || authority.includes('@') || !url.hostname || candidate.includes('#')) {
    issues.push('URL must use HTTPS, with no user information or fragment');
  }
  const path = normalized(url.pathname);
  const hostIsTemplate = template && /\$\{[^}]+\}/.test(value.split('://')[1]?.split('/')[0] ?? '') && url.hostname.includes('nia-field');
  if (!hostIsTemplate && !isPublicHostname(url.hostname)) issues.push('URL must use a public hostname');
  if (/(?:^|\/)(?:internal|private|wb)(?:\/|$)/i.test(path) || /(?:^|[.-])(?:dev|test|uat|staging|sandbox)(?:[.-]|$)/i.test(url.hostname)) {
    issues.push('private or nonproduction URL');
  }
  if (/(?:^|\/)(?:[a-f\d]{24,}|[\w-]{32,}\.[\w-]{24,})(?:\/|$)/i.test(path)) issues.push('credential-like URL path segment');
  const rawQuery = value.includes('?') ? value.slice(value.indexOf('?') + 1).split('#')[0] : undefined;
  for (const [key, val] of new URLSearchParams(rawQuery)) {
    if (template && /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(val)) continue;
    if (!safeRead(querySetting, key)?.test(val)) issues.push('literal or unreviewed URL query value');
  }
  return issues;
}

export function validateConnector(connector, filename = `${connector?.id}.json`) {
  if (!schemaCheck(connector)) return schemaCheck.errors.map(({ instancePath, message }) => `${instancePath || '/'} ${message}`);
  const { id, auth, kind, mcp, cli } = connector;
  const issues = new Set();
  if (filename !== `${id}.json`) issues.add('filename must match id');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) issues.add('id must contain nonempty hyphen-separated segments');
  const browserOAuth = auth.mode === 'mcp-oauth' || auth.mode === 'nia-oauth';
  for (const s of strings(connector)) {
    const text = scanContent(s, issues);
    if (!browserOAuth && oauthMarker.test(text)) issues.add('OAuth is only allowed for remote MCP browser OAuth');
  }
  const fields = new Map();
  for (const field of auth.fields ?? []) {
    if (fields.has(field.key)) issues.add('duplicate auth field');
    if ((credentialWord.test(field.key) && !/(?:^|_)ACCESS_KEY_ID$/i.test(field.key) || /\b(?:password|secret|token|api key)\b/i.test(field.label)) && !field.secret) {
      issues.add('credential fields must be secret');
    }
    if (field.secret && field.placeholder && field.placeholder !== `\${${field.key}}`) {
      issues.add('secret fields may only show their variable reference as a placeholder');
    }
    fields.set(field.key, field);
  }
  if (kind === 'mcp' && auth.mode === 'cli-auth') issues.add('CLI auth requires a CLI connector');
  if (auth.mode === 'api-key' ? ![...fields.values()].some(field => field.secret) : auth.mode === 'none' && fields.size > 0) {
    issues.add('auth fields must match the declared mode');
  }
  for (const value of strings(mcp)) for (const [, key] of value.matchAll(placeholderPattern)) {
    if (!fields.has(key)) issues.add('undeclared connector template field');
  }

  if (auth.mode === 'nia-oauth') {
    for (const issue of urlIssues(auth.oauth.authorizeUrl)) issues.add(`auth.oauth.authorizeUrl: ${issue}`);
  }
  for (const link of [connector.homepage, auth.docUrl, auth.oauth?.resource, cli?.docsUrl, ...[...fields.values()].map(f => f.helpUrl)].filter(Boolean)) {
    for (const issue of urlIssues(link)) issues.add(issue);
  }
  if (mcp?.url) {
    for (const issue of urlIssues(mcp.url, { template: true })) issues.add(issue);
    const params = mcp.url.includes('?') ? mcp.url.slice(mcp.url.indexOf('?') + 1) : undefined;
    for (const [key, val] of new URLSearchParams(params)) {
      const match = val.match(placeholderOnly);
      if (credentialWord.test(key) && match && !fields.get(match[1])?.secret) issues.add('sensitive query values must reference secret fields');
    }
  }
  for (const [key, value] of Object.entries(mcp?.headers ?? {})) {
    if (!/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(key) || !placeholderOnly.test(value) && !safeRead(headers, key.toLowerCase())?.test(value)) {
      issues.add('literal credential or unreviewed header');
    }
    if (credentialWord.test(key) && key.toLowerCase() !== 'x-access-key-id' && placeholderOnly.test(value) && !fields.get(value.match(placeholderOnly)[1])?.secret) {
      issues.add('sensitive headers must reference secret fields');
    }
  }
  for (const [key, value] of Object.entries(mcp?.env ?? {})) {
    if (!/^[a-z_][a-z0-9_]*$/i.test(key)) issues.add('invalid environment variable name');
    if (placeholderOnly.test(value)) {
      if (credentialWord.test(key) && !fields.get(value.match(placeholderOnly)[1])?.secret) {
        issues.add('sensitive environment variables must reference secret fields');
      }
      continue;
    }
    const setting = safeRead(envSetting, key.toLowerCase());
    if (setting === 'url' ? urlIssues(value).length : setting === 'host' ? !isPublicHostname(value) : setting === 'port' ? !/^\d{1,5}$/.test(value) || Number(value) > 65535 : !setting?.test(value)) {
      issues.add('literal credential or unreviewed environment value');
    }
  }
  if (mcp?.command && !launcherSyntax.test(mcp.command)) issues.add('unreviewed stdio launcher');
  for (const [index, arg] of (mcp?.args ?? []).entries()) {
    if (/^--url=http:\/\/localhost:\d{1,5}$/.test(arg)) continue;
    if (arg.startsWith('https://')) {
      for (const issue of urlIssues(arg)) issues.add(issue);
      if (!arg.endsWith('.tgz')) issues.add('unreviewed stdio artifact');
    } else if (!placeholderOnly.test(arg) && !stdioArgSyntax.test(arg)) issues.add('unsafe stdio argument');
    const previous = mcp.args[index - 1];
    if ((arg.startsWith('--') && credentialWord.test(arg.split('=')[0]) && arg.includes('=') && !placeholderOnly.test(arg.split('=')[1])) ||
        (previous?.startsWith('--') && credentialWord.test(previous) && !placeholderOnly.test(arg))) issues.add('literal credential in stdio arguments');
  }
  if (cli) {
    if (cli.authCommand && auth.mode === 'none') issues.add('auth command requires an auth mode');
    const install = typeof cli.install === 'string' ? [cli.install] : Object.values(cli.install ?? {});
    if (install.some(cmd => !installSyntax.test(cmd))) issues.add('unreviewed installation command');
    for (const cmd of [cli.versionCommand, cli.authCommand, cli.checkCommand, ...install].filter(Boolean)) {
      if (!commandSyntax.test(cmd)) issues.add('unsafe CLI command');
      for (const arg of cmd.split(/\s+/)) if (arg.startsWith('https://') || arg.includes('=https://')) {
        for (const issue of urlIssues(arg.slice(arg.indexOf('https://')))) issues.add(issue);
      }
      if (/(?:^|\s)--(?:password|token|secret|api[-_]?key|client[-_]?secret)(?:=|\s+)\S+/i.test(cmd)) issues.add('literal credential in CLI command');
    }
  }
  return [...issues];
}

export async function readRegistry(directory = new URL('connectors/', root)) {
  const files = (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const ids = new Set();
  const connectors = [];
  const issues = [];
  const icons = await readIcons(new URL('../icons/', directory), issues);
  for (const file of files) {
    const name = file.name;
    if (!file.isFile() || !name.endsWith('.json')) {
      issues.push(`${name}: expected a regular .json file`);
      continue;
    }
    let connector, content;
    try {
      content = await readFile(new URL(encodeURIComponent(name), directory), 'utf8');
      connector = JSON.parse(content);
    }
    catch { issues.push(`${name}: cannot read valid JSON`); continue; }
    const fileIssues = new Set(validateConnector(connector, name));
    scanContent(content, fileIssues);
    if (typeof connector?.icon === 'string' && iconPath.test(connector.icon) && !icons.has(connector.icon)) {
      fileIssues.add(`icon does not exist as a regular file: ${connector.icon}`);
    }
    for (const issue of fileIssues) issues.push(`${name}: ${issue}`);
    if (typeof connector?.id === 'string') {
      if (ids.has(connector.id)) issues.push(`${name}: duplicate id`);
      ids.add(connector.id);
    }
    connectors.push(connector);
  }
  if (!connectors.length) issues.push('catalog is empty');
  if (issues.length) throw new Error(issues.join('\n'));
  return { connectors, icons };
}

export async function readConnectors(directory) {
  return (await readRegistry(directory)).connectors;
}

// Connector JSON is already scanned by readRegistry. Check other source JSON as well.
const excludedSourceDirectories = new Set(['.git', 'node_modules', 'dist', 'connectors', 'icons']);
async function validateSourceJson(directory = root, prefix = '') {
  const issues = [];
  for (const file of await readdir(directory, { withFileTypes: true })) {
    if (!prefix && excludedSourceDirectories.has(file.name)) continue;
    const path = `${prefix}${file.name}`;
    if (file.isDirectory()) {
      issues.push(...await validateSourceJson(new URL(`${encodeURIComponent(file.name)}/`, directory), `${path}/`));
    } else if (file.isFile() && file.name.endsWith('.json')) {
      const content = await readFile(new URL(encodeURIComponent(file.name), directory), 'utf8');
      const fileIssues = new Set();
      scanContent(path, fileIssues);
      scanContent(content, fileIssues);
      try { for (const text of strings(JSON.parse(content))) scanContent(text, fileIssues); }
      catch { fileIssues.add('cannot read valid JSON'); }
      for (const issue of fileIssues) issues.push(`${path}: ${issue}`);
    }
  }
  return issues;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const entries = await readConnectors();
    const issues = await validateSourceJson();
    if (issues.length) throw new Error(issues.join('\n'));
    console.log(`Validated ${entries.length} connectors; zero errors.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
