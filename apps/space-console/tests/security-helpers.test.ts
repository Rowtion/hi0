import assert from 'node:assert/strict';
import test from 'node:test';
import { setLocale } from '../src/i18n';
import {
  formatVaultSummaryLine,
  getRiskDisplay,
  getVaultKindLabel,
  isHandoffVisible,
  parseStdioArgs,
  removePendingApproval,
  resolveHandoffTargetApp,
  upsertPendingApproval,
  type ApprovalRequest,
} from '../src/chat/security-helpers';

test('getRiskDisplay maps all approval risk categories to Chinese badges and tones', async () => {
  await setLocale('zh-Hans', { persist: false });
  assert.deepEqual(getRiskDisplay('delete'), { label: '删除', tone: 'danger' });
  assert.deepEqual(getRiskDisplay('payment'), { label: '支付', tone: 'danger' });
  assert.deepEqual(getRiskDisplay('install'), { label: '安装', tone: 'warning' });
  assert.deepEqual(getRiskDisplay('outbound'), { label: '外发', tone: 'warning' });
  assert.deepEqual(getRiskDisplay('privileged'), { label: '敏感操作', tone: 'warning' });
  assert.deepEqual(getRiskDisplay('unknown'), { label: '敏感操作', tone: 'warning' });
});

test('upsertPendingApproval and removePendingApproval maintain deduplicated queue order', () => {
  const req1: ApprovalRequest = {
    id: 'apr-1',
    tool: 'shell_exec',
    risk: 'delete',
    title: '删除构建目录',
    summary: 'rm -rf dist',
    target: 'dist/',
    createdAt: '2026-11-29T10:00:00Z',
  };
  const req2: ApprovalRequest = {
    id: 'apr-2',
    tool: 'ui_act',
    risk: 'payment',
    title: '确认付款',
    summary: '点击立即支付按钮',
    createdAt: '2026-11-29T10:00:05Z',
  };

  let queue = upsertPendingApproval([], req1);
  queue = upsertPendingApproval(queue, req2);
  assert.equal(queue.length, 2);

  queue = upsertPendingApproval(queue, { ...req1, summary: 'updated summary' });
  assert.equal(queue.length, 2);
  assert.equal(queue[0].summary, 'updated summary');

  queue = removePendingApproval(queue, 'apr-1');
  assert.deepEqual(
    queue.map((item) => item.id),
    ['apr-2'],
  );
});

test('handoff visibility and target resolution handle AWAITING_HUMAN and agent.handoff', () => {
  assert.equal(isHandoffVisible('HUMAN_TAKEOVER', null), false);
  assert.equal(isHandoffVisible('AWAITING_HUMAN', null), true);
  assert.equal(isHandoffVisible('AGENT_CONTROL', { active: true, reason: '完成登录' }), true);
  assert.equal(isHandoffVisible('AGENT_CONTROL', { active: false }), false);

  assert.equal(resolveHandoffTargetApp(null), 'chromium');
  assert.equal(resolveHandoffTargetApp({ active: true, app: 'foot' }), 'foot');
});

test('parseStdioArgs splits quoted arguments and whitespace cleanly', () => {
  assert.deepEqual(parseStdioArgs(''), []);
  assert.deepEqual(
    parseStdioArgs('-y @modelcontextprotocol/server-filesystem "/tmp/my space"'),
    ['-y', '@modelcontextprotocol/server-filesystem', '/tmp/my space'],
  );
});

test('vault formatting omits secrets and renders clean summary metadata', () => {
  assert.equal(
    formatVaultSummaryLine({
      label: 'GitHub',
      domain: 'github.com',
      username: 'alice',
    }),
    'GitHub · github.com · alice',
  );
  assert.equal(
    formatVaultSummaryLine({
      label: 'OpenAI Key',
      domain: 'api.openai.com',
      username: '',
    }),
    'OpenAI Key · api.openai.com',
  );
  assert.equal(getVaultKindLabel('login'), '登录');
  assert.equal(getVaultKindLabel('token'), '令牌');
  assert.equal(getVaultKindLabel('note'), '备注');
});
