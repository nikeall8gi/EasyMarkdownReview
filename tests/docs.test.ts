/**
 * README（GitHub 用・リリース同梱用）の画像やリンク先が存在し、
 * インストーラーに同梱するファイル（tauri.conf.json の resources）がそろっていることを確認する。
 */
import { describe, it, expect } from 'vitest';
import tauriConf from '../src-tauri/tauri.conf.json';

const DOCS = import.meta.glob(['../README.md', '../README.en.md', '../release/README.md', '../release/README.en.md', '../samples/README.md', '../samples/README.en.md', '../SECURITY.md'], {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>;

/** a/b/../c → a/c（先頭の .. は残す） */
function normalize(p: string): string {
  const out: string[] = [];
  for (const s of p.split('/')) {
    if (s === '' || s === '.') continue;
    if (s === '..' && out.length && out[out.length - 1] !== '..') out.pop();
    else out.push(s);
  }
  return out.join('/');
}

/** リポジトリ内のファイル一覧（中身は読まない）。tests/ から見た相対パスに正規化する */
const FILES = new Set(
  Object.keys(import.meta.glob([
    '../*', '../docs/**/*', '../release/**/*', '../samples/**/*', '../scripts/**/*', '../tests/**/*',
    '../src/**/*', '../src-tauri/*', '../src-tauri/icons/**/*', '../src-tauri/src/**/*', '../src-tauri/tests/**/*',
  ])).map((k) => normalize('../tests/' + k)),
);
FILES.add('../tests/docs.test.ts');

/** ファイル、またはファイルを含むフォルダが存在するか（p は tests/ から見た相対パス） */
function exists(p: string): boolean {
  const n = normalize(p);
  if (FILES.has(n)) return true;
  for (const f of FILES) if (f.startsWith(n.replace(/\/$/, '') + '/')) return true;
  return false;
}

/** Markdown 内のローカルな画像・リンク先（http や # で始まるもの、コード中の例を除く） */
function localTargets(md: string): string[] {
  const out: string[] = [];
  for (const m of md.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '').matchAll(/!?\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const t = m[1];
    if (/^(https?:|mailto:|#)/.test(t)) continue;
    out.push(decodeURIComponent(t.split('#')[0]));
  }
  // HTML で書いた画像（GitHub 用 README の中央寄せのスクリーンショットなど）
  for (const m of md.matchAll(/<img\s[^>]*src="([^"]+)"/g)) if (!/^https?:/.test(m[1])) out.push(decodeURIComponent(m[1]));
  return out;
}

/**
 * 見出しの ID（GitHub と同じ規則）。小文字にし、文字・数字・_・空白・ハイフン以外を除いて空白をハイフンにする。
 * 同じ見出しは 2 つ目から -1, -2 … を付ける。コードブロックの中の # は見出しにしない
 */
function headingIds(md: string): Set<string> {
  const ids = new Set<string>();
  const seen = new Map<string, number>();
  for (const m of md.replace(/```[\s\S]*?```/g, '').matchAll(/^#{1,6}[ \t]+(.+)$/gm)) {
    const id = m[1].trim().toLowerCase().replace(/[^\p{Alphabetic}\p{M}\p{Nd}\p{Pc} -]/gu, '').replace(/ /g, '-');
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    ids.add(n ? `${id}-${n}` : id);
  }
  return ids;
}

/** 行き先の見出しが無いページ内リンク（[…](#…)。コード中の例を除く） */
function missingAnchors(md: string): string[] {
  const ids = headingIds(md);
  const body = md.replace(/```[\s\S]*?```/g, '').replace(/`[^`\r\n]*`/g, '');
  return [...body.matchAll(/\]\(#([^)\s]+)\)/g)].map((m) => decodeURIComponent(m[1])).filter((l) => !ids.has(l));
}

describe.each(['README.md', 'README.en.md', 'release/README.md', 'release/README.en.md', 'samples/README.md', 'samples/README.en.md', 'SECURITY.md'])('%s', (file) => {
  const md = DOCS['../' + file];
  const dir = '../' + file.split('/').slice(0, -1).join('/');

  it('参照している画像・ファイルがすべて存在する', () => {
    expect(md).toBeTruthy();
    const missing = localTargets(md).filter((t) => !exists(`${dir}/${t}`));
    expect(missing).toEqual([]);
  });

  it('ページ内リンク（#見出し）の行き先がある', () => {
    expect(missingAnchors(md)).toEqual([]);
  });

  it('画面の絵はアスキーアートではなく画像で示す', () => {
    expect(md).not.toMatch(/[┌└├┬┴│].*[┐┘┤]/);
  });
});

describe('ページ内リンクの確かめ方', () => {
  it('行き先の無いリンクだけを見つける（コード中の例は数えない）', () => {
    const md = [
      '# 使い方ガイド',
      '## 10. GitLab の資料を比較する',
      '### GitLab のフォルダを比較する',
      '## 補足',
      '## 補足',
      '```bash',
      '# 見出しではないコメント',
      '[コード中の例](#無い見出し)',
      '```',
      '書き方の例：`[文字](#無い見出し)`',
      '[章](#10-gitlab-の資料を比較する)・[節](#gitlab-のフォルダを比較する)・[2 つ目](#補足-1)・[無い章](#11-設定)・[コメント](#見出しではないコメント)',
    ].join('\r\n');
    expect(missingAnchors(md)).toEqual(['11-設定', '見出しではないコメント']);
  });
});

describe('リリース用 README', () => {
  const md = DOCS['../release/README.md'];

  it('主要な使い方と今回の機能を説明している', () => {
    for (const k of ['インストール', 'Ctrl+O', 'プレビュー差分', '差分箇所のみ', 'スクロールを連動', 'テキスト比較とスクロール連動', '記入者', 'Markdown で書き出し', '外部通信', 'Mermaid', 'ショートカット']) {
      expect(md, k).toContain(k);
    }
  });

  it('インストーラーに README と画像を同梱する', () => {
    const res = (tauriConf.bundle as { resources?: Record<string, string> }).resources ?? {};
    expect(Object.values(res)).toContain('README.md');
    for (const src of Object.keys(res)) expect(exists('../src-tauri/' + src), src).toBe(true); // src は src-tauri からの相対パス
    // README（日本語・英語）が参照する画像は同梱先にもある
    for (const doc of [md, DOCS['../release/README.en.md']]) for (const t of localTargets(doc)) expect(Object.values(res), t).toContain(t);
    expect(Object.values(res)).toContain('README.en.md');
  });
});

describe('はじめてのツアー', () => {
  const SRC = import.meta.glob('../src/**/*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const tour = SRC['../src/components/Tour.svelte'];
  const others = Object.entries(SRC).filter(([k]) => !k.endsWith('Tour.svelte')).map(([, v]) => v).join('\n');

  it('ツアーが指す部品（data-tour）がすべて画面に存在する', () => {
    const names = [...tour.matchAll(/data-tour="([^"]+)"/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(5);
    expect(names.filter((n) => !others.includes(`data-tour="${n}"`))).toEqual([]);
  });

  it('比較の表示切替は下表示ボタン（Ctrl+J）で案内する', () => {
    const toolbar = SRC['../src/components/Toolbar.svelte'];
    expect(toolbar).toContain('data-tour="bottompane"');
    expect(toolbar).not.toMatch(/t\.view === 'side'/); // 比較用の［テキスト／並列／見え消し］は置かない
    expect(tour).toContain('Ctrl+J');
    expect(DOCS['../release/README.md']).toContain('Ctrl+J');
    expect(DOCS['../README.md']).toContain('Ctrl+J');
  });
});

describe('左右の幅の調整', () => {
  const SRC = import.meta.glob('../src/**/*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  it('テキスト比較とプレビュー差分は別々の設定で幅を保存する', () => {
    expect(SRC['../src/components/TextDiffView.svelte']).toContain("app.update('textSplitRatio'");
    expect(SRC['../src/components/CompareTabView.svelte']).toContain("app.update('previewSplitRatio'");
    expect(SRC['../src/components/PreviewPane.svelte']).toMatch(/class="emr-vsplit"/);
    expect(SRC['../src/popup/PopupApp.svelte']).toContain('onSplit={saveSplit}');
    // ［横いっぱい］は、プレビューを出すすべての画面で切り替えられる
    for (const f of ['components/PreviewTabView', 'components/CompareTabView', 'components/GitLabView', 'popup/PopupApp']) expect(SRC[`../src/${f}.svelte`], f).toContain('onWide=');
    expect(SRC['../src/components/GitLabView.svelte']).toContain("app.update('gitlabSplitRatio'");
    expect(SRC['../src/components/GitLabView.svelte']).toMatch(/class="emr-vsplit gsplit"/);
  });
  it('ツアー・ヘルプ・README で案内する', () => {
    expect(SRC['../src/components/Tour.svelte']).toContain('左右の境目をドラッグ');
    expect(SRC['../src/components/HelpView.svelte']).toContain('左右の境目をドラッグ');
    expect(DOCS['../release/README.md']).toContain('左右の境目をドラッグ');
  });
});

describe('Mermaid 図の差分の案内', () => {
  const SRC = import.meta.glob('../src/**/*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  it('凡例・ヘルプ・README で、図の印の意味・Alt+B で変更前の図・クリックで拡大を案内する', () => {
    const pane = SRC['../src/components/PreviewPane.svelte'];
    for (const k of ['追加した図形', '削除した図形', '文字が変わった図形', 'Alt+B で変更前の図']) expect(pane, k).toContain(k);
    expect(SRC['../src/components/HelpView.svelte']).toContain('変わった文字だけ');
    expect(SRC['../src/components/Tour.svelte']).toContain('図のクリックで大きく');
    for (const k of ['変わった文字だけ', '変更前の図', '`Alt+B`', '図をクリックすると大きく', '別ウィンドウで表示中']) expect(DOCS['../release/README.md'], k).toContain(k);
    // 「メイン」は何を指すか分かりにくいので、画面の文言には使わない
    const popup = SRC['../src/popup/PopupApp.svelte'];
    expect(popup).not.toContain('メインと連動');
    expect(popup).not.toContain('メインウィンドウで');
    expect(popup).toContain('テキスト比較とスクロール連動');
  });
});

describe('ブックマークの案内', () => {
  const SRC = import.meta.glob('../src/**/*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  it('ツールバー・ツアー・ヘルプ・README で、付け方・移動・一覧を案内する', () => {
    const bar = SRC['../src/components/Toolbar.svelte'];
    expect(bar).toContain('data-tour="bookmark"');
    expect(bar).toContain('function bookmarkMenu');
    expect(SRC['../src/components/Tour.svelte']).toContain('[data-tour="bookmark"]');
    expect(SRC['../src/components/HelpView.svelte']).toContain('行番号の左をクリック');
    for (const k of ['行番号の左をクリック', '［ブックマーク］']) {
      expect(DOCS['../release/README.md'], k).toContain(k);
      expect(DOCS['../README.md'], k).toContain(k);
    }
  });
});
