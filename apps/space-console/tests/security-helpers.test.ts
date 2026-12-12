import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isHandoffVisible,
  resolveHandoffTargetApp,
} from '../src/chat/security-helpers';

test('handoff visibility and target resolution handle AWAITING_HUMAN and agent.handoff', () => {
  assert.equal(isHandoffVisible('HUMAN_TAKEOVER', null), false);
  assert.equal(isHandoffVisible('AWAITING_HUMAN', null), true);
  assert.equal(isHandoffVisible('AGENT_CONTROL', { active: true, reason: '完成登录' }), true);
  assert.equal(isHandoffVisible('AGENT_CONTROL', { active: false }), false);

  assert.equal(resolveHandoffTargetApp(null), 'chromium');
  assert.equal(resolveHandoffTargetApp({ active: true, app: 'foot' }), 'foot');
});
