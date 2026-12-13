/**
 * ヘルプを短く図で・太字は大事な所だけ・アクセスキーの（A）表記をやめる・タブの隙間 0・
 * スタート画面をスクロール前提にしない・1 ファイルのプレビューとソース／ポップアップのスクロール連動
 */
import { describe, it, expect } from 'vitest';
// @ts-ignore 型定義（@types/node）を入れずに、テストでだけ Node の fs を使う
import { readFileSync, readdirSync } from 'node:fs';

const SRC = import.meta.glob('../src/**/*.{svelte,ts}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const src = (p: string) => SRC[`../src/${p}`];
const css = readFileSync('src/styles/fluent.css', 'utf8') as string;

/** タグを外した文字列 */
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\{[^}]*\}/g, '').trim();

describe('使い方（ヘルプ）は短く、図で見せる', () => {
  const help = src('components/HelpView.svelte');
  const body = help.slice(help.indexOf('<div class="body" bind:this={body}>'), help.indexOf('<style>'));

  it('文中の太字（<b>）を使わない', () => {
    expect(body).not.toMatch(/<b[\s>]/);
    // よくある質問の問いも太字にしない
    expect(help).not.toMatch(/\.qa summary \{[^}]*font-weight/);
  });

  it('説明（リード・手順・箇条書き・ヒント・図の説明）は 60 文字まで、「。」を使わない', () => {
    const parts = [
      ...[...body.matchAll(/<p class="(?:lead|cap)">([\s\S]*?)<\/p>/g)].map((m) => m[1]),
      ...[...body.matchAll(/<div class="fstep[\s\S]*?<p>([\s\S]*?)<\/p>/g)].map((m) => m[1]),
      ...[...body.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]),
      ...[...body.matchAll(/<span class="ttl">[^<]*(?:<kbd>[^<]*<\/kbd>)?<\/span>\s*<span>([\s\S]*?)<\/span>/g)].map((m) => m[1]),
    ].map(text);
    expect(parts.length).toBeGreaterThan(30);
    for (const t of parts) {
      expect(t.length, t).toBeLessThanOrEqual(60);
      expect(t, t).not.toContain('。');
    }
  });

  it('よくある質問の答えも 60 文字まで、「。」を使わない', () => {
    const faq = help.slice(help.indexOf('const faq'), help.indexOf('function onKey'));
    const answers = [...faq.matchAll(/\[(?:tl\()?'[^']+'\)?,\s*(?:tl\()?'([^']+)'\)?\]/g)].map((m) => m[1]);
    expect(answers.length).toBeGreaterThan(10);
    for (const a of answers) {
      expect(a.length, a).toBeLessThanOrEqual(60);
      expect(a, a).not.toContain('。');
    }
  });

  it('表示の種類は絵（設定画面と同じ図）で見せる', () => {
    for (const n of ['view-text', 'view-side', 'view-inline', 'sync']) expect(body).toContain(`<SettingsArt name="${n}"`);
    expect(src('components/SettingsArt.svelte')).toContain("name === 'sync'");
  });
});

describe('アプリの説明に「（…）。」の書き方を使わない', () => {
  /** コメントを除いた、画面に出る文字を含む部分 */
  const strip = (s: string) =>
    s
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');
  const rsFiles = (dir: string): string[] =>
    // @ts-ignore テストでだけ Node の fs を使う
    (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory: () => boolean }[]).flatMap((e) =>
      e.isDirectory() ? rsFiles(`${dir}/${e.name}`) : e.name.endsWith('.rs') ? [`${dir}/${e.name}`] : [],
    );

  it('画面の文字・ツアー・エラーメッセージ', () => {
    const files: [string, string][] = [
      ...Object.entries(SRC).filter(([p]) => !p.endsWith('devmock.ts')),
      ...rsFiles('src-tauri/src').map((p) => [p, readFileSync(p, 'utf8') as string] as [string, string]),
    ];
    const bad = files.flatMap(([p, s]) =>
      strip(s)
        .split('\n')
        .filter((l) => /[）)]。/.test(l) || /（[^（）]*。[^（）]*）/.test(l))
        .map((l) => `${p}: ${l.trim().slice(0, 80)}`),
    );
    expect(bad).toEqual([]);
  });

  it('README（リンクの末尾は除く）', () => {
    for (const p of ['README.md', 'release/README.md']) {
      const s = (readFileSync(p, 'utf8') as string).replace(/\]\([^)]*\)/g, ']');
      expect(s.split('\n').filter((l) => /[）)]。/.test(l)), p).toEqual([]);
    }
  });
});

describe('アクセスキーの（A）表記と太字', () => {
  it('ファイルの選択・検索の画面で、ラベルに（<u>X</u>）を付けない（キーはツールチップで示す）', () => {
    for (const p of ['components/SelectView.svelte', 'components/FindDialog.svelte']) {
      expect(src(p), p).not.toMatch(/\(<u>/);
      expect(src(p), p).toMatch(/title="Alt\+/);
    }
  });

  it('ボタンは通常の太さで、主ボタンだけ太字', () => {
    expect(css).toMatch(/\.btn \{[^}]*font-weight: 400/);
    expect(css).toMatch(/\.btn\.primary \{[^}]*font-weight: 600/);
  });
});

describe('タブの隙間', () => {
  it('タブの間は 0 で、輪郭（枠線）だけで区切る', () => {
    const bar = src('components/TabBar.svelte');
    expect(bar).toMatch(/\.tabbar \{[^}]*gap: 0/);
    expect(bar).toContain('.tab + .tab');
  });
});

describe('スタート画面はスクロール前提にしない', () => {
  const start = src('components/StartView.svelte');
  it('最近使った項目は、入る件数だけ表示して残りは「ほか N 件」', () => {
    expect(start).toContain('new ResizeObserver');
    expect(start).toContain('ほか {hidden} 件を表示');
    expect(start).toMatch(/\.start \{[^}]*overflow: hidden/);
  });
  it('ウィンドウの幅・高さに合わせて並べ方を変える', () => {
    expect(start).toContain('container-type: inline-size');
    expect(start).toContain('@container (min-width: 960px)');
    expect(start).toContain('@container (max-width: 760px)');
    expect(start).toContain('@media (max-height: 720px)');
  });
});

describe('1 ファイルのプレビュー：ソース・ポップアップとスクロール連動', () => {
  it('ソースは中央の行を書き出し、指定の行へ中央寄せでスクロールできる', () => {
    const ed = src('components/SourceEditor.svelte');
    expect(ed).toContain("addEventListener('scroll', onScroll");
    expect(ed).toContain('tab.sync = { left: n, right: n }');
    expect(ed).toMatch(/EditorView\.scrollIntoView\([^)]*\{ y: 'center' \}/);
  });

  it('分割表示ではプレビューとソースがお互いに追従する', () => {
    const v = src('components/PreviewTabView.svelte');
    expect(v).toContain("follow={tab.pview === 'split' ? (tab.sync ?? null) : null}");
    expect(v).toContain("scrollToLine?.('single', line)");
  });

  it('ポップアップは本体のソース・プレビューの位置に追従する', () => {
    expect(src('lib/popupSync.ts')).toContain("type: 'follow'");
    expect(src('App.svelte')).toContain("type: 'follow', tabId: t.id");
    const popup = src('popup/PopupApp.svelte');
    expect(popup).toContain("m.type === 'follow'");
    expect(popup).toContain('ソースとスクロール連動');
  });

  it('プレビューは描画後の高さで測り直し、利用者の操作でないスクロールは相手へ伝えない', () => {
    const pane = src('components/PreviewPane.svelte');
    // 画面外のブロックは高さが見積もり（content-visibility）なので、描かれた後に合わせ直す
    expect(pane).toMatch(/scrollToSideLine\(side, line, tries - 1\)/);
    expect(pane).toContain('function refollow()');
    // ホイール・キー・ドラッグの操作があったときだけ、利用者のスクロールとする
    expect(pane).toContain('onwheel={markInput}');
    expect(pane).toContain('onpointerdown={onPointerDown}');
  });
});
