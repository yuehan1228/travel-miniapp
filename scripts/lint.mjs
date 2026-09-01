#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.pnpm',
  '.codegraph',
  'coverage',
  '.drizzle'
]);

const ALLOWED_EMPTY_EXTENSIONS = new Set(['.gitkeep']);

let totalChecked = 0;
let errors = [];

function checkFile(filePath, relativePath) {
  totalChecked++;
  const ext = path.extname(filePath);
  const stats = fs.statSync(filePath);

  // Check 1: Empty file check
  if (stats.size === 0 && !ALLOWED_EMPTY_EXTENSIONS.has(path.basename(filePath))) {
    errors.push(`[EMPTY_FILE] ${relativePath} is 0 bytes. Empty files should be implemented or removed.`);
    return;
  }

  // Check 2: JSON file validity
  if (ext === '.json') {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      JSON.parse(content);
    } catch (e) {
      errors.push(`[INVALID_JSON] ${relativePath}: ${e.message}`);
    }
    return;
  }

  // Check 3: Code files hygiene (ts, tsx, js, mjs, scss)
  if (['.ts', '.tsx', '.js', '.mjs', '.scss', '.sql'].includes(ext)) {
    const content = fs.readFileSync(filePath, 'utf8');

    // Forbidden eval
    if (ext !== '.sql' && filePath !== __filename && /\beval\s*\(/.test(content)) {
      errors.push(`[FORBIDDEN_EVAL] ${relativePath} contains eval() call.`);
    }

    // Hardcoded production OpenAI / AMap keys (not placeholders)
    if (/sk-[a-zA-Z0-9]{32,}/.test(content)) {
      errors.push(`[EXPOSED_SECRET] ${relativePath} might contain an exposed API key.`);
    }
  }
}

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) {
        continue;
      }
      walk(path.join(dir, entry.name));
    } else if (entry.isFile()) {
      const fullPath = path.join(dir, entry.name);
      const relativePath = path.relative(rootDir, fullPath);
      checkFile(fullPath, relativePath);
    }
  }
}

const targetDir = process.argv[2] ? path.resolve(process.cwd(), process.argv[2]) : rootDir;
walk(targetDir);

if (errors.length > 0) {
  console.error(`Lint failed with ${errors.length} error(s) across ${totalChecked} checked files:`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
} else {
  console.log(`✓ Lint passed (${totalChecked} files verified in ${path.relative(rootDir, targetDir) || 'workspace'}).`);
}
