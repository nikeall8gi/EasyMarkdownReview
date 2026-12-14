// コードの色分け：あとから足せる JSON の言語定義（src/lib/editor/userLang.ts）と、拡張子からの言語選び（langFor.ts）
import { describe, it, expect, vi, beforeEach } from 'vitest';
// @ts-ignore 型定義（@types/node）を入れずに、テストでだけ Node の fs を使う
import { readFileSync } from 'node:fs';
import { EditorState, type Extension } from '@codemirror/state';
import { ensureSyntaxTree } from '@codemirror/language';

const files: { file: string; text: string }[] = [];
vi.mock('../src/lib/api', () => ({ api: { userLanguages: async () => files } }));

import { BUILTIN_DEFS, buildUserLang, parseUserLang } from '../src/lib/editor/userLang';
import { languageFor, languageNames, loadUserLangs, initialLanguage } from '../src/lib/editor/langFor';
import { mdLanguage } from '../src/lib/editor/mdmode';
import { cleanSyntaxMap, formatSyntaxMap, parseSyntaxMap } from '../src/lib/settings';

/** 文を解析し、色の付いた字句を [字句, 種類] で返す */
function tokens(lang: Extension, doc: string): [string, string][] {
  const st = EditorState.create({ doc, extensions: [lang] });
  const tree = ensureSyntaxTree(st, doc.length, 5000)!;
  const out: [string, string][] = [];
  tree.iterate({
    enter: (n) => {
      if (n.type.isTop || n.from === n.to) return;
      out.push([doc.slice(n.from, n.to), n.type.name]);
    },
  });
  return out;
}

const sample = readFileSync('src-tauri/resources/language-sample.json', 'utf8') as string;

describe('JSON の言語定義', () => {
  it('見本の定義が読め、キーワード・文字列・コメント・数・正規表現に色が付く', () => {
    const l = parseUserLang(sample, 'x.json');
    expect(l.name).toBe('見本の言語');
    expect(l.extensions).toEqual(['sample', 'smp']);
    const tk = tokens(l.language, 'if x return "a\\"b" // c\nprint 42 $v true /* d\ne */ int');
    expect(tk).toContainEqual(['if', 'keyword']);
    expect(tk).toContainEqual(['return', 'keyword']);
    expect(tk).toContainEqual(['"a\\"b"', 'string']);
    expect(tk).toContainEqual(['// c', 'comment']);
    expect(tk).toContainEqual(['print', 'variableName.standard']);
    expect(tk).toContainEqual(['42', 'number']);
    expect(tk.some(([s, k]) => s === '$v' && k === 'variableName.special')).toBe(true);
    expect(tk).toContainEqual(['true', 'atom']);
    expect(tk.filter(([, k]) => k === 'comment').map(([s]) => s).join('|')).toContain('/* d');
    expect(tk).toContainEqual(['int', 'typeName']);
  });

  it('壊れた JSON・name の無いものは理由つきで断る。誤った正規表現や token は無視する', () => {
    expect(() => parseUserLang('{', 'a.json')).toThrow(/JSON/);
    expect(() => parseUserLang('{"keywords":["a"]}')).toThrow(/name/);
    const l = parseUserLang('{"name":"X","keywords":["go"],"patterns":[{"match":"(","token":"keyword"},{"match":"@","token":"bad"}]}');
    expect(tokens(l.language, 'go @')).toEqual([['go', 'keyword']]);
  });

  it('内蔵の bat：大文字小文字を区別せず、rem・::・ラベル・%変数% に色が付く', () => {
    const bat = buildUserLang(BUILTIN_DEFS.find((d) => d.name === 'Batch')!);
    const tk = tokens(bat.language, '@echo off\nREM memo\n:: note\n:start\nIF EXIST %APP% goto :start\nset remote=1');
    expect(tk).toContainEqual(['echo', 'variableName.standard']);
    expect(tk).toContainEqual(['REM memo', 'comment']);
    expect(tk).toContainEqual([':: note', 'comment']);
    expect(tk).toContainEqual([':start', 'meta']);
    expect(tk).toContainEqual(['IF', 'keyword']);
    expect(tk.some(([s, k]) => s === '%APP%' && k === 'variableName.special')).toBe(true);
    // rem で始まる別の語はコメントにしない
    expect(tk).not.toContainEqual(['remote=1', 'comment']);
  });
});

describe('拡張子からの言語選び', () => {
  beforeEach(async () => {
    files.length = 0;
    await loadUserLangs(true);
  });

  it('公式の言語セット：Python・C++・シェル・PowerShell などを選び、キーワードに色が付く', async () => {
    const py = await languageFor('src/report.py');
    expect(tokens(py, 'def f():\n  return 1').some(([s]) => s === 'def')).toBe(true);
    for (const n of ['a.cpp', 'a.h', 'a.sh', 'a.ps1', 'a.js', 'a.ts', 'a.java', 'a.cs', 'a.go', 'a.rs', 'a.sql', 'a.yaml', 'a.toml', 'a.ini', 'Dockerfile', 'a.rb', 'a.lua', 'a.diff']) {
      const l = await languageFor(n);
      expect(Array.isArray(l) && l.length === 0, n).toBe(false);
    }
  });

  it('GitLab の版の印（@コミット・（なし））が付いた名前やパスでも、拡張子で選ぶ', async () => {
    for (const n of ['util.c@4ade4434', 'util.c（なし）', 'gitlab:4ade4434aa:grp/docs:code/c/util.c', 'C:\\src\\util.c']) {
      const l = await languageFor(n);
      expect(Array.isArray(l) && l.length === 0, n).toBe(false);
    }
    expect(initialLanguage('README.md@4ade4434')).toBe(mdLanguage);
  });

  it('bat は内蔵の定義、Markdown は軽い mdmode、知らない拡張子は色分けしない', async () => {
    expect(tokens(await languageFor('x/setup.BAT'), 'echo').length).toBe(1);
    expect(await languageFor('a.md')).toBe(mdLanguage);
    expect(initialLanguage('a.md')).toBe(mdLanguage);
    expect(await languageFor('a.zzz')).toEqual([]);
  });

  it('あとから足した定義は公式より先に使い、割り当てで言語を変えられる（「なし」で色分けしない）', async () => {
    files.push({ file: 'mine.json', text: '{"name":"Mine","extensions":["py","mine"],"keywords":["zap"]}' });
    const { langs } = await loadUserLangs(true);
    expect(langs.map((l) => l.name)).toEqual(['Mine']);
    expect(tokens(await languageFor('a.py'), 'zap')).toEqual([['zap', 'keyword']]);
    expect(tokens(await languageFor('a.inc', { inc: 'mine' }), 'zap')).toEqual([['zap', 'keyword']]);
    expect(await languageFor('a.py', { py: 'なし' })).toEqual([]);
    const cpp = await languageFor('a.inc', { inc: 'C++' });
    expect(Array.isArray(cpp) && cpp.length === 0).toBe(false);
    expect(initialLanguage('a.md', { md: 'なし' })).toEqual([]);
    expect(await languageNames()).toEqual(expect.arrayContaining(['Mine', 'Batch', 'Markdown', 'Python', 'C++', 'PowerShell']));
  });

  it('壊れた定義は読み飛ばし、理由を残す', async () => {
    files.push({ file: 'bad.json', text: '{oops' });
    const r = await loadUserLangs(true);
    expect(r.langs).toEqual([]);
    expect(r.errors[0].file).toBe('bad.json');
  });
});

describe('拡張子の割り当ての設定', () => {
  it('「拡張子=言語」の行を読み、. や大文字を揃え、空のものは捨てる', () => {
    expect(parseSyntaxMap('.INC = C++\n*.log=なし\n\nbad\n=x\nJenkinsfile=Groovy')).toEqual({ inc: 'C++', log: 'なし', jenkinsfile: 'Groovy' });
    expect(cleanSyntaxMap(['x'])).toEqual({});
    expect(cleanSyntaxMap({ a: 1, b: ' ' })).toEqual({});
    expect(formatSyntaxMap({ inc: 'C++', log: 'なし' })).toBe('inc=C++\nlog=なし');
  });
});
