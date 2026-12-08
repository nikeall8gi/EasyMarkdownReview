// 配布用の exe とインストーラーを作る（pnpm build:release）。
// Rust はエラー表示用にソースの場所を exe に埋め込むため、そのままだと
// C:\Users\<ユーザー名>\.cargo\... のように PC のユーザー名が入る。
// --remap-path-prefix で、ユーザー名を含む場所を短い名前に置き換えてからビルドする。
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const home = homedir();
const root = resolve(import.meta.dirname, '..');
// 複数が当てはまるときは後ろに書いたものが使われるので、広い場所（ホーム）を先に書く
const remaps = [
  [home, '~'],
  [process.env.RUSTUP_HOME || join(home, '.rustup'), 'rustup'],
  [process.env.CARGO_HOME || join(home, '.cargo'), 'cargo'],
  [root, 'EasyMarkdownReview'],
];
const flags = remaps.map(([from, to]) => `--remap-path-prefix=${from}=${to}`).join(' ');
const env = { ...process.env, RUSTFLAGS: [process.env.RUSTFLAGS, flags].filter(Boolean).join(' ') };

const r = spawnSync('pnpm', ['tauri', 'build', ...process.argv.slice(2)], { cwd: root, env, stdio: 'inherit', shell: true });
process.exit(r.status ?? 1);
