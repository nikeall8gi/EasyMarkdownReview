/**
 * ブランチの流れの図（git-flow の図のように、ブランチごとに 1 本の縦線）の配置を計算する。
 * - コミットは新しい順に並んでいる前提
 * - ブランチの先頭（heads）から 1 つ目の親をたどって、各コミットをブランチに割り当てる
 *   （main → hotfix → release → develop → feature → その他 の順。先に割り当てたものが優先）
 * - ブランチの名前が分からないコミット（削除済みのブランチなど）は、その流れごとに 1 本にまとめる
 * - pin（今のブランチ）を指定すると、そのブランチを最初に割り当てて一番左の列に置く（親をたどった流れ全体が左の 1 本になる）
 * - 列は、上下の範囲が重ならないブランチどうしで使い回す（図が横に広がりすぎない）
 * - 枝分かれは分岐元の行で、マージはマージした行で曲線にする
 * 画面に出す件数だけを計算するので軽い（DOM は 1 行に小さな SVG 1 つ）。
 */
export interface GraphCommit {
  id: string;
  parentIds?: string[];
}

export interface GraphSeg {
  /** 線の始点・終点の列 */
  from: number;
  to: number;
  /** 'top'：上端から点の高さへ／'bottom'：点の高さから下端へ／'pass'：上端から下端へ素通り */
  kind: 'top' | 'bottom' | 'pass';
  color: number;
}

export interface GraphRow {
  /** 点（コミット）の列 */
  lane: number;
  color: number;
  segs: GraphSeg[];
  /** 親が 2 つ以上（マージ） */
  merge: boolean;
  /** このコミットが属するブランチ（分かれば） */
  branch: string;
}

/** ブランチの種類 → 色の番号（GRAPH_COLORS の位置） */
export function branchKind(name: string): number {
  if (/^(main|master)$/.test(name)) return 0;
  if (/^develop(ment)?$/.test(name)) return 1;
  if (/^(feature|feat)\//.test(name)) return 2;
  if (/^release/.test(name)) return 3;
  if (/^(hotfix|fix|bugfix)/.test(name)) return 4;
  return 5;
}
/** コミットをブランチに割り当てる順（main・develop が先。release などは develop から分かれるため） */
const CLAIM = [0, 1, 4, 3, 2, 5];
/** 列の並び（左から main・hotfix・release・develop・feature・その他。git-flow の図と同じ） */
const LANE = [0, 4, 3, 1, 2, 5];

export function layoutGraph(commits: GraphCommit[], heads: Record<string, string[]> = {}, pin = ''): { rows: GraphRow[]; maxWidth: number } {
  const n = commits.length;
  const rowOf = new Map<string, number>();
  commits.forEach((c, i) => rowOf.set(c.id, i));

  // ---- 1. 各コミットをブランチ（流れ）に割り当てる
  interface Br {
    name: string;
    color: number;
    rows: number[];
    top: number;
    bottom: number;
    lane: number;
    /** 左端に置く今のブランチ */
    pin: boolean;
  }
  const brs: Br[] = [];
  const brOf = new Array<number>(n).fill(-1);
  const claim = (start: number, name: string, color: number) => {
    if (brOf[start] >= 0) return;
    const b: Br = { name, color, rows: [], top: start, bottom: start, lane: -1, pin: !!pin && name === pin };
    const k = brs.push(b) - 1;
    let i: number | undefined = start;
    while (i !== undefined && brOf[i] < 0) {
      brOf[i] = k;
      b.rows.push(i);
      const p: string | undefined = commits[i].parentIds?.[0];
      i = p === undefined ? undefined : rowOf.get(p);
    }
  };
  const claimOrder = (h: { name: string; kind: number }) => (pin && h.name === pin ? -1 : CLAIM.indexOf(h.kind));
  const named = Object.entries(heads)
    .flatMap(([id, names]) => names.map((name) => ({ id, name, kind: branchKind(name) })))
    .filter((h) => rowOf.has(h.id))
    .sort((a, b) => claimOrder(a) - claimOrder(b) || rowOf.get(a.id)! - rowOf.get(b.id)!);
  for (const h of named) claim(rowOf.get(h.id)!, h.name, h.kind);
  for (let i = 0; i < n; i++) if (brOf[i] < 0) claim(i, '', 5 + brs.length);

  // ---- 2. 各ブランチの線が通る上下の範囲（自分のコミット＋分岐元・マージ先までの線）
  commits.forEach((c, i) => {
    const b = brs[brOf[i]];
    (c.parentIds ?? []).forEach((p, k) => {
      const j = rowOf.get(p);
      if (k === 0) {
        // 1 つ目の親：自分の列を下へ（親が一覧にないときは一番下まで）
        b.bottom = Math.max(b.bottom, j ?? n - 1);
      } else if (j !== undefined) {
        // マージした側のブランチの列を、マージした行まで上へ伸ばす
        const m = brs[brOf[j]];
        m.top = Math.min(m.top, i);
      }
    });
  });

  // main・develop は続いていくブランチなので、一番上から列を確保しておく（他のブランチに使わせない）
  for (const b of brs) if (b.color <= 1 || b.pin) b.top = 0;

  // ---- 3. 列を決める（main などを左から。範囲が重ならないブランチどうしは同じ列を使う）
  // 端の行では、上端（マージした行）は点より下だけ、下端（分岐元の行）は点より上だけを使うので、
  // 「上のブランチの下端」と「下のブランチの上端」が同じ行でも、両方が半分だけなら同じ列に置ける
  const half = (b: Br) => ({ top: b.top < b.rows[0], bottom: b.bottom > b.rows[b.rows.length - 1] });
  const used: Br[][] = [];
  const clash = (a: Br, b: Br) => {
    if (a.bottom < b.top || b.bottom < a.top) return false;
    if (a.bottom === b.top && half(a).bottom && half(b).top) return false;
    if (b.bottom === a.top && half(b).bottom && half(a).top) return false;
    return true;
  };
  const group = (b: Br) => (b.pin ? -1 : LANE.indexOf(Math.min(b.color, 5)));
  const order = brs.map((_, k) => k).sort((a, b) => group(brs[a]) - group(brs[b]) || brs[a].top - brs[b].top);
  // 種類ごとに、それより左の種類が使った列の右から置く（feature が develop の左に来ないように）
  let start = 0;
  let curGroup = -1;
  for (const k of order) {
    const b = brs[k];
    if (group(b) !== curGroup) {
      curGroup = group(b);
      start = used.length;
    }
    let lane = start;
    while (used[lane]?.some((x) => clash(x, b))) lane++;
    (used[lane] ??= []).push(b);
    b.lane = lane;
  }
  const maxWidth = Math.max(1, used.length);

  // ---- 4. 行ごとの線
  const rows: GraphRow[] = commits.map((c, i) => {
    const b = brs[brOf[i]];
    return { lane: b.lane, color: b.color, segs: [], merge: (c.parentIds?.length ?? 0) > 1, branch: b.name };
  });
  const vline = (lane: number, color: number, from: number, to: number) => {
    // from 行の点から to 行の点まで、同じ列をまっすぐ（間の行は素通り）
    if (from >= n) return;
    rows[from].segs.push({ from: lane, to: lane, kind: 'bottom', color });
    for (let r = from + 1; r < Math.min(to, n); r++) rows[r].segs.push({ from: lane, to: lane, kind: 'pass', color });
  };
  commits.forEach((c, i) => {
    const b = brs[brOf[i]];
    (c.parentIds ?? []).forEach((p, k) => {
      const j = rowOf.get(p);
      if (k === 0) {
        if (j === undefined) return vline(b.lane, b.color, i, n);
        const pb = brs[brOf[j]];
        vline(b.lane, b.color, i, j);
        // 分岐元：親の行で、親の列から自分の列へ曲げる
        rows[j].segs.push({ from: b.lane, to: pb.lane, kind: 'top', color: b.color });
      } else if (j !== undefined) {
        const m = brs[brOf[j]];
        // マージ：マージした行で、自分の列からマージした側の列へ曲げ、そこから親までまっすぐ
        rows[i].segs.push({ from: b.lane, to: m.lane, kind: 'bottom', color: m.color });
        for (let r = i + 1; r < j; r++) rows[r].segs.push({ from: m.lane, to: m.lane, kind: 'pass', color: m.color });
        rows[j].segs.push({ from: m.lane, to: m.lane, kind: 'top', color: m.color });
      }
    });
  });
  return { rows, maxWidth };
}

/**
 * 一部のコミットだけを図にするとき（選んだファイルを変えたコミット・絞り込み）の線のつなぎ直し。
 * 隠すコミットを親をたどって飛ばし、見せるコミットどうしを直接つなぐ（git log の履歴の簡略化と同じ考え方）。
 * - 読み込んでいない親はそのまま残す（図では一番下へ続く線になる）
 * - ブランチの先頭が隠れるときは、たどった先の見えるコミットに名前を移す（列の割り当て・色に使う）
 * 通信はしない（読み込み済みのコミットだけで計算する）
 */
export function simplifyGraph<T extends GraphCommit>(commits: T[], keep: Set<string>, heads: Record<string, string[]> = {}): { commits: T[]; heads: Record<string, string[]> } {
  const loaded = new Set(commits.map((c) => c.id));
  /** 隠すコミット → その先で最初に見えるコミット（枝分かれが多いときは 3 つまで） */
  const near = new Map<string, string[]>();
  const resolve = (p: string): string[] => (keep.has(p) ? [p] : (near.get(p) ?? [p]));
  const uniq = (a: string[]) => [...new Set(a)];
  // 親は下（古い側）にあるので、下から順に求める
  for (let i = commits.length - 1; i >= 0; i--) {
    const c = commits[i];
    if (!keep.has(c.id)) near.set(c.id, uniq((c.parentIds ?? []).flatMap(resolve)).slice(0, 3));
  }
  const out = commits.filter((c) => keep.has(c.id)).map((c) => ({ ...c, parentIds: uniq((c.parentIds ?? []).flatMap(resolve)) }));
  const moved: Record<string, string[]> = {};
  for (const [id, names] of Object.entries(heads)) {
    const to = keep.has(id) ? id : near.get(id)?.[0];
    if (to && keep.has(to) && loaded.has(to)) (moved[to] ??= []).push(...names);
  }
  return { commits: out, heads: moved };
}

/**
 * ブランチに含まれるコミット（先頭から親をすべてたどる。git log ブランチ名 と同じ）。
 * 読み込んだ分の中だけで求める（通信しない）。先頭が読み込んだ分に無ければ空
 */
export function branchCommits(commits: GraphCommit[], heads: Record<string, string[]>, branch: string): Set<string> {
  const byId = new Map(commits.map((c) => [c.id, c]));
  const out = new Set<string>();
  const stack = Object.entries(heads)
    .filter(([id, names]) => names.includes(branch) && byId.has(id))
    .map(([id]) => id);
  while (stack.length) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    for (const p of byId.get(id)?.parentIds ?? []) if (byId.has(p) && !out.has(p)) stack.push(p);
  }
  return out;
}

/** 線の色：main 緑・develop 黄・feature 紫・release 黄緑・hotfix 赤・その他（git-flow の図と同じ配色） */
export const GRAPH_COLORS = ['#4caf2e', '#e0b400', '#9a6fb0', '#8a9a5b', '#ef7a85', '#3b82c4', '#1f9e9e', '#d27d2d', '#7a7a7a'];
export const graphColor = (i: number) => (i < 5 ? GRAPH_COLORS[i] : GRAPH_COLORS[5 + ((i - 5) % 4)]);

/**
 * コミットを日時の新しい順に並べ直す（子は必ず親より上。git log --date-order と同じ考え方）。
 * GitLab がすべてのブランチのコミットを日時順に返さないことがあるため、画面に出す前にそろえる。
 * 日時が同じものは元の順のまま
 */
export function dateOrder<T extends GraphCommit & { committedDate: string }>(commits: T[]): T[] {
  const byId = new Map(commits.map((c) => [c.id, c]));
  const parents = (c: T) => [...new Set(c.parentIds ?? [])].filter((p) => byId.has(p));
  /** まだ出していない子の数 */
  const kids = new Map<string, number>();
  for (const c of commits) for (const p of parents(c)) kids.set(p, (kids.get(p) ?? 0) + 1);
  const time = new Map(commits.map((c) => [c.id, Date.parse(c.committedDate) || 0]));
  const ready = commits.filter((c) => !kids.get(c.id));
  const out: T[] = [];
  while (ready.length) {
    let best = 0;
    for (let i = 1; i < ready.length; i++) if (time.get(ready[i].id)! > time.get(ready[best].id)!) best = i;
    const c = ready.splice(best, 1)[0];
    out.push(c);
    for (const p of parents(c)) {
      const n = kids.get(p)! - 1;
      kids.set(p, n);
      if (n === 0) ready.push(byId.get(p)!);
    }
  }
  // 親子が輪になっている（ふつうは無い）ときは、残りを元の順で後ろに足す
  if (out.length < commits.length) {
    const done = new Set(out.map((c) => c.id));
    out.push(...commits.filter((c) => !done.has(c.id)));
  }
  return out;
}
