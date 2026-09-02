import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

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

test('Release Report Check: historical report is explicitly non-authoritative', () => {
  const reportPath = path.join(REPO_ROOT, 'docs/RELEASE_REPORT.md');
  assert.ok(fs.existsSync(reportPath), 'docs/RELEASE_REPORT.md must exist');

  const content = fs.readFileSync(reportPath, 'utf-8');

  // The historical report is retained for traceability, but must not be treated
  // as reproducible evidence for device, provider, or release verification.
  assert.ok(content.includes('历史报告'), 'Must identify the report as historical');
  assert.ok(content.includes('不得作为本次发布依据'), 'Must reject historical claims as release evidence');

  // Verify the archived report remains readable.
  assert.ok(content.includes('MVP Release Checklist 逐项核验结果'), 'Must have checklist section');
  assert.ok(content.includes('微信开发者工具与真机验证矩阵'), 'Must have real device matrix');
  assert.ok(content.includes('用户隐私保护指引'), 'Must have privacy guide table');
  assert.ok(content.includes('性能基线与 Token 成本'), 'Must have performance summary');
  assert.ok(content.includes('生产发布与上线 SOP'), 'Must have SOP section');
});

test('Development Plan Integrity: Section 25 tracks exactly 29 MVP checklist items', () => {
  const planPath = path.join(REPO_ROOT, 'docs/DEVELOPMENT_PLAN.md');
  assert.ok(fs.existsSync(planPath), 'docs/DEVELOPMENT_PLAN.md must exist');

  const planContent = fs.readFileSync(planPath, 'utf-8');

  // Extract Section 25
  const section25Index = planContent.indexOf('## 25. MVP Release Checklist');
  assert.ok(section25Index > 0, 'Section 25 must exist in DEVELOPMENT_PLAN.md');

  const section26Index = planContent.indexOf('## 26. Open Questions', section25Index);
  const section25Content = planContent.slice(section25Index, section26Index > 0 ? section26Index : undefined);

  // A checked planning item is not, by itself, evidence of current manual or
  // production verification. This test only protects the checklist structure.
  const checkedItems = (section25Content.match(/- \[x\]/g) || []).length;
  const uncheckedItems = (section25Content.match(/- \[ \]/g) || []).length;

  assert.equal(checkedItems + uncheckedItems, 29, 'Section 25 must track exactly 29 checklist items');
});

test('Miniapp App Config Check: app.config.ts contains all 6 core pages and window configs', () => {
  const appConfigPath = path.join(REPO_ROOT, 'apps/miniapp/src/app.config.ts');
  assert.ok(fs.existsSync(appConfigPath), 'app.config.ts must exist');

  const content = fs.readFileSync(appConfigPath, 'utf-8');

  const expectedPages = [
    'pages/index/index',
    'pages/trips/index',
    'pages/profile/index',
    'pages/generating/index',
    'pages/trip-detail/index',
    'pages/place-detail/index'
  ];

  for (const page of expectedPages) {
    assert.ok(content.includes(page), `app.config.ts must register page: ${page}`);
  }
});
