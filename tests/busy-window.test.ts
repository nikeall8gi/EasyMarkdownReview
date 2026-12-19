import { describe, expect, it } from 'vitest';
import busy from '../src/components/BusyWindow.svelte?raw';
import appSv from '../src/App.svelte?raw';
import appState from '../src/lib/state/app.svelte.ts?raw';

// 時間のかかる読み込みは、ステータスバーの小さな表示だけでなく、画面の中央のウィンドウでも知らせる
const w = busy as string;
const st = appState as string;

describe('読み込み中のウィンドウ', () => {
  it('アプリの画面に置いてある', () => {
    expect(appSv as string).toContain('<BusyWindow />');
  });

  it('すぐ終わる読み込みでちらつかないよう、少し待ってから出す', () => {
    expect(w).toMatch(/const DELAY = \d+;/);
    expect(w).toContain('setTimeout(() => (shownKey = key), DELAY)');
    // 段階が変わるたびに数え直すと、取得が続く間ずっと出ない
    expect(w).toContain("const busyKey = $derived(busy?.key ?? '');");
    expect(w).toContain('if (key === current) return;');
    // GitLab の短い取得の切れ目でも数え直さない
    expect(w).toMatch(/const GAP = \d+;/);
    expect(w).toContain('endTimer = setTimeout(finish, GAP)');
  });

  it('ファイルを開く途中と、選択中のタブの取得の両方を出す', () => {
    expect(w).toContain('app.openings.at(-1)');
    expect(w).toContain('app.activeLoad()');
  });

  it('画面の中に大きな進み具合が出ている、比較前のフォルダ比較には出さない', () => {
    expect(w).toContain("t?.kind === 'folder' && !t.result");
  });

  it('経過秒・［裏で続ける］・［中止］がある', () => {
    expect(w).toContain("tl('{n} 秒', { n: elapsed })");
    expect(w).toContain("tl('裏で続ける')");
    expect(w).toContain('onclick={() => stop(view)}');
    // ［中止］は切れ目を待たずにすぐ閉じる
    expect(w).toMatch(/function stop\(v: Busy\) \{\s*v\.cancel\?\.\(\);\s*clearTimeout\(endTimer\);\s*finish\(\);/);
  });

  it('確認ダイアログ・設定・ヘルプ・ツアーの上には重ねない', () => {
    expect(w).toContain("!!app.ask || app.overlay !== 'none' || app.tourStep >= 0");
  });

  it('操作は止めない（後ろを覆う幕を出さない）', () => {
    expect(w).not.toMatch(/class="(backdrop|overlay|scrim)"/);
  });
});

describe('ファイルを開く途中の印', () => {
  it('片側だけ（プレビュー）も、左右の比較も、読む間は印を付け、中止されたら開かない', () => {
    const pv = st.slice(st.indexOf('async openPreview('), st.indexOf('async openPreview(') + 600);
    expect(pv).toContain('this.beginOpening([path])');
    expect(pv).toMatch(/const ok = op\.wanted\(\);\s*op\.done\(\);\s*if \(!doc \|\| !ok\) return;/);
    const cmp = st.slice(st.indexOf('async openCompare('), st.indexOf('async openCompare(') + 900);
    expect(cmp).toContain('this.beginOpening([leftPath, rightPath])');
    expect(cmp).toContain('if (!ok || !wanted()');
  });

  it('［中止］で、読み込み中のファイルをすべて開かないことにする', () => {
    expect(st).toMatch(/cancelOpenings\(\) \{[\s\S]*?this\.openings = \[\];/);
  });
});

describe('ステータスバーの上の縁の線', () => {
  it('読み込み中は幅いっぱいの線で進み具合を出す', async () => {
    const sb = (await import('../src/components/StatusBar.svelte?raw')).default as string;
    expect(sb).toContain('const edgeOn = $derived(!!load || app.openings.length > 0);');
    expect(sb).toContain('{#if edgeOn}');
    expect(sb).toMatch(/\.edge \{[^}]*left: 0;[^}]*right: 0;/);
    // 割合が分からないときは流れる線
    expect(sb).toContain('edgebar run');
  });
});
