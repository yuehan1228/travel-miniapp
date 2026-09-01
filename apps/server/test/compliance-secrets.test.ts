import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// Dynamically locate repo root by searching for pnpm-workspace.yaml or packages
function findRepoRoot(startDir: string = process.cwd()): string {
  let current = startDir;
  while (current !== path.dirname(current)) {
    if (fs.existsSync(path.join(current, 'pnpm-workspace.yaml'))) {
      return current;
    }
    current = path.dirname(current);
  }
  return startDir;
}

const REPO_ROOT = findRepoRoot();

// Helper to recursively collect all file paths in a directory
function getFilesRecursively(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== '.git') {
        files.push(...getFilesRecursively(fullPath));
      }
    } else {
      files.push(fullPath);
    }
  }

  return files;
}

test('Secret Scan: Client source and build dist contain NO server API keys or secrets', () => {
  const miniappSrcDir = path.join(REPO_ROOT, 'apps/miniapp/src');
  const miniappDistDir = path.join(REPO_ROOT, 'apps/miniapp/dist');

  const filesToCheck = [
    ...getFilesRecursively(miniappSrcDir),
    ...getFilesRecursively(miniappDistDir)
  ];

  assert.ok(filesToCheck.length > 0, 'Miniapp files must exist to scan');

  const forbiddenPatterns = [
    /AMAP_API_KEY/i,
    /QWEATHER_API_KEY/i,
    /OPENAI_API_KEY/i,
    /WECHAT_APP_SECRET/i,
    /JWT_SECRET/i,
    /postgres:\/\/[^@]+@/i,
    /sk-[a-zA-Z0-9]{20,}/i // OpenAI/LLM live secret key patterns
  ];

  for (const filePath of filesToCheck) {
    // Skip binary or image files if any
    const ext = path.extname(filePath).toLowerCase();
    if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg'].includes(ext)) {
      continue;
    }

    const content = fs.readFileSync(filePath, 'utf-8');
    for (const pattern of forbiddenPatterns) {
      const match = pattern.exec(content);
      assert.equal(
        match,
        null,
        `Forbidden secret pattern ${pattern} found in client file: ${path.relative(REPO_ROOT, filePath)}`
      );
    }
  }
});

test('Configuration Check: .env.example contains all required environment variables and NO real secrets', () => {
  const envExamplePath = path.join(REPO_ROOT, '.env.example');
  assert.ok(fs.existsSync(envExamplePath), '.env.example file must exist at repo root');

  const envContent = fs.readFileSync(envExamplePath, 'utf-8');

  // Must document all core environment variables
  const requiredEnvKeys = [
    'PORT',
    'HOST',
    'DATABASE_URL',
    'JWT_SECRET',
    'WECHAT_APP_ID',
    'WECHAT_APP_SECRET',
    'AMAP_API_KEY',
    'QWEATHER_API_KEY',
    'LLM_API_KEY'
  ];

  for (const key of requiredEnvKeys) {
    assert.ok(
      envContent.includes(`${key}=`),
      `.env.example must document ${key}`
    );
  }

  // Must contain safe placeholders, no real secrets
  assert.ok(envContent.includes('placeholder_') || envContent.includes('replace_with_'));
  assert.ok(!envContent.includes('sk-'));
  assert.ok(!envContent.match(/postgres:\/\/.*:[^@\n]+@[a-z0-9.-]+\.com/));
});

test('Privacy Compliance Check: docs/PRIVACY.md covers all collected fields, purposes, and retention policy', () => {
  const privacyDocPath = path.join(REPO_ROOT, 'docs/PRIVACY.md');
  assert.ok(fs.existsSync(privacyDocPath), 'docs/PRIVACY.md must exist');

  const content = fs.readFileSync(privacyDocPath, 'utf-8');

  // Verify user account and trip form fields are documented
  const requiredFields = [
    'openid',
    'unionid',
    'nickname',
    'avatarUrl',
    'destination',
    'startDate',
    'endDate',
    'peopleCount',
    'preferences',
    'pace',
    'transportPreference',
    'budget',
    'additionalRequirements'
  ];

  for (const field of requiredFields) {
    assert.ok(
      content.includes(field),
      `docs/PRIVACY.md must explicitly document collected field: ${field}`
    );
  }

  // Verify retention, deletion and desensitization topics
  assert.ok(content.includes('软删除') || content.includes('deleted_at'), 'Must describe deletion handling');
  assert.ok(content.includes('脱敏'), 'Must describe data desensitization');
  assert.ok(content.includes('wx.openLocation'), 'Must describe wx.openLocation client safety');
});

test('Third-Party Data Compliance Check: docs/THIRD_PARTY_DATA.md lists all providers, licenses, links, and dates', () => {
  const thirdPartyDocPath = path.join(REPO_ROOT, 'docs/THIRD_PARTY_DATA.md');
  assert.ok(fs.existsSync(thirdPartyDocPath), 'docs/THIRD_PARTY_DATA.md must exist');

  const content = fs.readFileSync(thirdPartyDocPath, 'utf-8');

  // Verify all 4 providers documented
  assert.ok(content.includes('高德开放平台'), 'Must document AMap provider');
  assert.ok(content.includes('和风天气'), 'Must document QWeather provider');
  assert.ok(content.includes('大语言模型') || content.includes('LLM'), 'Must document LLM provider');
  assert.ok(content.includes('微信开放平台'), 'Must document WeChat Mini Program platform');

  // Verify links and date
  assert.ok(content.includes('https://lbs.amap.com'), 'Must contain official AMap link');
  assert.ok(content.includes('https://dev.qweather.com') || content.includes('https://www.qweather.com'), 'Must contain official QWeather link');
  assert.ok(content.includes('2026-09-01'), 'Must record review date');
  assert.ok(content.includes('7 天') || content.includes('poiTtlDays'), 'Must document POI caching policy');
});

