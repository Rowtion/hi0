import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCsvMatrix, parsePasswordExportCsv } from '../src/native-apps/vault-csv.js';

test('parseCsvMatrix handles quoted commas, escaped quotes, BOM, and CRLF', () => {
  const raw = '\uFEFFname,url,username,password\r\n"GitHub, Inc.",https://github.com/login,alice,"p""a,ss"\r\n';
  const rows = parseCsvMatrix(raw);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], ['name', 'url', 'username', 'password']);
  assert.deepEqual(rows[1], ['GitHub, Inc.', 'https://github.com/login', 'alice', 'p"a,ss']);
});

test('parsePasswordExportCsv parses Chrome/Edge/Safari format, deduplicates, and recommends work domains first', () => {
  const csv = [
    'name,url,username,password,note',
    'Random Forum,https://forum.example.org/login,bob,secret1,',
    'GitHub,https://github.com/login,alice@corp.com,gh_pass_1,',
    'GitHub Duplicate,https://www.github.com/session,ALICE@corp.com,gh_pass_2,',
    'Feishu,https://www.feishu.cn/messenger/,alice@corp.com,feishu_pass,',
    'Empty Pass,https://linear.app/login,alice@corp.com,,',
  ].join('\n');

  const entries = parsePasswordExportCsv(csv);
  assert.equal(entries.length, 3);
  // Recommended Hi0 Store work domains are sorted first
  assert.equal(entries[0]?.recommended, true);
  assert.equal(entries[1]?.recommended, true);
  assert.equal(entries[2]?.recommended, false);
  assert.equal(entries[2]?.domain, 'forum.example.org');

  const github = entries.find((e) => e.domain === 'github.com');
  assert.ok(github);
  assert.equal(github.username, 'alice@corp.com');
  assert.equal(github.secret, 'gh_pass_1');
});

test('parsePasswordExportCsv parses 1Password and Bitwarden column headers', () => {
  const onePass = [
    'Title,Website,Username,Password',
    'Notion Workspace,https://www.notion.so/login,team@hi0.dev,notion_secret',
  ].join('\n');
  const parsed1p = parsePasswordExportCsv(onePass);
  assert.equal(parsed1p.length, 1);
  assert.equal(parsed1p[0]?.domain, 'notion.so');
  assert.equal(parsed1p[0]?.recommended, true);

  const bitwarden = [
    'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password',
    ',,login,Figma Design,,,,https://www.figma.com/login,designer@hi0.dev,figma_secret',
  ].join('\n');
  const parsedBw = parsePasswordExportCsv(bitwarden);
  assert.equal(parsedBw.length, 1);
  assert.equal(parsedBw[0]?.label, 'Figma Design');
  assert.equal(parsedBw[0]?.domain, 'figma.com');
  assert.equal(parsedBw[0]?.username, 'designer@hi0.dev');
  assert.equal(parsedBw[0]?.recommended, true);
});
