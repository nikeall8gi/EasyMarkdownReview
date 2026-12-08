/**
 * 進み具合つきの GitLab 取得を 1 つずつ管理する。
 * - 取得ごとに番号を付け、［中止］はその番号だけを止める（ほかの取得には影響しない）
 * - 新しい取得を始めると、前の取得は自動で中止する（要らなくなった通信を続けない）
 * - 中止した取得・置き換えられた取得の結果は画面に出さない
 */
import { api } from './api';

let seq = 0;

/** 取得の番号を新しく作る（アプリ全体で重ならない） */
export function newOp(): number {
  seq += 1;
  return seq;
}

export interface GitLabJob {
  /** 前の取得を中止して、新しい取得の番号を返す */
  start(): number;
  /** op が今の取得か（中止・置き換えられていないか） */
  isCurrent(op: number): boolean;
  /** 取得が終わった（op が今の取得なら空にする） */
  end(op: number): void;
  /** 今の取得を中止する。取得中だったら true */
  cancel(): boolean;
  /** 取得中か */
  readonly running: boolean;
}

export function createGitLabJob(cancel: (op: number) => unknown = (op) => api.gitlabCancel(op)): GitLabJob {
  let cur = 0;
  const stop = () => {
    if (!cur) return false;
    const op = cur;
    cur = 0;
    // 中止の知らせが届かなくても、画面は結果を捨てるので問題ない
    Promise.resolve()
      .then(() => cancel(op))
      .catch(() => {});
    return true;
  };
  return {
    start() {
      stop();
      cur = newOp();
      return cur;
    },
    isCurrent: (op) => op !== 0 && op === cur,
    end(op) {
      if (op === cur) cur = 0;
    },
    cancel: stop,
    get running() {
      return cur !== 0;
    },
  };
}
