// 画面の文言（tl('…') のキー）を集め、英語の言語パックに足りない訳を出す。
// 使い方: node scripts/i18n-keys.mjs [--unused] [--rust] [--json]
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');

/** 'xx' / "xx" の中身を文字列に戻す */
function unquote(body, quote) {
  return body.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|.)/g, (_, c) => {
    if (c === 'n') return '\n';
    if (c === 'r') return '\r';
    if (c === 't') return '\t';
    if (c[0] === 'u') return String.fromCodePoint(parseInt(c.replace(/[u{}]/g, ''), 16));
    return c === quote || c === '\\' ? c : c;
  });
}

export function collectKeys(dir = path.join(root, 'src')) {
  const keys = new Map();
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(svelte|ts)$/.test(e.name)) {
        const text = fs.readFileSync(p, 'utf8');
        for (const m of text.matchAll(/\b(?:(?:tl|tk|ft|fileAlts)\(|pickByLabel\([^,()]*,)\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)")/g)) {
          const k = m[1] !== undefined ? unquote(m[1], "'") : unquote(m[2], '"');
          if (!keys.has(k)) keys.set(k, path.relative(root, p));
        }
      }
    }
  };
  walk(dir);
  return keys;
}

/**
 * Rust の日本語の文字列（画面に返すエラー・進み具合、Rust が出すダイアログ）を集める。
 * format! の {} は {p0}・{p1}…、{名前} はそのままの名前にする（画面側の trMessage がこの形で当てはめる）
 */
export function collectRustKeys(dir = path.join(root, 'src-tauri/src')) {
  const keys = new Map();
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.rs')) {
        let src = fs.readFileSync(p, 'utf8');
        const cut = src.search(/#\[cfg\(test\)\]\s*mod tests/);
        if (cut >= 0) src = src.slice(0, cut);
        for (const line of src.split(/\r?\n/)) {
          if (line.trim().startsWith('//')) continue;
          for (const m of line.matchAll(/"((?:\\.|[^"\\])*)"/g)) {
            if (!/[\u3040-\u30ff\u4e00-\u9fff]/.test(m[1])) continue;
            if (/(applog::\w+|log)\(\s*$/.test(line.slice(0, m.index))) continue;
            let n = 0;
            const k = m[1]
              .replace(/\{\{/g, '\u0001').replace(/\}\}/g, '\u0002')
              .replace(/\{([A-Za-z_]\w*)?(?::[^}]*)?\}/g, (_, name) => `{${name ?? 'p' + n++}}`)
              .replace(/\u0001/g, '{').replace(/\u0002/g, '}')
              .replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\t/g, '\t').replace(/\\\\/g, '\\');
            if (!keys.has(k)) keys.set(k, path.relative(root, p));
          }
        }
      }
    }
  };
  walk(dir);
  return keys;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(root, 'scripts/i18n-keys.mjs')) {
  const keys = collectKeys();
  const en = JSON.parse(fs.readFileSync(path.join(root, 'src/locales/en.json'), 'utf8')).messages;
  const rust = collectRustKeys();
  if (process.argv.includes('--unused')) {
    for (const k of Object.keys(en)) if (!keys.has(k) && !rust.has(k)) console.log(k);
  } else if (process.argv.includes('--rust')) {
    // Rust の文言で訳の無いもの（ログだけに出るものは訳さなくてよい）
    for (const [k, f] of rust) if (!(k in en)) console.log(`${f}\t${JSON.stringify(k)}`);
  } else {
    const missing = [...keys].filter(([k]) => !(k in en));
    if (process.argv.includes('--json')) console.log(JSON.stringify(Object.fromEntries(missing.map(([k, f]) => [k, f])), null, 1));
    else for (const [k, f] of missing) console.log(`${f}\t${JSON.stringify(k)}`);
    console.error(`${keys.size} keys, ${missing.length} missing`);
  }
}
