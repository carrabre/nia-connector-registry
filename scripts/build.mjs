import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readRegistry, schema } from './validate.mjs';

const root = new URL('../', import.meta.url);
const nameOrder = new Intl.Collator('en', { numeric: true });
const labels = {
  office: ['办公协作', 'Office'],
  finance: ['金融财务', 'Finance'],
  'enterprise-legal': ['企业与法律', 'Enterprise & Legal'],
  'travel-map': ['出行与地图', 'Travel & Maps'],
  developer: ['开发与数据', 'Development & Data'],
  design: ['设计与创作', 'Design & Creation'],
  productivity: ['个人效率', 'Productivity'],
  vertical: ['行业服务', 'Industry Services'],
};
const categories = schema.properties.category.enum.map(id => {
  const [zh, en] = labels[id];
  return { id, name: { zh, en } };
});
export async function buildCatalog(directory = root) {
  const { connectors, icons } = await readRegistry(new URL('connectors/', directory));
  connectors.sort((a, b) =>
    (a.order ?? Infinity) - (b.order ?? Infinity) ||
    nameOrder.compare(a.name.en, b.name.en));
  const count = (keys, get) => {
    const result = Object.fromEntries(keys.map(key => [key, 0]));
    for (const entry of connectors) result[get(entry)]++;
    return result;
  };
  const schemaVersion = schema.$id.split('/').at(-1);
  const generatedAt = new Date().toISOString();
  const stats = {
    schemaVersion,
    generatedAt,
    total: connectors.length,
    byKind: count(schema.properties.kind.enum, entry => entry.kind),
    byCategory: count(schema.properties.category.enum, entry => entry.category),
    byAuthMode: count(schema.$defs.auth.properties.mode.enum, entry => entry.auth.mode),
  };
  const dist = new URL('dist/', directory);
  const distIcons = new URL('icons', dist);
  await rm(distIcons, { recursive: true, force: true });
  await mkdir(distIcons, { recursive: true });
  for (const icon of icons) await copyFile(new URL(icon, directory), new URL(icon, dist));
  for (const [filename, value] of Object.entries({
    'catalog.json': { schemaVersion, generatedAt, categories, connectors },
    'stats.json': stats,
  })) await writeFile(new URL(filename, dist), `${JSON.stringify(value, null, 2)}\n`);
  return stats;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const stats = await buildCatalog();
  console.log(`Built dist/catalog.json (${stats.total} connectors), dist/stats.json (schema ${stats.schemaVersion}), and dist/icons/.`);
}
