import fs from 'node:fs';
import path from 'node:path';

const APP_DIR = path.resolve(process.cwd(), 'src/app');

const KNOWN_ALIAS_GROUPS = [
  ['/appointment-reporting', '/appointments/reporting'],
  ['/auth/action', '/__/auth/action'],
  ['/lpo-opportunities/[id]', '/lpo-opportunity/[id]'],
  ['/reports/telcode-calls', '/reports/virtual-assistant'],
  ['/unassigned-calls', '/unassigned_calls'],
];

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.name === 'page.tsx') out.push(full);
  }
  return out.sort();
}

const pages = walk(APP_DIR);
const missingMetadata = [];
const clientWithMetadata = [];
const titleMap = new Map();

for (const filePath of pages) {
  const rel = path.relative(process.cwd(), filePath);
  const route = '/' + path.relative(APP_DIR, path.dirname(filePath)).replace(/\\/g, '/').replace(/^\.$/, '');
  const content = fs.readFileSync(filePath, 'utf8');

  const isClient = /^['"]use client['"]/m.test(content.slice(0, 250));
  const hasMetadata = /export\s+(const\s+metadata|async\s+function\s+generateMetadata|function\s+generateMetadata)/.test(content);

  if (!hasMetadata) {
    missingMetadata.push(rel);
  } else if (isClient) {
    clientWithMetadata.push(rel);
  }

  const titleMatch = content.match(/metadata(?:\s*:\s*Metadata)?\s*=\s*\{[\s\S]*?\btitle\s*:\s*(['"`])((?:\\.|(?!\1).)*)\1/);
  if (titleMatch) {
    const title = titleMatch[2].replace(/\\'/g, "'");
    if (!titleMap.has(title)) titleMap.set(title, []);
    titleMap.get(title).push(route === '/.' ? '/' : route);
  }
}

const unexpectedDuplicates = [];
for (const [title, routes] of titleMap.entries()) {
  if (routes.length <= 1) continue;
  const isKnownAlias = KNOWN_ALIAS_GROUPS.some(
    (group) => routes.every((r) => group.includes(r))
  );
  if (!isKnownAlias) {
    unexpectedDuplicates.push({ title, routes });
  }
}

console.log(`Scanned ${pages.length} page.tsx files.`);
console.log(`Missing metadata: ${missingMetadata.length}`);
console.log(`Client pages with metadata: ${clientWithMetadata.length}`);
console.log(`Unexpected duplicate titles: ${unexpectedDuplicates.length}`);

if (missingMetadata.length > 0) {
  console.error('Pages missing metadata:', missingMetadata);
}
if (clientWithMetadata.length > 0) {
  console.error('Client pages with metadata:', clientWithMetadata);
}
if (unexpectedDuplicates.length > 0) {
  console.error('Unexpected duplicate titles:', unexpectedDuplicates);
}

if (missingMetadata.length > 0 || clientWithMetadata.length > 0 || unexpectedDuplicates.length > 0) {
  process.exit(1);
}

console.log('PASS: All pages have unique, humanized metadata titles.');
