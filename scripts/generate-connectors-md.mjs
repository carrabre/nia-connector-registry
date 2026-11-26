import { readFile, writeFile } from 'node:fs/promises';

const { categories, connectors } = JSON.parse(await readFile(new URL('../dist/catalog.json', import.meta.url), 'utf8'));
const output = new URL('../CONNECTORS.md', import.meta.url);
const cell = value => value.replace(/[\r\n]+/g, ' ')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replace(/[\\|`*_~\[\]]/g, '\\$&');

const lines = [
  '<!-- Generated from dist/catalog.json by scripts/generate-connectors-md.mjs. -->',
  '# Connectors / 连接器',
  '',
  `${connectors.length} connectors by category · 按分类浏览 ${connectors.length} 个连接器`,
  '',
];
for (const { id, name } of categories) {
  const entries = connectors.filter(entry => entry.category === id);
  lines.push(`## ${name.en} / ${name.zh} (${entries.length})`, '',
    '| 中文名称 | English name | ID | Kind / 类型 | Auth / 认证方式 |',
    '| --- | --- | --- | --- | --- |');
  for (const { id, name, kind, auth } of entries) {
    lines.push(`| ${cell(name.zh)} | ${cell(name.en)} | \`${id}\` | \`${kind}\` | \`${auth.mode}\` |`);
  }
  lines.push('');
}
const markdown = lines.join('\n');
if (process.argv.includes('--check')) {
  if (await readFile(output, 'utf8') !== markdown) {
    console.error('CONNECTORS.md is out of date. Run node scripts/generate-connectors-md.mjs after building.');
    process.exitCode = 1;
  }
} else {
  await writeFile(output, markdown);
}
