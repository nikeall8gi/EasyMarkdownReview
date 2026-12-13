/** Git（GitLab の大きなフォルダ比較を速くするために使う。無くても動く） */
import { api } from './api';
import { app } from './state/app.svelte';
import { tl } from './i18n.svelte';

/** Git の配布元。開く前に、Windows の確認の画面が出る */
export const GIT_URL = 'https://git-scm.com/download/win';

export function openGitPage() {
  return api.openExternal(GIT_URL).catch((e) => app.toast(String(e), 'error'));
}

/** はじめて起動したときだけ、Git が無ければ（古ければ）ダウンロードを勧める */
export async function suggestGit() {
  if (app.settings.gitAsked) return;
  const g = await api.gitlabGitStatus(false).catch(() => null);
  if (!g) return;
  app.update('gitAsked', true);
  if (g.usable) return;
  const ok = await app.confirm(
    g.installed ? tl('Git を新しくしますか？') : tl('Git をダウンロードしますか？'),
    tl('GitLab の大きなフォルダ比較が速くなります（無くても使えます）'),
    tl('ダウンロード ページを開く'),
  );
  if (ok) await openGitPage();
}
