/**
 * GitLab の一覧を「さらに読み込む」ときに、前のページと重なった項目を入れない。
 * GitLab がページ番号を無視して同じページを返しても、同じコミットが並んだり、読み込みが終わらなくなったりしない
 */
export function appendNew<T extends { id: string }>(prev: T[], next: T[]): { list: T[]; added: number } {
  const have = new Set(prev.map((c) => c.id));
  const fresh = next.filter((c) => !have.has(c.id) && (have.add(c.id), true));
  return { list: fresh.length ? [...prev, ...fresh] : prev, added: fresh.length };
}
