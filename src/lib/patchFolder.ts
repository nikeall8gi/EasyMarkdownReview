/** フォルダ比較の patch：片側にしかないフォルダの中のファイルを集める */
import type { DirEntryInfo } from './types';

export interface FolderFiles {
  /** 見つけたファイル（比べているフォルダからの相対パス。区切りは /） */
  files: string[];
  /** 開けなかったフォルダ（同じく相対パス）。patch から抜けるので、書き出したあとに知らせる */
  failed: string[];
}

/** rel のフォルダの中を、サブフォルダまでたどる。フォルダ比較と同じく「.」で始まるものも含める */
export async function filesUnder(rel: string, list: (rel: string) => Promise<Pick<DirEntryInfo, 'name' | 'isDir'>[]>, wanted: (name: string) => boolean): Promise<FolderFiles> {
  const out: FolderFiles = { files: [], failed: [] };
  const todo = [rel];
  for (let dir = todo.shift(); dir !== undefined; dir = todo.shift()) {
    try {
      for (const d of await list(dir)) {
        const sub = `${dir}/${d.name}`;
        if (d.isDir) todo.push(sub);
        else if (wanted(d.name)) out.files.push(sub);
      }
    } catch {
      out.failed.push(dir);
    }
  }
  return out;
}
