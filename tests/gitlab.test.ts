/**
 * GitLab 連携の画面側の検査。
 * 実際の通信（偽の GitLab サーバー）は src-tauri/tests/gitlab_mock.rs で確認する。
 */
import { describe, it, expect } from 'vitest';
import { displayPath, gitlabDocPath, isGitlabPath, NULL_SHA, parseGitlabDocPath, shortName } from '../src/lib/api';
import { defaultSettings, mergeSettings } from '../src/lib/settings';

const SRC = import.meta.glob(
  [
    '../src/components/GitLabView.svelte',
    '../src/components/Tour.svelte',
    '../src/components/HelpView.svelte',
    '../src/components/StatusBar.svelte',
    '../src/lib/api.ts',
    '../src/lib/settings.ts',
    '../src/lib/state/app.svelte.ts',
    '../src-tauri/src/gitlab/api.rs',
    '../release/README.md',
    '../README.md',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;
const src = (p: string) => {
  const v = SRC[p];
  if (v === undefined) throw new Error(`${p} を読めません`);
  return v;
};

const SHA = '0123456789abcdef0123456789abcdef01234567';

describe('GitLab のファイルを表すパス', () => {
  it('作成と解析が対になる（Rust の doc_path と同じ形式）', () => {
    const p = gitlabDocPath('grp/sub/docs', SHA, 'docs/仕様 書.md');
    expect(p).toBe(`gitlab:${SHA}:grp/sub/docs:docs/仕様 書.md`);
    expect(parseGitlabDocPath(p)).toEqual({ sha: SHA, project: 'grp/sub/docs', filePath: 'docs/仕様 書.md' });
    expect(isGitlabPath(p)).toBe(true);
    expect(isGitlabPath('C:\\Docs\\a.md')).toBe(false);
    expect(parseGitlabDocPath('C:\\Docs\\a.md')).toBeNull();
    expect(parseGitlabDocPath('gitlab:main:grp/docs:a.md')).toBeNull();
    // Rust 側も同じ形式
    expect(src('../src-tauri/src/gitlab/api.rs')).toContain('format!("gitlab:{}:{}:{}", sha, project, file_path)');
  });

  it('画面に出す名前', () => {
    const p = gitlabDocPath('grp/docs', SHA, 'docs/a.md');
    expect(shortName(p)).toBe('a.md@01234567');
    expect(displayPath(p)).toBe('grp/docs@01234567:docs/a.md');
    expect(displayPath(gitlabDocPath('grp/docs', NULL_SHA, 'docs/new.md'))).toBe('grp/docs:docs/new.md（なし）');
    expect(shortName('C:\\Docs\\v1\\a.md')).toBe('a.md');
    expect(displayPath('C:\\Docs\\v1\\a.md')).toBe('C:\\Docs\\v1\\a.md');
  });
});

describe('GitLab の設定', () => {
  it('既定値と不正値の補正', () => {
    const d = defaultSettings('u');
    expect(d.gitlabUrl).toBe('');
    expect(d.gitlabProjects).toEqual([]);
    const s = mergeSettings({ gitlabUrl: 'https://g.local', gitlabProjects: ['a/b', '', 3, ...Array.from({ length: 20 }, (_, i) => `g/${i}`)] }, 'u');
    expect(s.gitlabUrl).toBe('https://g.local');
    expect(s.gitlabProjects[0]).toBe('a/b');
    expect(s.gitlabProjects.length).toBe(10);
    expect(s.gitlabProjects.every((x) => typeof x === 'string' && x)).toBe(true);
  });

  it('トークン・パスワードを設定ファイルに保存しない', () => {
    const keys = Object.keys(defaultSettings('u'));
    expect(keys.filter((k) => /token|password|secret/i.test(k))).toEqual([]);
    const view = src('../src/components/GitLabView.svelte');
    // 入力欄の値は送信後に消す・設定へ入れない
    expect(view).toMatch(/token = '';/);
    expect(view).toMatch(/password = '';/);
    expect(view).not.toMatch(/app\.update\('gitlab(Token|Password|Secret)/i);
    expect(view).not.toMatch(/localStorage/);
  });
});

describe('GitLab の通信は Rust 側の承認を通す', () => {
  it('画面から接続先 URL を渡す API がない（接続先は設定の gitlabUrl だけ）', () => {
    const api = src('../src/lib/api.ts');
    const calls = [...api.matchAll(/invoke<[^>]*>\('gitlab_[a-z_]+'(?:, \{([^}]*)\})?\)/g)].map((m) => m[1] ?? '');
    expect(calls.length).toBeGreaterThanOrEqual(14);
    for (const args of calls) expect(args).not.toMatch(/url|host/i);
  });

  it('GitLab のファイルは読み取り専用・保存しない・画像のために通信しない', () => {
    const st = src('../src/lib/state/app.svelte.ts');
    expect(st).toContain("GitLab のファイルは保存できません（読み取り専用）");
    expect(st).toMatch(/tab\.readonly = \{ left: isGitlabPath/);
  });
});

describe('ツアー・ヘルプ・README', () => {
  it('ツアーに GitLab の手順があり、指す部品が GitLab 画面にある', () => {
    for (const sel of ['gitlab-file-area', 'gitlab-mr-area']) {
      expect(src('../src/components/Tour.svelte')).toContain(`[data-tour="${sel}"]`);
      expect(src('../src/components/GitLabView.svelte')).toContain(`data-tour="${sel}"`);
    }
  });

  it('GitLab を承認している間はステータスバーに表示する', () => {
    const bar = src('../src/components/StatusBar.svelte');
    expect(bar).toContain('外部通信: GitLab のみ許可中');
    expect(bar).toContain('外部通信: 遮断中');
    expect(src('../src/components/GitLabView.svelte')).toMatch(/app\.gitlabApproved = status\.approved/);
    for (const p of ['../src/components/HelpView.svelte', '../release/README.md']) expect(src(p), p).toContain('GitLab のみ許可中');
  });

  it('ショートカット・使い方が説明されている', () => {
    for (const p of ['../src/components/HelpView.svelte', '../release/README.md', '../README.md', '../src/components/Tour.svelte']) {
      expect(src(p), p).toMatch(/Ctrl\s*\+\s*Shift\s*\+\s*G|Ctrl\+Shift\+G|<kbd>Shift<\/kbd>\+<kbd>G<\/kbd>/);
    }
    const rel = src('../release/README.md');
    for (const w of ['アクセストークン', 'ID とパスワード', '承認ダイアログ', 'マージリクエスト', 'フォルダーツリー', 'read_api']) expect(rel).toContain(w);
  });
});
