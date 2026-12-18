import { describe, expect, it } from 'vitest';
import menuBar from '../src/components/MenuBar.svelte?raw';
import toolbar from '../src/components/Toolbar.svelte?raw';
import gitlab from '../src/components/GitLabView.svelte?raw';
import commitNotes from '../src/lib/commitNotes.ts?raw';

// 画面の見た目を変える設定は、設定画面を開かなくてもメニューやツールバーから切り替えられる
const menu = menuBar as string;
const tb = toolbar as string;

describe('設定とメニュー・ツールバーの対応', () => {
  it.each([
    ['テーマ', "s.theme === v"],
    ['改行をそのまま表示', "toggle('markdownBreaks')"],
    ['追加した文字の下線', "toggle('insUnderline')"],
    ['Mermaid の自動補正', "setMermaid('mermaidAutoFix'"],
    ['Mermaid の見た目', "setMermaid('mermaidLook', 'neo')"],
    ['GitLens', 'children: gitLensItems()'],
    ['空白・改行・行内差異・行番号・折り返し', "toggle('showLineNumbers')"],
    ['patch の β', 's.patchBeta.renames'],
  ])('メニューバー：%s', (_, code) => {
    expect(menu).toContain(code);
  });

  it('Mermaid は切り替えたら描き直す', () => {
    expect(menu).toMatch(/function setMermaid[\s\S]*?clearMermaidCache\(\)/);
  });

  it('テーマを選んだら「選んだ」印も付ける（設定画面と同じ）', () => {
    expect(menu).toMatch(/function setTheme[\s\S]*?'themeChosen', true/);
  });

  it.each([
    ['行内差異', "'inlineDiff', !s.inlineDiff"],
    ['GitLens', 'children: gitLensItems()'],
    ['フォルダ比較の改行コード', "'folderIgnoreEol', !s.folderIgnoreEol"],
  ])('比較オプション：%s', (_, code) => {
    expect(tb).toContain(code);
  });

  it('改行コードの切り替えは、手元のフォルダだけすぐ比べ直す', () => {
    expect(tb).toMatch(/folderIgnoreEol[^\n]*!t\.gitlab && app\.reloadActive\(\)/);
  });

  it('GitLens のメニューは設定画面と同じ 4 項目', () => {
    for (const k of ['commitNotes', 'gitCodeLens', 'gitInlineBlame', 'gitLineFrame']) expect(commitNotes as string).toContain(`'${k}'`);
  });

  it('GitLab の接続設定から、受け取り方の設定を開ける', () => {
    expect(gitlab as string).toContain("app.openSettings('server')");
  });
});
