import assert from 'node:assert/strict';
import test from 'node:test';
import { setLocale } from '../src/i18n';
import { formatActivitySummary, type LocalizableActivitySummary } from '../src/lib/activity-summary';

test('formatActivitySummary localizes structured MCP tool summaries across locales', async () => {
  const entries: Array<LocalizableActivitySummary & { en: string; zh: string; ja: string }> = [
    {
      summary: 'Check status & windows',
      summaryI18n: { key: 'activity.tool.appList' },
      en: 'Check status & windows',
      zh: '查看运行状态与窗口',
      ja: '状態とウィンドウを確認',
    },
    {
      summary: 'Open chromium',
      summaryI18n: { key: 'activity.tool.appLaunch', params: { app: 'chromium' } },
      en: 'Open chromium',
      zh: '打开 chromium',
      ja: 'chromium を開く',
    },
    {
      summary: 'Inspect UI tree · page',
      summaryI18n: { key: 'activity.tool.observePage' },
      en: 'Inspect UI tree · page',
      zh: '观察语义树 · 页面',
      ja: 'UI ツリーを解析 · ページ',
    },
    {
      summary: 'Canvas draw · 5 strokes',
      summaryI18n: { key: 'activity.tool.pointerStrokeCount', params: { count: 5 } },
      en: 'Canvas draw · 5 strokes',
      zh: '画布绘制 · 5 笔',
      ja: 'キャンバス描画 · 5 画',
    },
    {
      summary: 'Screenshot (desktop) → /workspace/out/shot.png',
      summaryI18n: {
        key: 'activity.tool.screenshotSave',
        params: { scope: 'desktop', path: '/workspace/out/shot.png' },
      },
      en: 'Screenshot (desktop) → /workspace/out/shot.png',
      zh: '截屏 (desktop) → /workspace/out/shot.png',
      ja: 'スクリーンショット (desktop) → /workspace/out/shot.png',
    },
    {
      summary: 'Wait for UI to settle',
      summaryI18n: { key: 'activity.tool.waitSettled' },
      en: 'Wait for UI to settle',
      zh: '等待界面稳定',
      ja: 'UI の安定を待機',
    },
    {
      summary: 'File write · /workspace/out/report.md',
      summaryI18n: {
        key: 'activity.tool.workspaceFiles',
        params: { action: 'write', path: '/workspace/out/report.md' },
      },
      en: 'File write · /workspace/out/report.md',
      zh: '文件 write · /workspace/out/report.md',
      ja: 'ファイル write · /workspace/out/report.md',
    },
  ];

  await setLocale('en', { persist: false });
  for (const e of entries) {
    assert.equal(formatActivitySummary(e, 'en'), e.en);
  }

  await setLocale('zh-Hans', { persist: false });
  for (const e of entries) {
    assert.equal(formatActivitySummary(e, 'zh-Hans'), e.zh);
  }

  await setLocale('ja', { persist: false });
  for (const e of entries) {
    assert.equal(formatActivitySummary(e, 'ja'), e.ja);
  }

  // Raw command summaries without summaryI18n pass through untouched
  assert.equal(formatActivitySummary({ summary: 'ls -la /workspace' }, 'en'), 'ls -la /workspace');
});
