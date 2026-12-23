#!/usr/bin/env node
/**
 * Verifies that ProspectPlus page-level loading states follow the finalized
 * Unified Loading Module/Card standard (`@/components/ui/loader`) and do not
 * introduce page-level `<Skeleton>` screens.
 */
import fs from 'node:fs';
import path from 'node:path';

const APP_DIR = path.resolve(process.cwd(), 'src/app');

function walk(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(full));
    } else if (entry.name === 'page.tsx' || entry.name === 'loading.tsx') {
      results.push(full);
    }
  }
  return results;
}

const pageFiles = walk(APP_DIR).sort();
const violations = [];

for (const file of pageFiles) {
  const rel = path.relative(process.cwd(), file);
  const content = fs.readFileSync(file, 'utf8');

  // Flag any page.tsx / loading.tsx that imports Skeleton from ui/skeleton
  if (content.includes("@/components/ui/skeleton")) {
    violations.push(`${rel}: imports @/components/ui/skeleton (page-level skeletons are prohibited; use FullScreenLoader/UnifiedLoaderCard from @/components/ui/loader)`);
  }

  // Flag loading.tsx files that do not use FullScreenLoader / UnifiedLoaderCard
  if (file.endsWith('loading.tsx') && !content.includes('FullScreenLoader') && !content.includes('UnifiedLoaderCard')) {
    violations.push(`${rel}: loading.tsx must render FullScreenLoader or UnifiedLoaderCard`);
  }
}

if (violations.length > 0) {
  console.error('❌ Page loading standard violations found:\n' + violations.map((v) => `  - ${v}`).join('\n'));
  process.exit(1);
}

console.log(`✅ Verified ${pageFiles.length} page.tsx/loading.tsx files against the Unified Loading Module/Card standard.`);
