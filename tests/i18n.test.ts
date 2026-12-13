import { describe, expect, it } from 'vitest';
import en from '../src/locales/en.json';
import * as gl from '../src/lib/gitlabSample';
import * as tour from '../src/lib/tourSample';
import { merge3, merge3Counts, splitLines } from '../src/lib/diff/merge3';
import { fill, i18n, packTemplate, parsePack, resolveLang, setAddedPacks, setLang, tl, trMessage } from '../src/lib/i18n.svelte';

const messages = en.messages as Record<string, string>;

/** src の中の tl('…') のキーをすべて集める */
const SRC = import.meta.glob('../src/**/*.{svelte,ts}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
function collectKeys(): Map<string, string> {
  const keys = new Map<string, string>();
  for (const [p, text] of Object.entries(SRC)) {
    for (const m of text.matchAll(/\b(?:(?:tl|tk|ft|fileAlts)\(|pickByLabel\([^,()]*,)\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)")/g)) {
      const raw = m[1] ?? m[2];
      const k = raw.replace(/\\(.)/g, (_: string, c: string) => (c === 'n' ? '\n' : c === 'r' ? '\r' : c === 't' ? '\t' : c));
      if (!keys.has(k)) keys.set(k, p);
    }
  }
  return keys;
}

const holes = (s: string) => [...s.matchAll(/\{([\w$]+)\}/g)].map((m) => m[1]).sort();

describe('言語パック（英語）', () => {
  const keys = collectKeys();

  it('画面のすべての文言に英語の訳がある', () => {
    const missing = [...keys].filter(([k]) => !messages[k]).map(([k, f]) => `${f}: ${k}`);
    expect(missing, '足りない訳は node scripts/i18n-keys.mjs で一覧にできる').toEqual([]);
  });

  it('訳の差し込み（{名前}）が原文と同じ', () => {
    const bad = Object.entries(messages).filter(([k, v]) => holes(k).join() !== holes(v).join()).map(([k]) => k);
    expect(bad).toEqual([]);
  });
});

describe('文言の切り替え', () => {
  it('日本語は原文のまま、英語は訳を出す', () => {
    setLang('ja');
    expect(tl('保存')).toBe('保存');
    expect(tl('{n} 件', { n: 3 })).toBe('3 件');
    setLang('en');
    expect(tl('保存')).toBe('Save');
    expect(tl('{n} 本', { n: 2 })).toBe('2');
    expect(tl('訳の無い文言')).toBe('訳の無い文言');
    setLang('ja');
  });

  it('差し込みは名前で置き換え、無い名前は残す', () => {
    expect(fill('{a} と {b}', { a: 1 })).toBe('1 と {b}');
  });

  it('Rust から届く文言も訳す（差し込みのある型・「文言：理由」の形）', () => {
    setLang('en');
    expect(trMessage('Tauri 環境ではありません')).toBe('Not running in Tauri');
    expect(trMessage('言語パックを追加できません：Tauri 環境ではありません')).toBe("Can't add the language pack: Not running in Tauri");
    expect(trMessage('知らない文言')).toBe('知らない文言');
    // Rust の format! の {} は {p0} として訳に当てはめる
    expect(trMessage('GitLab が混んでいます。30 秒ほど待ってからやり直してください')).toBe('GitLab is busy. Wait about 30 seconds and try again');
    expect(trMessage('ファイルが大きすぎます：120 MB。64 MB 以下のファイルを指定してください')).toBe('File too large: 120 MB. Specify a file of 64 MB or less');
    // 差し込まれた部分も訳す
    expect(trMessage('ファイルとフォルダが多すぎて取得できません。取得できるのは 300000 件までです。設定の「メモリ」を大容量にすると増やせます。比べるフォルダを絞ってください')).toBe(
      'Too many files and folders to fetch. Up to 300000 can be fetched (set “Memory” to Large in Settings for more). Narrow down the folder to compare',
    );
    setLang('ja');
    expect(trMessage('Tauri 環境ではありません')).toBe('Tauri 環境ではありません');
  });

  it('追加した言語パックを選べ、足りない訳は英語で出す', () => {
    setAddedPacks([{ code: 'fr', name: 'Français', messages: { 保存: 'Enregistrer' } }, { code: 'bad' }, { code: 'en', name: 'x', messages: {} }]);
    expect(i18n.packs.map((p) => p.code)).toEqual(['ja', 'en', 'fr']);
    setLang('fr');
    expect(tl('保存')).toBe('Enregistrer');
    expect(tl('閉じる')).toBe('Close');
    setAddedPacks([]);
    expect(i18n.lang).toBe('ja');
  });

  it('設定が空なら Windows の言語に合わせる', () => {
    expect(resolveLang('en')).toBe('en');
    expect(resolveLang('zz')).toBe(navigator.language.toLowerCase().startsWith('ja') ? 'ja' : 'en');
  });

  it('言語パックの形を確かめる', () => {
    expect(parsePack({ code: 'pt-BR', name: ' Português ', messages: { a: 'b', c: 1 } })).toEqual({ code: 'pt-BR', name: 'Português', messages: { a: 'b' } });
    expect(parsePack({ code: '../x', name: 'x', messages: {} })).toBeNull();
    expect(parsePack({ code: 'fr', name: '', messages: {} })).toBeNull();
    const tpl = JSON.parse(packTemplate());
    expect(tpl.code).toBe('xx');
    expect(Object.keys(tpl.messages).length).toBe(Object.keys(messages).length);
  });
});

describe('ツアー・使い方のサンプル（英語）', () => {
  const JP = /[\u3040-\u30ff\u4e00-\u9fff]/;
  it('英語の画面では、サンプル資料と GitLab のサンプルに日本語を出さない', () => {
    tour.setTourSampleLang('en');
    gl.setGitlabSampleLang('en');
    try {
      for (const s of [tour.TOUR_LEFT, tour.TOUR_RIGHT, tour.TOUR_THEIRS, tour.TOUR_LEFT_NAME, tour.TOUR_RIGHT_NAME, tour.TOUR_THEIRS_NAME]) expect(s).not.toMatch(JP);
      const data = JSON.stringify([gl.SAMPLE_PROJECT, gl.SAMPLE_FILE, gl.SAMPLE_COMMITS, gl.SAMPLE_HEADS, gl.SAMPLE_TREE, gl.SAMPLE_MRS, gl.SAMPLE_MR_DETAIL, gl.sampleMrThreads(), gl.sampleFolderResult()]);
      expect(data).not.toMatch(JP);
      expect(gl.SAMPLE_TREE.docs.some((i) => i.path === gl.SAMPLE_FILE)).toBe(true);
      // ツアーのコメントの引用（訳したもの）が、英語の資料の行にある
      setLang('en');
      for (const q of ['- メモリ 8GB 以上（推奨）', '- 1 ファイルの大きさは 50MB まで']) expect(tour.TOUR_RIGHT.split('\n')).toContain(tl(q));
      // 3 者比較のサンプルは英語でも 4 種類の変更をすべて含む
      const n = merge3Counts(merge3(splitLines(tour.TOUR_LEFT), splitLines(tour.TOUR_RIGHT), splitLines(tour.TOUR_THEIRS)));
      expect(Math.min(n.mine, n.theirs, n.same, n.conflict)).toBeGreaterThan(0);
    } finally {
      setLang('ja');
      tour.setTourSampleLang('ja');
      gl.setGitlabSampleLang('ja');
    }
    expect(tour.TOUR_LEFT_NAME).toBe('製品仕様書_v1.md');
    expect(gl.SAMPLE_FILE).toBe('docs/製品仕様書.md');
  });
});
