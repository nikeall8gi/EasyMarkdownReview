import { tl } from './i18n.svelte';
/**
 * 大量のデータを取得するときの進み具合（件数・割合・残り時間）。
 * Rust 側から届く「取得済みの数」と「全体の数（分かるときだけ）」から、表示用の文字と残り時間を求める（通信しない）。
 */

export interface LoadProgress {
  /** 何をしているか（例：変更ファイルを取得中） */
  stage: string;
  done: number;
  /** 全体の数（GitLab が教えてくれないときは null） */
  total: number | null;
  /** 新しくそろった項目の番号（MR の先読み：手元に中身がそろったファイル） */
  items?: number[];
}

/** 残り時間を出し始めるまでの時間（最初は速さが安定しないため） */
const WARMUP_MS = 1500;

/** 段階ごとに、始まった時刻と件数を覚えて残り時間を見積もる */
export class EtaEstimator {
  private stage = '';
  private t0 = 0;
  private d0 = 0;

  /** 残り秒数（見積もれないときは null） */
  update(p: LoadProgress, now = Date.now()): number | null {
    if (p.stage !== this.stage) {
      this.stage = p.stage;
      this.t0 = now;
      this.d0 = p.done;
      return null;
    }
    const elapsed = now - this.t0;
    const got = p.done - this.d0;
    if (p.total === null || elapsed < WARMUP_MS || got <= 0 || p.done >= p.total) return null;
    return ((p.total - p.done) / got) * (elapsed / 1000);
  }
}

/** 割合（0〜1。全体が分からなければ null） */
export function ratioOf(p: LoadProgress): number | null {
  if (p.total === null || p.total <= 0) return null;
  return Math.min(1, Math.max(0, p.done / p.total));
}

/** 残り時間の表示（例：残り約 40 秒・残り約 3 分・残り約 1 時間 5 分） */
export function formatRemaining(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '';
  if (sec < 10) return tl('残りわずか');
  if (sec < 60) return tl('残り約 {p} 秒', { p: Math.ceil(sec / 5) * 5 });
  const min = Math.ceil(sec / 60);
  if (min < 60) return tl('残り約 {min} 分', { min });
  return tl('残り約 {floor} 時間 {p} 分', { floor: Math.floor(min / 60), p: min % 60 });
}

/** Git で一覧を受け取る段階（Rust の prepare_listings と同じ文字。件数ではなく割合だけが届く） */
export const LIST_STAGE = 'ファイルの一覧を受け取っています';

/** 件数の表示（例：1,234 / 5,600 件（22%）・全体が分からなければ 1,234 件） */
export function formatCount(p: LoadProgress): string {
  const n = (x: number) => x.toLocaleString('ja-JP');
  const r = ratioOf(p);
  if (p.stage === LIST_STAGE) return r === null ? '' : `${Math.floor(r * 100)}%`;
  return r === null ? tl('{n} 件', { n: n(p.done) }) : tl('{n} / {n2} 件（{floor}%）', { n: n(p.done), n2: n(p.total!), floor: Math.floor(r * 100) });
}
