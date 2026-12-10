import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  getLocale,
  normalizeLocale,
  preloadLocale,
  setLocale,
  t,
  tp,
  type LocaleId,
} from '../src/i18n';

const __dirname = dirname(fileURLToPath(import.meta.url));
const LOCALES_DIR = join(__dirname, '../src/i18n/locales');
const NAMESPACES = ['core', 'desktop', 'settings', 'chat', 'apps'] as const;
const FLAG_EMOJI_RE = /[\u{1F1E6}-\u{1F1FF}]{2}/u;
const HAN_CHAR_RE = /[\u4e00-\u9fff]/;
const NON_HAN_LOCALES = new Set<LocaleId>(['en', 'ko', 'fr', 'de', 'es', 'it', 'pt-BR', 'ru']);
const PLURAL_SUFFIX_RE = /_(zero|one|two|few|many|other)$/;

function readNamespace(locale: LocaleId, ns: (typeof NAMESPACES)[number]): Record<string, string> {
  const filePath = join(LOCALES_DIR, locale, `${ns}.json`);
  return JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, string>;
}

function extractPlaceholders(value: string): string[] {
  return [...value.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
}

test('SUPPORTED_LOCALES defines the 11 canonical BCP 47 locales with pure autonyms and zero flags', () => {
  assert.equal(SUPPORTED_LOCALES.length, 11);
  assert.deepEqual(
    SUPPORTED_LOCALES.map((l) => l.id),
    ['zh-Hans', 'zh-Hant', 'en', 'ja', 'ko', 'fr', 'de', 'es', 'it', 'pt-BR', 'ru'],
  );
  const seenAutonyms = new Set<string>();
  for (const loc of SUPPORTED_LOCALES) {
    assert.ok(loc.autonym.trim().length > 0, `empty autonym for ${loc.id}`);
    assert.ok(!FLAG_EMOJI_RE.test(loc.autonym), `flag emoji forbidden in autonym for ${loc.id}`);
    assert.ok(!seenAutonyms.has(loc.autonym), `duplicate autonym: ${loc.autonym}`);
    seenAutonyms.add(loc.autonym);
  }
});

test('normalizeLocale maps canonical, legacy region-tagged, and underscore locales cleanly', () => {
  assert.equal(normalizeLocale('zh-Hans'), 'zh-Hans');
  assert.equal(normalizeLocale('zh-CN'), 'zh-Hans');
  assert.equal(normalizeLocale('zh_SG'), 'zh-Hans');
  assert.equal(normalizeLocale('zh-TW'), 'zh-Hant');
  assert.equal(normalizeLocale('zh-HK'), 'zh-Hant');
  assert.equal(normalizeLocale('zh-MO'), 'zh-Hant');
  assert.equal(normalizeLocale('zh-Hant-TW'), 'zh-Hant');
  assert.equal(normalizeLocale('en-US'), 'en');
  assert.equal(normalizeLocale('en-GB'), 'en');
  assert.equal(normalizeLocale('ja-JP'), 'ja');
  assert.equal(normalizeLocale('ko-KR'), 'ko');
  assert.equal(normalizeLocale('fr-CA'), 'fr');
  assert.equal(normalizeLocale('de-CH'), 'de');
  assert.equal(normalizeLocale('es-MX'), 'es');
  assert.equal(normalizeLocale('it-IT'), 'it');
  assert.equal(normalizeLocale('pt'), 'pt-BR');
  assert.equal(normalizeLocale('pt-PT'), 'pt-BR');
  assert.equal(normalizeLocale('ru-RU'), 'ru');
  assert.equal(normalizeLocale('xx-YY'), null);
  assert.equal(normalizeLocale(null), null);
});

test('all 11 locales have 100% key parity, placeholder parity, and neutrality compliance across all 5 namespaces', () => {
  for (const ns of NAMESPACES) {
    const master = readNamespace('zh-Hans', ns);
    const masterKeys = Object.keys(master);
    assert.ok(masterKeys.length > 0, `zh-Hans/${ns}.json should not be empty`);

    for (const { id: locale } of SUPPORTED_LOCALES) {
      const dict = readNamespace(locale, ns);
      const dictKeys = Object.keys(dict);

      const missing = masterKeys.filter((k) => !(k in dict));
      assert.deepEqual(missing, [], `${locale}/${ns}.json is missing keys`);

      const extra = dictKeys.filter((k) => {
        if (k in master) return false;
        // Allow valid CLDR plural sibling keys if the base key or _other exists in master
        const base = k.replace(PLURAL_SUFFIX_RE, '');
        return !(base in master || `${base}_other` in master);
      });
      assert.deepEqual(extra, [], `${locale}/${ns}.json has unexpected extra keys`);

      for (const [key, val] of Object.entries(dict)) {
        assert.equal(typeof val, 'string', `${locale}/${ns}.json[${key}] must be a string`);
        assert.ok(val.trim().length > 0, `${locale}/${ns}.json[${key}] must not be empty`);
        assert.ok(
          !FLAG_EMOJI_RE.test(val),
          `country flag emoji forbidden in ${locale}/${ns}.json[${key}]: ${val}`,
        );
        assert.ok(
          !/国内镜像|语言与地区/.test(val),
          `non-neutral regional phrasing forbidden in ${locale}/${ns}.json[${key}]: ${val}`,
        );
        if (NON_HAN_LOCALES.has(locale)) {
          assert.ok(
            !HAN_CHAR_RE.test(val),
            `unexpected Han character in ${locale}/${ns}.json[${key}]: ${val}`,
          );
        }

        const masterKey = key in master ? key : `${key.replace(PLURAL_SUFFIX_RE, '')}_other`;
        if (masterKey in master) {
          assert.deepEqual(
            extractPlaceholders(val),
            extractPlaceholders(master[masterKey]),
            `placeholder mismatch in ${locale}/${ns}.json[${key}]`,
          );
        }
      }
    }
  }
});

test('runtime setLocale dynamically loads all 11 locales and switches translations cleanly', async () => {
  const original = getLocale();
  try {
    for (const { id } of SUPPORTED_LOCALES) {
      await preloadLocale(id);
      const active = await setLocale(id, { persist: false });
      assert.equal(active, id);
      assert.equal(getLocale(), id);
      const welcome = t('onboarding.welcome.heading');
      assert.ok(welcome.length > 0 && welcome !== 'onboarding.welcome.heading');
    }

    await setLocale('en', { persist: false });
    assert.equal(t('common.save'), 'Save');
    assert.equal(t('onboarding.step.welcome'), 'Welcome to Hi0 Computer');

    await setLocale('ja', { persist: false });
    assert.equal(t('common.save'), '保存');

    await setLocale('ru', { persist: false });
    assert.equal(t('common.save'), 'Сохранить');
    assert.ok(tp('common.save', 1).length > 0);
  } finally {
    await setLocale(original || DEFAULT_LOCALE, { persist: false });
  }
});

test('generated-tokens.css switches CJK font stacks cleanly for zh-Hant, ja, and ko', () => {
  const css = readFileSync(join(__dirname, '../src/styles/generated-tokens.css'), 'utf8');
  assert.match(css, /:root:lang\(zh-Hant\)\s*\{[^}]*"PingFang TC"[^}]*"Noto Sans CJK TC"/s);
  assert.match(css, /:root:lang\(ja\)\s*\{[^}]*"Hiragino Sans"[^}]*"Noto Sans CJK JP"/s);
  assert.match(css, /:root:lang\(ko\)\s*\{[^}]*"Apple SD Gothic Neo"[^}]*"Noto Sans CJK KR"/s);
  assert.doesNotMatch(css, /\.arc-ui\s*\{[^}]*PingFang SC/s);
});
