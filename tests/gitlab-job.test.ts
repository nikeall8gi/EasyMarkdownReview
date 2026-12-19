/**
 * GitLab の取得の中止：取得ごとに番号を分け、中止した取得・置き換えられた取得の結果は画面に出さない
 * （Rust 側の「中止は取得ごと」は src-tauri/tests/gitlab_mock.rs の cancel_is_per_operation で確かめる）
 */
import { describe, it, expect } from 'vitest';
import { createGitLabJob, newOp } from '../src/lib/gitlabJob';

const SRC = import.meta.glob('../src/**/*.{svelte,ts}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const src = (p: string) => SRC[`../src/${p}`];
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('取得の中止（gitlabJob）', () => {
  it('取得の番号はアプリ全体で重ならない', () => {
    const a = newOp();
    const b = newOp();
    expect(b).toBeGreaterThan(a);
  });

  it('［中止］はその取得の番号だけを止め、以後その結果は今の取得ではない', async () => {
    const sent: number[] = [];
    const job = createGitLabJob((op) => sent.push(op));
    const op = job.start();
    expect(job.isCurrent(op)).toBe(true);
    expect(job.running).toBe(true);
    expect(job.cancel()).toBe(true);
    expect(job.isCurrent(op)).toBe(false);
    expect(job.running).toBe(false);
    await tick();
    expect(sent).toEqual([op]);
    // 取得していなければ何もしない
    expect(job.cancel()).toBe(false);
  });

  it('新しく始めると前の取得は自動で中止し、前の結果は捨てる対象になる', async () => {
    const sent: number[] = [];
    const job = createGitLabJob((op) => sent.push(op));
    const first = job.start();
    const second = job.start();
    expect(second).not.toBe(first);
    expect(job.isCurrent(first)).toBe(false);
    expect(job.isCurrent(second)).toBe(true);
    await tick();
    expect(sent).toEqual([first]);
    // 前の取得が遅れて終わっても、今の取得は終わらせない
    job.end(first);
    expect(job.isCurrent(second)).toBe(true);
    job.end(second);
    expect(job.running).toBe(false);
  });

  it('終わった取得は中止を送らない', async () => {
    const sent: number[] = [];
    const job = createGitLabJob((op) => sent.push(op));
    const op = job.start();
    job.end(op);
    expect(job.cancel()).toBe(false);
    job.start();
    await tick();
    expect(sent).toEqual([]);
  });

  it('中止の知らせが失敗しても画面は止まらない', async () => {
    const job = createGitLabJob(() => {
      throw new Error('届かない');
    });
    job.start();
    expect(job.cancel()).toBe(true);
    await tick();
  });
});

describe('画面：中止したら古い結果を出さない', () => {
  const files: [string, string][] = [
    ['components/GitLabView.svelte', 'cancel: cancelLoad'],
    ['components/GitLabFreeCompare.svelte', 'cancel: cancelLoad'],
    ['lib/state/app.svelte.ts', 'cancel: () => this.cancelFolderCompare(t.id)'],
  ];
  it.each(files)('%s：［中止］は取得ごとの中止を使う', (p, cancel) => {
    const s = src(p);
    // 進み具合はステータスバーに出し、［中止］は cancel に渡す
    expect(s).toContain(cancel);
    // 番号なしの中止（すべてを止める・次の取得で取り消される）は使わない
    expect(s).not.toMatch(/gitlabCancel\(\s*\)/);
  });

  it('小さな取得も中止でき、中止したあとに届いた結果は使わない', () => {
    for (const p of ['components/GitLabView.svelte', 'components/GitLabFreeCompare.svelte']) {
      const s = src(p);
      // 件数の少ない取得のあいだも、ステータスバーに［中止］を出す
      expect(s).toMatch(/app\.setLoad\([^,]+, busy \? \{/);
      expect(s).toContain('return my === epoch ? r : undefined;');
      expect(s).toMatch(/function cancelLoad\(\) \{[\s\S]{0,80}epoch\+\+;/);
      // 中止したら、比較のタブも開かない
      expect(s).toMatch(/app\.openCompare\([^\n]*\(\) => my === epoch\)/);
    }
  });

  it('進み具合つきの取得はすべて番号を渡す', () => {
    const all = Object.entries(SRC).filter(([p]) => !p.includes('/lib/api.ts'));
    for (const [p, s] of all) {
      // 呼び出しの引数（その行の終わりまで。進み具合の関数より前に op がある）
      for (const m of s.matchAll(/api\.(gitlabMergeRequest|gitlabFiles|gitlabCompareFolders)\(([^\n]*)/g)) {
        expect(m[2], `${p}: ${m[0]}`).toMatch(/\bop\s*,/);
      }
    }
  });

  it('結果は今の取得のときだけ画面に入れる', () => {
    const view = src('components/GitLabView.svelte');
    const big = view.slice(view.indexOf('async function runBig'), view.indexOf('function cancelBig'));
    expect(big).toContain('job.isCurrent(op) ? r : undefined');
    const free = src('components/GitLabFreeCompare.svelte');
    const lf = free.slice(free.indexOf('async function loadFiles'), free.indexOf('function cancelFiles'));
    expect(lf).toContain('if (job.isCurrent(op)) files[key]');
    const state = src('lib/state/app.svelte.ts');
    const rf = state.slice(state.indexOf('async runFolderCompare'), state.indexOf('openGitLabFolderCompare'));
    expect(rf).toContain('if (!job.isCurrent(op)) return;');
  });

  it('ブランチを変えた・一覧を閉じたら、要らなくなった取得はやめる', () => {
    const free = src('components/GitLabFreeCompare.svelte');
    const pick = free.slice(free.indexOf('function pickRef'), free.indexOf('async function openFiles'));
    // 一覧を開いている側なら閉じる（閉じると取得もやめる）
    expect(pick).toContain('if (open === k) closeFiles();');
    const close = free.slice(free.indexOf('function closeFiles'), free.indexOf('function pickFile'));
    expect(close).toContain('cancelFiles(false)');
  });

  it('履歴は、待っている間に選び直したら古い結果を捨てる', () => {
    const free = src('components/GitLabFreeCompare.svelte');
    const lc = free.slice(free.indexOf('async function loadCommits'), free.indexOf('function pickRef'));
    expect(lc).toContain('side(k).ref !== ref');
  });
});

describe('さらに読み込む：同じページが返っても重ねない', async () => {
  const { appendNew } = await import('../src/lib/gitlabPaging');
  it('前のページと重なったコミットは入れない', () => {
    const r = appendNew([{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }, { id: 'c' }]);
    expect(r.list.map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(r.added).toBe(1);
  });
  it('同じページが返ったら新しいコミットは 0 件（続きは無いとみなす）', () => {
    const prev = [{ id: 'a' }, { id: 'b' }];
    const r = appendNew(prev, [{ id: 'a' }, { id: 'b' }]);
    expect(r.added).toBe(0);
    expect(r.list).toBe(prev);
  });
  it('画面の 3 か所の「さらに読み込む」で使う', () => {
    const view = src('components/GitLabView.svelte');
    expect([...view.matchAll(/appendNew\(/g)].length).toBe(2);
    expect(view).toContain('tab.graphMore = r.hasMore && g.added > 0');
    expect(view).toContain('tab.commitsMore = r.hasMore && c.added > 0');
    expect(src('components/GitLabFreeCompare.svelte')).toContain('has: r.hasMore && c.added > 0');
  });
});

describe('進み具合はステータスバーに出す（一覧をずらさない）', () => {
  it('GitLab・左右個別指定・フォルダ比較の画面の中には進み具合の枠を置かない', () => {
    for (const p of ['components/GitLabView.svelte', 'components/GitLabFreeCompare.svelte', 'components/FolderCompareView.svelte']) {
      expect(src(p)).not.toContain('<LoadProgress');
    }
    expect(src('components/GitLabView.svelte')).toContain('app.setLoad(tab.id,');
    expect(src('components/GitLabFreeCompare.svelte')).toContain("const key = tab.id + ':free'");
  });
  it('ステータスバーに 1 行の形で、選択中のタブの分だけ出す', () => {
    const bar = src('components/StatusBar.svelte');
    expect(bar).toContain('<LoadProgress compact');
    expect(bar).toContain('app.activeLoad()');
    expect(src('lib/state/app.svelte.ts')).toContain("this.loads[t.id] ?? this.loads[t.id + ':free']");
    expect(src('components/LoadProgress.svelte')).toContain('class:compact');
  });
});
