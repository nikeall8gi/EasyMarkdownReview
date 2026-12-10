/**
 * 一覧の列の幅を、見出しの右端のドラッグで変える（ダブルクリックで既定の幅に戻す）。
 * 幅は get / set で読み書きする設定（「表.列」→ px）に保存する。ドラッグ中は設定に書かない
 */
import { dragColumn } from './colWidths';

export class ColResize {
  /** ドラッグ中の幅 */
  live = $state<{ key: string; w: number } | null>(null);

  constructor(
    private get: () => Record<string, number>,
    private set: (v: Record<string, number>) => void,
  ) {}

  /** 列の幅（px）。保存していなければ def（0 は「残りの幅いっぱい」） */
  w(key: string, def: number): number {
    return this.live?.key === key ? this.live.w : (this.get()[key] ?? def);
  }

  /** 保存した幅があるか（ドラッグ中も含む） */
  has(key: string): boolean {
    return this.live?.key === key || key in this.get();
  }

  /** 見出しの右端のつまみで押したとき。start は今の幅（px） */
  start(e: PointerEvent, key: string, start: number) {
    dragColumn(
      e,
      start,
      (w) => (this.live = { key, w }),
      (w) => {
        this.set({ ...this.get(), [key]: w });
        this.live = null;
      },
    );
  }

  reset(key: string) {
    const rest = { ...this.get() };
    delete rest[key];
    this.set(rest);
  }
}
