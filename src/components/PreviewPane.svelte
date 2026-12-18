<script module lang="ts">
  import type { MermaidOptions as MO } from '../lib/mermaid/engine';
  export interface DocInput {
    text: string;
    path: string;
  }

  /** 追従先（テキスト比較の画面中央に表示されている行） */
  export interface FollowLines {
    left: number;
    right: number;
  }

  export interface PreviewOptions {
    breaks: boolean;
    blinkMode: 'off' | 'finite' | 'infinite';
    fontSize: number;
    /** 図の拡大率（%）。文字の大きさ（fontSize）には反映済み */
    zoom: number;
    /** 単一・見え消し・新のみの本文を横いっぱいに表示する */
    wide: boolean;
    mermaid: MO;
  }
</script>

<script lang="ts">
  /**
   * プレビュー（リーディング / 並列差分 / 見え消し差分）。
   * メインウィンドウとポップアップウィンドウの両方で使う。
   * 文書の DOM は直接組み立てる（大きな文書でもフレームワークの差分計算コストをかけない）。
   */
  import { onMount, onDestroy, tick, untrack } from 'svelte';
  import { renderDoc, type Heading, type MdBlock } from '../lib/markdown/render';
  import { headingSlug } from '../lib/linkCheck';
  import { alignBlocks, type Row } from '../lib/markdown/align';
  import { markModified } from '../lib/markdown/inlineDiff';
  import { blockIndexAtLine, lineFraction } from '../lib/markdown/lineMap';
  import { renderMermaid, type MermaidOptions, type MermaidRender } from '../lib/mermaid/engine';
  import { diffMermaidTerms, highlightSvg } from '../lib/mermaid/highlight';
  import { applyMarks, applyTextDiff, diffMermaidSvg, parseSvg } from '../lib/mermaid/svgDiff';
  import { naturalWidth } from '../lib/mermaid/view';
  import { ScrollLink } from '../lib/scrollLink';
  import MermaidViewer from './MermaidViewer.svelte';
  import { api, dirname, displayPath, gitlabDocPath, imageResolver, isTourPath, parseGitlabDocPath, resolveLocalPath } from '../lib/api';
  import type { CommentAnchor, ReviewComment, Side } from '../lib/types';
  import { dictItem, type FindQuery, type MenuItem, type ViewController } from '../lib/state/app.svelte';
  import Icon from './Icon.svelte';
  import { dragSplitX } from '../lib/splitDrag';
  import { i18n, tl } from '../lib/i18n.svelte';
  import { blockText, commitsOfLines, noteTitle, type BlameNotes, type SideNotes } from '../lib/commitNotes';

  interface Props {
    /** new：新のみ（新しい文書だけを表示し、変わった字句に印を付ける。消えた文字は出さない） */
    mode: 'single' | 'side' | 'inline' | 'new';
    left?: DocInput | null;
    right?: DocInput | null;
    single?: DocInput | null;
    comments?: ReviewComment[];
    selectedCommentId?: string | null;
    opts: PreviewOptions;
    onAddComment?: (a: CommentAnchor) => void;
    onSelectComment?: (id: string) => void;
    onOpenLocal?: (path: string) => void;
    onCounts?: (total: number, index: number) => void;
    onMenu?: (x: number, y: number, items: MenuItem[]) => void;
    register?: (c: ViewController | null) => void;
    /** 差分のあるブロックだけを表示する（変更のない部分は「⋯ 変更なし n ブロック」に畳む） */
    diffOnly?: boolean;
    /** この行が画面中央に来るようにスクロールする（テキスト比較・ポップアップとの連動） */
    follow?: FollowLines | null;
    /** 利用者がスクロールしたとき、画面中央に表示している行を通知する */
    onViewLine?: (side: Side, line: number) => void;
    /** 並列表示の左側の幅（割合 0.15〜0.85） */
    split?: number;
    /** 左右の境界をドラッグし終えたとき（割合を保存する）。省略時は境界を動かせない */
    onSplit?: (ratio: number) => void;
    /** ［横いっぱい］を切り替えたとき。省略時はボタンを出さない */
    onWide?: (wide: boolean) => void;
    /** 左右の行ごとのコミット（変わったブロックの上に、コミットメッセージを出す。左は並べたときだけ） */
    notes?: SideNotes | null;
  }

  let {
    mode,
    left = null,
    right = null,
    single = null,
    comments = [],
    selectedCommentId = null,
    opts,
    onAddComment,
    onSelectComment,
    onOpenLocal,
    onCounts,
    onMenu,
    register,
    diffOnly = false,
    follow = null,
    onViewLine,
    split = 0.5,
    onSplit,
    onWide,
    notes = null,
  }: Props = $props();

  let root: HTMLDivElement;
  let changeEls: HTMLElement[] = [];
  let cur = -1;
  let mmObserver: IntersectionObserver | null = null;
  let blinkObserver: IntersectionObserver | null = null;
  let renderTimer: ReturnType<typeof setTimeout> | undefined;
  let rendered = false;
  let headings = $state<Heading[]>([]);
  let tocOpen = $state(false);
  let renderedMode = $state<'single' | 'side' | 'inline' | 'new'>('single');

  // ---------------------------------------------------------------- 並列表示の左右の幅（境界をドラッグで変更）
  let liveSplit = $state<number | null>(null);
  const curSplit = $derived(liveSplit ?? split);
  /** 本文の表示幅（スクロールバーを除く）と上端。境界つまみの位置に使う */
  let rootBox = $state({ top: 0, width: 0 });
  /** 抑えた幅（preview.css の .pv-narrow と同じ）。欄がこれより狭いと切り替えても変わらないので、ボタンを出さない */
  const NARROW = 980;
  const canWiden = $derived(!!onWide && renderedMode !== 'side' && rootBox.width > NARROW);
  let rootRo: ResizeObserver | null = null;

  function measureRoot() {
    if (root) rootBox = { top: root.offsetTop, width: root.clientWidth };
  }

  function startSplit(e: PointerEvent) {
    dragSplitX(
      e,
      () => {
        const r = root.getBoundingClientRect();
        return { left: r.left, width: root.clientWidth };
      },
      (r) => (liveSplit = r),
      (r) => {
        onSplit?.(r);
        liveSplit = null;
      },
    );
  }
  let stats = $state({ added: 0, removed: 0, modified: 0 });
  /** 変更のあるブロックに Mermaid 図があるか（凡例に図の印の説明を出す） */
  let mmChanged = $state(false);
  /** 拡大表示している図 */
  let zoomView = $state<{ svg: string; caption: string } | null>(null);
  /** 変更のあった Mermaid 図：相手側（旧 ⇔ 新）の図のコード */
  /** inline：見え消し（新しい図に、消えた文字も取り消し線で差し込む） */
  const mmPair = new WeakMap<Element, { other: string; side: 'old' | 'new'; inline?: boolean }>();

  const el = (tag: string, cls = '') => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  };

  // GitLab の文書・ツアーの画像は取得しない。ほかのサーバーの共有（UNC）も読まない
  const resolver = imageResolver;

  function wrap(b: MdBlock, side: Side, status: string): HTMLElement {
    const w = el('div', 'pblk');
    w.dataset.side = side;
    w.dataset.status = status;
    w.dataset.ls = String(b.lineStart);
    w.dataset.le = String(b.lineEnd);
    w.append(b.el);
    return w;
  }

  const mermaidEl = (b: MdBlock) => (b.el.classList.contains('mermaid-block') ? b.el : b.el.querySelector('.mermaid-block'));

  function markRow(row: Row, m: 'side' | 'inline') {
    const l = row.left!;
    const r = row.right!;
    if (l.mermaid !== null && r.mermaid !== null) {
      // 図は描画してから新旧を比べる（drawMermaid → markMermaidDiff）
      const re = mermaidEl(r);
      const le = mermaidEl(l);
      if (re) mmPair.set(re, { other: l.mermaid, side: 'new', inline: m === 'inline' });
      if (le) mmPair.set(le, { other: r.mermaid, side: 'old' });
    } else {
      markModified(l.el, r.el, m);
    }
  }

  function render() {
    if (!root) return;
    const ratio = rendered ? root.scrollTop / Math.max(1, root.scrollHeight) : 0;
    mmObserver?.disconnect();
    blinkObserver?.disconnect();
    clearFind();
    const frag = document.createDocumentFragment();
    changeEls = [];
    cur = -1;
    const s = { added: 0, removed: 0, modified: 0 };
    const effMode = mode !== 'single' && left && right ? mode : 'single';
    renderedMode = effMode;

    if (effMode === 'single') {
      const d = single ?? right ?? left;
      if (d) {
        const r = renderDoc(d.text, { resolveImage: resolver(d.path), breaks: opts.breaks, idPrefix: 's' });
        headings = r.headings;
        const col = el('div', 'pv-col pv-single');
        const side: Side = single ? 'single' : right ? 'right' : 'left';
        for (const b of r.blocks) col.append(wrap(b, side, 'same'));
        if (r.blocks.length === 0) col.append(Object.assign(el('p', 'muted'), { textContent: tl('（空の文書です）') }));
        frag.append(col);
      }
    } else {
      const L = renderDoc(left!.text, { resolveImage: resolver(left!.path), breaks: opts.breaks, idPrefix: 'l' });
      const R = renderDoc(right!.text, { resolveImage: resolver(right!.path), breaks: opts.breaks, idPrefix: 'r' });
      headings = R.headings;
      const rows = alignBlocks(L.blocks, R.blocks);
      if (effMode === 'side') {
        const grid = el('div', 'pv-side');
        const head = el('div', 'pv-row pv-head');
        head.append(Object.assign(el('div', 'pv-cell pv-l'), { textContent: tl('左（旧）：{displayPath}', { displayPath: displayPath(left!.path) }) }), Object.assign(el('div', 'pv-cell pv-r'), { textContent: tl('右（新）：{displayPath}', { displayPath: displayPath(right!.path) }) }));
        grid.append(head);
        let gap: HTMLElement | null = null;
        let gapN = 0;
        for (const row of rows) {
          if (row.status === 'same') {
            if (!gap) {
              gap = el('div', 'pv-gap');
              grid.append(gap);
              gapN = 0;
            }
            gap.textContent = tl('⋯ 変更のないブロック {p} 個 ⋯', { p: ++gapN });
          } else gap = null;
          const rowEl = el('div', 'pv-row');
          rowEl.dataset.status = row.status;
          if (row.status === 'modified') markRow(row, 'side');
          const lc = el('div', 'pv-cell pv-l');
          const rc = el('div', 'pv-cell pv-r');
          if (row.left) lc.append(wrap(row.left, 'left', row.status));
          else lc.classList.add('pv-empty');
          if (row.right) rc.append(wrap(row.right, 'right', row.status));
          else rc.classList.add('pv-empty');
          rowEl.append(lc, rc);
          grid.append(rowEl);
          if (row.status !== 'same') {
            changeEls.push(rowEl);
            s[row.status]++;
          }
        }
        frag.append(grid);
      } else {
        // new：新のみ（削除は出さず、新しい文書の変わった字句に印を付ける）
        const newOnly = effMode === 'new';
        const col = el('div', 'pv-col pv-inline');
        let gap: HTMLElement | null = null;
        let gapN = 0;
        for (const row of rows) {
          if (newOnly && row.status === 'removed') {
            s.removed++;
            continue;
          }
          if (row.status === 'same') {
            if (!gap) {
              gap = el('div', 'pv-gap');
              col.append(gap);
              gapN = 0;
            }
            gap.textContent = tl('⋯ 変更のないブロック {p} 個 ⋯', { p: ++gapN });
          } else gap = null;
          let node: HTMLElement;
          if (row.status === 'same') node = wrap(row.right!, 'right', 'same');
          else if (row.status === 'added') node = wrap(row.right!, 'right', 'added');
          else if (row.status === 'removed') node = wrap(row.left!, 'left', 'removed');
          else if (newOnly) {
            markRow(row, 'side');
            node = wrap(row.right!, 'right', 'modified');
          } else {
            markRow(row, 'inline');
            node = wrap(row.right!, 'right', 'modified');
            if (row.left!.mermaid !== null && row.right!.mermaid !== null) {
              // 見え消し：Alt+B（または図の上の表示のクリック）で変更前の図に切り替わる
              node.classList.add('pv-mmswap');
              const hint = el('button', 'pv-swaphint');
              hint.setAttribute('type', 'button');
              const old = el('div', 'pv-oldfig');
              old.append(wrap(row.left!, 'left', 'removed'));
              node.prepend(hint);
              node.append(old);
              setSwapHint(node, false);
            } else if (row.left!.mermaid !== null) {
              const det = el('details', 'pv-old');
              det.append(Object.assign(el('summary'), { textContent: tl('変更前の図を表示') }), wrap(row.left!, 'left', 'removed'));
              node.append(det);
            }
          }
          col.append(node);
          if (row.status !== 'same') {
            changeEls.push(node);
            s[row.status]++;
          }
        }
        frag.append(col);
      }
    }
    stats = s;
    suppress();
    root.replaceChildren(frag);
    mmChanged = effMode !== 'single' && !!root.querySelector('.pblk:not([data-status="same"]) .mermaid-block');
    buildIndex();
    if (rendered) root.scrollTop = ratio * root.scrollHeight;
    rendered = true;
    setupObservers();
    applyComments();
    applyNotes();
    onCounts?.(changeEls.length, cur);
    if (follow) queueMicrotask(() => follow && followTo(follow));
  }

  // ---------------------------------------------------------------- 行位置の連動（テキスト比較・ポップアップ）
  type Entry = { ls: number; le: number; el: HTMLElement };
  let index: Record<string, Entry[]> = { left: [], right: [], single: [] };
  let suppressUntil = 0;
  let userScrollAt = 0;
  let viewRaf = 0;

  function buildIndex() {
    index = { left: [], right: [], single: [] };
    for (const b of root.querySelectorAll<HTMLElement>('.pblk')) {
      if (b.parentElement?.closest('.pblk')) continue; // 「変更前の図」の中の入れ子は除く
      const side = b.dataset.side ?? 'single';
      (index[side] ??= []).push({ ls: Number(b.dataset.ls), le: Number(b.dataset.le), el: b });
    }
    for (const k of Object.keys(index)) index[k].sort((a, b) => a.ls - b.ls);
  }

  /** プログラムでスクロールした直後のスクロールイベントを「利用者の操作」と見なさない */
  function suppress(ms = 120) {
    suppressUntil = performance.now() + ms;
  }

  const visible = (e: HTMLElement) => e.offsetParent !== null || e.getClientRects().length > 0;

  /** 行を含む（なければ直前の）ブロックを二分探索で探す */
  function locate(side: string, line: number): { e: Entry; frac: number } | null {
    const list = index[side] ?? [];
    if (!list.length || !line) return null;
    const at = blockIndexAtLine(list, line);
    // 差分のみ表示で隠れているブロックは、近くの表示中のブロックへ
    for (let d = 0; d < list.length; d++) {
      for (const i of [at + d, at - d]) {
        const e = list[i];
        if (e && visible(e.el)) {
          const frac = i === at ? lineFraction(e, line) : i > at ? 0 : 1;
          return { e, frac };
        }
      }
    }
    return null;
  }

  let fixRaf = 0;
  /** 直前に合わせた行（図が後から描かれて高さが変わったら、合わせ直す） */
  let lastFollow: { side: string; line: number; at: number } | null = null;
  function refollow() {
    const f = lastFollow;
    if (f && userScrollAt < f.at && performance.now() - f.at < 4000) scrollToSideLine(f.side, f.line);
  }
  function scrollToSideLine(side: string, line: number, tries = 8) {
    if (!root) return;
    lastFollow = { side, line, at: performance.now() };
    lastView = '';
    const hit = locate(side, line);
    if (!hit) return;
    const rr = root.getBoundingClientRect();
    const br = hit.e.el.getBoundingClientRect();
    const y = br.top - rr.top + root.scrollTop + br.height * hit.frac;
    const top = Math.max(0, y - root.clientHeight / 2);
    cancelAnimationFrame(fixRaf);
    fixRaf = 0;
    if (Math.abs(root.scrollTop - top) < 2) return;
    suppress();
    root.scrollTop = top;
    // 画面外のブロックは見積もりの高さ（content-visibility）なので、描かれた後に測り直して合わせる
    const at = userScrollAt;
    // （ブロックが描かれるのはそのフレームの描画時なので、次の次のフレームで測る）
    if (tries > 1)
      fixRaf = requestAnimationFrame(() => {
        fixRaf = requestAnimationFrame(() => {
          fixRaf = 0;
          if (userScrollAt === at) scrollToSideLine(side, line, tries - 1);
        });
      });
  }

  function followTo(f: FollowLines) {
    // 利用者がこのペインをスクロールしている間は追従しない（取り合いを防ぐ）
    if (performance.now() - userScrollAt < 500) return;
    if (renderedMode === 'single') return scrollToSideLine(single ? 'single' : right ? 'right' : 'left', right ? f.right : f.left);
    const r = locate('right', f.right);
    const l = locate('left', f.left);
    // 右（新）を基準にし、削除だけの箇所など右に対応がなければ左で合わせる
    if (r && (r.frac < 1 || !l)) scrollToSideLine('right', f.right);
    else scrollToSideLine('left', f.left);
  }

  /** 画面中央に表示している行（side と行番号） */
  function centerLine(): { side: Side; line: number } | null {
    if (!root) return null;
    const rr = root.getBoundingClientRect();
    const cy = rr.top + rr.height / 2;
    const xs = renderedMode === 'side' ? [rr.left + rr.width * 0.75, rr.left + rr.width * 0.25] : [rr.left + rr.width / 2];
    for (const dy of [0, -24, 24, -64, 64, -140, 140]) {
      for (const x of xs) {
        const hit = document.elementFromPoint(x, cy + dy);
        const blk = hit?.closest<HTMLElement>('.pblk');
        if (!blk || !root.contains(blk)) continue;
        const outer = (blk.parentElement?.closest<HTMLElement>('.pblk') ?? blk) as HTMLElement;
        const r = outer.getBoundingClientRect();
        const ls = Number(outer.dataset.ls);
        const le = Number(outer.dataset.le);
        const frac = Math.min(0.999, Math.max(0, (cy - r.top) / Math.max(1, r.height)));
        return { side: (outer.dataset.side as Side) ?? 'single', line: ls + Math.floor(frac * (le - ls + 1)) };
      }
    }
    return null;
  }

  // 利用者の操作（ホイール・キー・スクロールバーのドラッグ）があったときのスクロールだけを「利用者のスクロール」とする。
  // 画面外のブロックが描かれて高さが変わったときのブラウザの位置調整は、もう片方へ伝えない（引き戻しを防ぐ）
  let inputAt = 0;
  let pointerHeld = false;
  /** Ctrl+ホイールで拡大・縮小した位置 */
  let zoomPoint: { x: number; y: number; at: number } | null = null;
  function markInput(e?: Event) {
    inputAt = performance.now();
    if (e instanceof WheelEvent && e.ctrlKey) zoomPoint = { x: e.clientX, y: e.clientY, at: inputAt };
  }
  function onPointerDown() {
    pointerHeld = true;
    markInput();
    // 片方が起きたら両方を外す（もう片方が残り続けて、閉じたプレビューを抱えたままにならないように）
    const up = () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      pointerHeld = false;
      markInput();
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  function onScroll() {
    const now = performance.now();
    if (now < suppressUntil || (!pointerHeld && now - inputAt > 1000)) return;
    userScrollAt = now;
    if (!onViewLine) return;
    // 大きく飛ばした直後は画面外だったブロックの高さが見積もりなので、止まったあとにもう一度読み直して伝える
    clearTimeout(settleTimer);
    settleTimer = setTimeout(reportView, 200);
    if (viewRaf) return;
    viewRaf = requestAnimationFrame(() => {
      viewRaf = 0;
      reportView();
    });
  }
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let lastView = '';
  function reportView() {
    const c = centerLine();
    if (!c || `${c.side}:${c.line}` === lastView) return;
    lastView = `${c.side}:${c.line}`;
    onViewLine?.(c.side, c.line);
  }

  function scheduleRender() {
    clearTimeout(renderTimer);
    // 大きな文書（数千行）は編集中の再描画を間引く
    const size = (left?.text.length ?? 0) + (right?.text.length ?? 0) + (single?.text.length ?? 0);
    renderTimer = setTimeout(render, rendered ? (size > 300_000 ? 900 : size > 100_000 ? 500 : 220) : 0);
  }

  // ---------------------------------------------------------------- Mermaid（表示範囲に入ったら描画）
  function setupObservers() {
    mmObserver = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          mmObserver?.unobserve(e.target);
          void drawMermaid(e.target as HTMLElement);
        }
      },
      { root, rootMargin: '600px 0px' },
    );
    root.querySelectorAll('.mermaid-block').forEach((b) => mmObserver!.observe(b));
    if (opts.blinkMode === 'finite') {
      blinkObserver = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            blinkObserver?.unobserve(e.target);
            blink(e.target as HTMLElement);
          }
        },
        { root, threshold: 0.2 },
      );
      changeEls.forEach((c) => blinkObserver!.observe(c));
    }
  }

  function notice(r: MermaidRender): HTMLElement {
    const box = el('details', 'mm-notice');
    const sum = el('summary');
    sum.textContent = tl('⚠ Mermaid の構文を自動修正して表示しています（{length} 件・元ファイルは変更していません）', { length: r.steps.length });
    const ul = el('ul');
    for (const st of r.steps) ul.append(Object.assign(el('li'), { textContent: tl(st.message) }));
    const pre = el('pre', 'mm-fixed');
    pre.textContent = r.code;
    box.append(sum, ul, Object.assign(el('div', 'muted'), { textContent: tl('表示に使ったコード:') }), pre);
    return box;
  }

  async function drawMermaid(block: HTMLElement) {
    const src = block.querySelector('pre.mermaid-src')?.textContent ?? '';
    block.classList.add('mm-loading');
    const r = await renderMermaid(src, opts.mermaid);
    if (!block.isConnected) return;
    block.classList.remove('mm-loading');
    block.querySelectorAll(':scope > :not(pre.mermaid-src)').forEach((n) => n.remove());
    if (r.steps.length) block.append(notice(r));
    if (r.svg) {
      const holder = el('div', 'mm-svg');
      holder.innerHTML = r.svg;
      // 図のクリック（キーボードでは Tab で選んで Enter）で拡大表示を開く
      holder.tabIndex = 0;
      holder.title = tl('クリックで拡大');
      block.append(holder);
      setupScale(block, holder);
      const pair = mmPair.get(block);
      if (pair) await markMermaidDiff(block, holder, src, pair);
    } else {
      const err = el('div', 'mm-error');
      err.textContent = tl('Mermaid を表示できません：{p}', { p: r.error ?? tl('不明なエラー') });
      const pre = el('pre', 'mm-src-show');
      pre.textContent = src;
      block.append(err, pre);
    }
    refollow();
  }

  /**
   * 図もプレビューの拡大率に合わせて大きくする（大きさは preview.css の --mm-w × --pv-zoom）。
   * はみ出した分の横スクロールバーは、縦に長い図でも届くように画面の下端に出す
   */
  function setupScale(block: HTMLElement, holder: HTMLElement) {
    const svg = holder.querySelector('svg');
    const w = svg && naturalWidth(svg);
    if (!w) return;
    block.style.setProperty('--mm-w', `${w}px`);
    holder.classList.add('mm-scaled');
    const bar = el('div', 'mm-hbar');
    bar.append(document.createElement('div'));
    const link = linkOf(block);
    for (const n of [holder, bar]) {
      n.addEventListener('scroll', () => link.onScroll(n, () => scrollPeers(block)));
      n.addEventListener('wheel', () => link.take(n), { passive: true });
      n.addEventListener('pointerdown', () => link.take(n));
    }
    block.append(bar);
  }

  /** 横スクロールの連動（並列表示では左右の組ごと、ほかは図ごとに 1 つ） */
  const links = new WeakMap<Element, ScrollLink>();
  function linkOf(block: Element): ScrollLink {
    const key = block.closest('.pv-row') ?? block;
    let link = links.get(key);
    if (!link) links.set(key, (link = new ScrollLink()));
    return link;
  }

  /** 一緒に横へ動かすもの：図とその下のスクロールバー。並列表示では反対側の同じ図も */
  function scrollPeers(block: Element): Element[] {
    const cell = block.closest('.pv-cell');
    const row = cell?.closest('.pv-row');
    const blocks = [block];
    if (cell && row) {
      const nth = [...cell.querySelectorAll('.mermaid-block')].indexOf(block);
      for (const c of row.querySelectorAll('.pv-cell')) {
        const other = c === cell ? null : c.querySelectorAll('.mermaid-block')[nth];
        if (other) blocks.push(other);
      }
    }
    return blocks.flatMap((b) => [...b.querySelectorAll(':scope > .mm-svg, :scope > .mm-hbar')]);
  }

  /** 拡大率を変える前に見ていた所（マウスの下、なければ中央）を覚え、変えた後に同じ所へ戻す関数を返す */
  function keepPlace(): (() => void) | null {
    const rr = root.getBoundingClientRect();
    const byWheel = zoomPoint && performance.now() - zoomPoint.at < 300;
    const x = byWheel ? zoomPoint!.x : rr.left + root.clientWidth * (renderedMode === 'side' ? 0.75 : 0.5);
    const y = byWheel ? zoomPoint!.y : rr.top + root.clientHeight / 2;
    const hit = document.elementsFromPoint(x, y).find((n) => root.contains(n) && n.closest('.pblk'));
    const target = hit?.closest('.mm-svg')?.querySelector('svg') ?? hit?.closest('.pblk');
    if (!target) return null;
    const a = target.getBoundingClientRect();
    const fx = (x - a.left) / Math.max(1, a.width);
    const fy = (y - a.top) / Math.max(1, a.height);
    return () => {
      if (!target.isConnected) return;
      const b = target.getBoundingClientRect();
      suppress();
      root.scrollTop += b.top + fy * b.height - y;
      const holder = target.closest('.mm-svg');
      if (!holder) return;
      linkOf(holder.parentElement!).take(holder);
      holder.scrollLeft += b.left + fx * b.width - x;
    };
  }

  /** 変更のあった図：相手側の図も描画して比べ、変わった図形の枠と、変わった文字だけに印を付ける */
  async function markMermaidDiff(block: HTMLElement, holder: HTMLElement, src: string, pair: { other: string; side: 'old' | 'new'; inline?: boolean }) {
    const other = await renderMermaid(pair.other, opts.mermaid);
    if (!block.isConnected) return;
    const mine = holder.querySelector('svg');
    const theirs = other.svg ? parseSvg(other.svg) : null;
    if (mine && theirs) {
      const d = pair.side === 'new' ? diffMermaidSvg(theirs, mine) : diffMermaidSvg(mine, theirs);
      applyMarks(pair.side === 'new' ? d.newMarks : d.oldMarks);
      applyTextDiff(d.textPairs, pair.side, !!pair.inline);
    } else {
      // 相手側の図を描画できない（構文エラーなど）ときは、コードの変更行から推測して印を付ける
      const { added, removed } = pair.side === 'new' ? diffMermaidTerms(pair.other, src) : diffMermaidTerms(src, pair.other);
      highlightSvg(holder, pair.side === 'new' ? added : removed, pair.side === 'new' ? 'emr-mm-add' : 'emr-mm-del');
      if (pair.side === 'new') block.append(Object.assign(el('div', 'mm-guess'), { textContent: tl('変更前の図を表示できないため、コードの変わった行から推測して印を付けています') }));
    }
    const row = block.closest('.pv-row, .pblk') as HTMLElement | null;
    if (row && opts.blinkMode !== 'off') blink(row);
  }

  /** 見え消しの図の切り替えボタンの文言 */
  function setSwapHint(node: HTMLElement, showOld: boolean) {
    node.classList.toggle('show-old', showOld);
    const hint = node.querySelector(':scope > .pv-swaphint');
    if (hint) hint.textContent = showOld ? tl('変更前の図を表示中 ― Alt+B で変更後に戻す') : tl('変更後の図 ― Alt+B で変更前の図を表示');
  }

  /** Alt+B：見え消しの図を変更前／変更後に切り替える（マウスを乗せた図、なければ画面の中央に近い図） */
  function toggleOldFigure() {
    if (renderedMode !== 'inline' || !root.clientHeight) return;
    const box = root.getBoundingClientRect();
    const mid = box.top + box.height / 2;
    const dist = (r: DOMRect) => Math.max(0, r.top - mid, mid - r.bottom);
    const near = [...root.querySelectorAll<HTMLElement>('.pv-mmswap')]
      .map((n) => ({ n, r: n.getBoundingClientRect() }))
      .filter(({ r }) => r.height > 0 && r.bottom > box.top && r.top < box.bottom)
      .sort((a, b) => dist(a.r) - dist(b.r))[0]?.n;
    const node = root.querySelector<HTMLElement>('.pv-mmswap:hover') ?? near;
    if (node) setSwapHint(node, !node.classList.contains('show-old'));
  }

  /** 図の拡大表示を開く（差分の印も含めてそのまま写す） */
  function openZoom(block: HTMLElement) {
    const svg = block.querySelector(':scope > .mm-svg')?.innerHTML;
    if (!svg) return;
    const blk = block.closest<HTMLElement>('.pblk');
    const st = blk?.dataset.status;
    const side = blk?.dataset.side;
    const caption = renderedMode === 'single' ? tl('図の拡大表示') : st === 'same' ? tl('図（変更なし）') : side === 'left' ? tl('変更前（旧）の図') : tl('変更後（新）の図');
    zoomView = { svg, caption };
  }

  // ---------------------------------------------------------------- 点滅・ナビゲーション
  function blink(target: HTMLElement) {
    if (opts.blinkMode === 'off') return;
    const marks = target.querySelectorAll<HTMLElement>('.emr-ins, .emr-del, .emr-mm-add, .emr-mm-del, .emr-mm-chg, .emr-mm-tins, .emr-mm-tdel');
    const list: Element[] = marks.length ? Array.from(marks) : [target.matches('.pblk') ? target : (target.querySelector('.pblk[data-status="added"], .pblk[data-status="removed"]') ?? target)];
    for (const m of list) {
      m.classList.remove('emr-blink');
      void (m as HTMLElement).offsetWidth;
      m.classList.add('emr-blink');
    }
  }

  function show(i: number) {
    if (changeEls.length === 0) {
      onCounts?.(0, -1);
      return;
    }
    cur = Math.max(0, Math.min(changeEls.length - 1, i));
    root.querySelectorAll('.pv-current').forEach((e) => e.classList.remove('pv-current'));
    const t = changeEls[cur];
    t.classList.add('pv-current');
    suppress(300);
    t.scrollIntoView({ block: 'center' });
    blink(t);
    onCounts?.(changeEls.length, cur);
  }

  // ---------------------------------------------------------------- コメント
  function applyComments() {
    if (!root) return;
    root.querySelectorAll('.pv-cbadge').forEach((b) => b.remove());
    root.querySelectorAll('.pv-commented, .pv-csel').forEach((b) => b.classList.remove('pv-commented', 'pv-csel'));
    const blocks = Array.from(root.querySelectorAll<HTMLElement>('.pblk'));
    const groups = new Map<HTMLElement, ReviewComment[]>();
    for (const c of comments) {
      const blk = blocks.find((b) => {
        const side = b.dataset.side;
        const ok = c.side === 'single' ? true : side === c.side || side === 'single';
        return ok && Number(b.dataset.ls) <= c.lineStart && c.lineStart <= Number(b.dataset.le);
      });
      if (!blk) continue;
      const list = groups.get(blk) ?? [];
      list.push(c);
      groups.set(blk, list);
    }
    for (const [blk, list] of groups) {
      blk.classList.add('pv-commented');
      if (list.some((c) => c.id === selectedCommentId)) blk.classList.add('pv-csel');
      const badge = el('button', 'pv-cbadge');
      badge.title = list.map((c) => `[${c.categoryName}] ${c.body}`).join('\n');
      badge.textContent = String(list.length);
      badge.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectComment?.(list[0].id);
      });
      blk.append(badge);
    }
  }

  // ---------------------------------------------------------------- コミットメッセージ（変わったブロックの上）
  function applyNotes() {
    if (!root) return;
    root.querySelectorAll('.pv-lens').forEach((e) => e.remove());
    const n = notes?.b;
    if (!n || renderedMode === 'single') return;
    const lensEl = (list: ReturnType<typeof commitsOfLines>) => {
      const lens = el('div', 'pv-lens');
      // 古い側でコミットが分からないときは、同じ高さの空きにする（左右で中身の始まりがそろう）
      if (!list.length) lens.classList.add('pv-lens-empty');
      lens.textContent = blockText(list) || '\u00a0';
      lens.title = list.map(noteTitle).join('\n\n');
      lens.setAttribute('aria-hidden', 'true');
      return lens;
    };
    const linesOf = (b: HTMLElement, x: BlameNotes | null | undefined) => (x ? commitsOfLines(x, Number(b.dataset.ls), Number(b.dataset.le)) : []);
    for (const b of root.querySelectorAll<HTMLElement>('.pblk[data-side="right"]')) {
      if (b.dataset.status !== 'added' && b.dataset.status !== 'modified') continue;
      if (b.parentElement?.closest('.pblk')) continue;
      const list = linesOf(b, n);
      if (!list.length) continue;
      b.prepend(lensEl(list));
      // 左右に並べたときは、同じ行の左（旧）に、古い行を変えたコミットを置く（昔 → 今と見比べられ、中身の始まりもそろう）
      const old = b.closest('.pv-row')?.querySelector<HTMLElement>(':scope > .pv-l > .pblk[data-side="left"]');
      if (old) old.prepend(lensEl(linesOf(old, notes?.a)));
    }
  }

  function reveal(c: ReviewComment) {
    const blk = Array.from(root.querySelectorAll<HTMLElement>('.pblk')).find(
      (b) => (c.side === 'single' || b.dataset.side === c.side || b.dataset.side === 'single') && Number(b.dataset.ls) <= c.lineStart && c.lineStart <= Number(b.dataset.le),
    );
    if (blk) {
      blk.scrollIntoView({ block: 'center' });
      blk.classList.remove('pv-flash');
      void blk.offsetWidth;
      blk.classList.add('pv-flash');
    }
  }

  function anchorAt(target: Element): CommentAnchor | null {
    const blk = target.closest<HTMLElement>('.pblk');
    if (!blk) return null;
    const inner = target.closest<HTMLElement>('[data-ls]') ?? blk;
    const sel = window.getSelection();
    const selText = sel && !sel.isCollapsed && root.contains(sel.anchorNode) ? sel.toString().trim() : '';
    const ls = Number(inner.dataset.ls ?? blk.dataset.ls);
    const le = Number(inner.dataset.le ?? blk.dataset.le);
    const quote = (selText || (inner.closest('.mermaid-block') ? tl('[Mermaid 図] {p}', { p: inner.querySelector('pre.mermaid-src')?.textContent?.split('\n')[0] ?? '' }) : inner.textContent ?? '')).replace(/\s+/g, ' ').trim();
    return { side: (blk.dataset.side as Side) ?? 'single', lineStart: ls, lineEnd: Math.max(ls, le), quote: quote.slice(0, 400), origin: 'preview' };
  }

  function onContextMenu(e: MouseEvent) {
    e.preventDefault();
    const anchor = anchorAt(e.target as Element);
    const sel = window.getSelection()?.toString() ?? '';
    const items: MenuItem[] = [];
    if (anchor && onAddComment) {
      const sideLabel = anchor.side === 'left' ? tl('左') : anchor.side === 'right' ? tl('右') : '';
      items.push({ label: tl('コメントを追加（{sideLabel}{p}L{lineStart}{p2}）', { sideLabel, p: sideLabel ? ' ' : '', lineStart: anchor.lineStart, p2: anchor.lineEnd !== anchor.lineStart ? `-${anchor.lineEnd}` : '' }), icon: 'commentAdd', shortcut: 'Ctrl+M', action: () => onAddComment!(anchor) });
      items.push({ separator: true });
    }
    items.push({ label: tl('コピー'), icon: 'copy', shortcut: 'Ctrl+C', disabled: !sel, action: () => navigator.clipboard.writeText(sel) });
    items.push(dictItem(sel));
    if (changeEls.length) {
      items.push({ separator: true });
      items.push({ label: tl('次の変更'), icon: 'down', shortcut: 'Alt+↓', action: () => show(cur + 1) });
      items.push({ label: tl('前の変更'), icon: 'up', shortcut: 'Alt+↑', action: () => show(cur - 1) });
    }
    if (headings.length) items.push({ separator: true }, { label: tl('目次を表示'), icon: 'toc', action: () => (tocOpen = true) });
    onMenu?.(e.clientX, e.clientY, items);
  }

  const slug = headingSlug;

  function onKeyDown(e: KeyboardEvent) {
    markInput();
    const t = e.target as HTMLElement;
    if (e.key !== 'Enter' || e.altKey || e.ctrlKey || !t.matches('.mm-svg')) return;
    e.preventDefault();
    openZoom(t.closest<HTMLElement>('.mermaid-block')!);
  }

  function onClick(e: MouseEvent) {
    const t = e.target as Element;
    const swap = t.closest('.pv-swaphint')?.closest<HTMLElement>('.pv-mmswap');
    if (swap) {
      setSwapHint(swap, !swap.classList.contains('show-old'));
      return;
    }
    const a = t.closest('a');
    const fig = t.closest('.mm-svg')?.closest<HTMLElement>('.mermaid-block');
    if (fig && !a) {
      // 図の中の文字をドラッグで選んだときは開かない
      if (!window.getSelection()?.toString()) openZoom(fig);
      return;
    }
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute('data-href') ?? a.getAttribute('href') ?? '';
    if (!href) return;
    if (href.startsWith('#')) {
      const target = decodeURIComponent(href.slice(1));
      const h = headings.find((x) => slug(x.text) === slug(target) || x.id === target);
      if (h) root.querySelector(`#${CSS.escape(h.id)}`)?.scrollIntoView({ block: 'start' });
      return;
    }
    if (/^(https?:|mailto:)/i.test(href)) {
      // 外部リンクは Rust 側の確認ダイアログで承認された場合のみ既定ブラウザで開く
      void api.openExternal(href).catch(() => undefined);
      return;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^[a-z]:[\\/]/i.test(href)) return;
    const blk = a.closest<HTMLElement>('.pblk');
    const side = blk?.dataset.side;
    const doc = side === 'left' ? left : side === 'right' ? right : (single ?? right ?? left);
    if (!doc || isTourPath(doc.path)) return;
    const g = parseGitlabDocPath(doc.path);
    if (g) {
      // GitLab の文書内の相対リンク：同じコミットのファイルを開く
      let rel = href.split('#')[0];
      try {
        rel = decodeURIComponent(rel);
      } catch {
        /* noop */
      }
      const parts = rel.startsWith('/') ? [] : g.filePath.split('/').slice(0, -1);
      for (const seg of rel.split('/')) {
        if (seg === '..') parts.pop();
        else if (seg && seg !== '.') parts.push(seg);
      }
      const fp = parts.join('/');
      if (/\.(md|markdown|mdown|mkd|mdx)$/i.test(fp)) onOpenLocal?.(gitlabDocPath(g.project, g.sha, fp));
      return;
    }
    // ほかのサーバーの共有（UNC）は開かない（Windows が自動で接続しに行くため）
    const p = resolveLocalPath(dirname(doc.path), href.split('#')[0]);
    if (p && /\.(md|markdown|mdown|mkd|mdx)$/i.test(p)) onOpenLocal?.(p);
  }

  function gotoHeading(h: Heading) {
    root.querySelector(`#${CSS.escape(h.id)}`)?.scrollIntoView({ block: 'start' });
    tocOpen = false;
  }

  // ---------------------------------------------------------------- 検索（CSS Custom Highlight API：DOM を変更しない）
  let findRanges: Range[] = [];
  let findIdx = -1;
  let findKey = '';

  function clearFind() {
    findRanges = [];
    findIdx = -1;
    findKey = '';
    if (typeof CSS !== 'undefined' && 'highlights' in CSS) {
      CSS.highlights.delete('emr-find');
      CSS.highlights.delete('emr-find-current');
    }
  }

  function find(q: FindQuery, dir: 1 | -1) {
    if (!q.text || typeof CSS === 'undefined' || !('highlights' in CSS)) {
      clearFind();
      return { index: 0, total: 0 };
    }
    const key = JSON.stringify(q);
    if (key !== findKey) {
      findKey = key;
      findRanges = [];
      findIdx = -1;
      let re: RegExp;
      try {
        const src = q.regexp ? q.text : q.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        re = new RegExp(q.wholeWord ? `\\b${src}\\b` : src, q.caseSensitive ? 'g' : 'gi');
      } catch {
        return { index: 0, total: 0 };
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => (n.parentElement?.closest('pre.mermaid-src, .pv-cbadge, .pv-head, .pv-swaphint, .mm-guess, .pv-lens') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
      });
      let n: Node | null;
      while ((n = walker.nextNode()) && findRanges.length < 5000) {
        const text = (n as Text).data;
        re.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = re.exec(text)) && findRanges.length < 5000) {
          if (m[0].length === 0) {
            re.lastIndex++;
            continue;
          }
          const r = document.createRange();
          r.setStart(n, m.index);
          r.setEnd(n, m.index + m[0].length);
          findRanges.push(r);
        }
      }
      CSS.highlights.set('emr-find', new Highlight(...findRanges));
    }
    if (findRanges.length === 0) {
      CSS.highlights.delete('emr-find-current');
      return { index: 0, total: 0 };
    }
    findIdx = findIdx < 0 ? (dir > 0 ? 0 : findRanges.length - 1) : (findIdx + dir + findRanges.length) % findRanges.length;
    const r = findRanges[findIdx];
    CSS.highlights.set('emr-find-current', new Highlight(r));
    (r.startContainer.parentElement as HTMLElement | null)?.scrollIntoView({ block: 'center' });
    return { index: findIdx + 1, total: findRanges.length };
  }

  // ---------------------------------------------------------------- ライフサイクル
  onMount(() => {
    rootRo = new ResizeObserver(measureRoot);
    rootRo.observe(root);
    measureRoot();
    window.addEventListener('emr-old-figure', toggleOldFigure);
    register?.({
      next: () => show(cur + 1),
      prev: () => show(cur < 0 ? changeEls.length - 1 : cur - 1),
      first: () => show(0),
      last: () => show(changeEls.length - 1),
      current: () => show(cur < 0 ? 0 : cur),
      atEnd: () => changeEls.length === 0 || cur === changeEls.length - 1,
      // 開いたまま（まだ差分を選んでいない）も最初とみなす
      atStart: () => changeEls.length === 0 || cur <= 0,
      find,
      clearFind,
      revealComment: reveal,
      scrollToLine: (side, line) => scrollToSideLine(renderedMode === 'single' ? (single ? 'single' : right ? 'right' : 'left') : side === 'single' ? 'right' : side, line),
      commentAtCursor: () => {
        const sel = window.getSelection();
        const node = sel?.anchorNode;
        const target = node ? (node.nodeType === 1 ? (node as Element) : node.parentElement) : null;
        if (target && root.contains(target)) return anchorAt(target);
        const first = changeEls[Math.max(0, cur)] ?? root.querySelector('.pblk');
        return first ? anchorAt(first.querySelector('.pblk') ?? first) : null;
      },
      // 編集メニューの「コピー」「すべて選択」（プレビューの文字を選んでコピーする）
      copy: () => {
        const text = window.getSelection()?.toString() ?? '';
        if (text) navigator.clipboard.writeText(text).catch(() => {});
      },
      selectAll: () => {
        const sel = window.getSelection();
        if (!sel || !root) return;
        const r = document.createRange();
        r.selectNodeContents(root);
        sel.removeAllRanges();
        sel.addRange(r);
      },
    });
  });

  onDestroy(() => {
    window.removeEventListener('emr-old-figure', toggleOldFigure);
    rootRo?.disconnect();
    register?.(null);
    cancelAnimationFrame(viewRaf);
    cancelAnimationFrame(fixRaf);
    clearTimeout(settleTimer);
    clearTimeout(renderTimer);
    mmObserver?.disconnect();
    blinkObserver?.disconnect();
    clearFind();
  });

  /** 描き直しが要る設定だけをまとめる（拡大率だけが変わったときは描き直さない） */
  const drawKey = $derived(
    [opts.breaks, opts.blinkMode, opts.mermaid.dark, opts.mermaid.look, opts.mermaid.layout, opts.mermaid.fontFamily, opts.mermaid.autoFix].join('|'),
  );
  const sizeKey = $derived(`${opts.zoom}|${opts.fontSize}|${opts.wide}`);

  // 拡大率が画面に反映される前に、見ている所を覚える
  $effect.pre(() => {
    void sizeKey;
    untrack(() => {
      const back = root && rendered ? keepPlace() : null;
      if (!back) return;
      // 画面外だったブロックの高さは次の描画で決まるので、もう一度合わせる
      void tick().then(() => (back(), requestAnimationFrame(back)));
    });
  });

  $effect(() => {
    void [mode, left?.text, right?.text, single?.text, left?.path, right?.path, single?.path, drawKey];
    // 見出し・図の注意書きは描くときに言語を決めるので、言語を変えたら描き直す
    void i18n.lang;
    untrack(scheduleRender);
  });

  $effect(() => {
    const f = follow;
    void f?.left;
    void f?.right;
    if (f) untrack(() => rendered && followTo(f));
  });

  $effect(() => {
    void diffOnly;
    // 表示内容が変わったので、テキスト比較の位置に合わせ直す
    untrack(() => rendered && follow && queueMicrotask(() => follow && ((userScrollAt = 0), followTo(follow))));
  });

  $effect(() => {
    void JSON.stringify(comments.map((c) => [c.id, c.side, c.lineStart, c.lineEnd, c.body, c.categoryName]));
    void selectedCommentId;
    untrack(applyComments);
  });

  $effect(() => {
    void notes;
    untrack(() => rendered && applyNotes());
  });
</script>

<div class="pv-wrap">
  {#if renderedMode !== 'single'}
    <div class="pv-legend" class:roomy={canWiden}>
      <span class="lg"><span class="sw ins">{tl('追加')}</span><span class="lg-ul">{tl('下線')}</span><span class="lg-noul">{tl('色付き')}</span></span>
      {#if renderedMode !== 'new'}<span class="lg"><span class="sw del">{tl('削除')}</span>{tl('取消線')}</span>{/if}
      <span class="lg"><span class="bar"></span>{tl('変更のある段落')}</span>
      {#if mmChanged}
        <span class="lg-group" title={tl('Mermaid 図の差分の印。図の中の文字も、追加は下線・削除は取消線で示します')}>
          <span class="lg-head">{tl('図：')}</span>
          <span class="lg"><span class="box add"></span>{tl('追加した図形')}</span>
          <span class="lg"><span class="box del"></span>{tl('削除した図形')}</span>
          <span class="lg"><span class="box chg"></span>{tl('文字が変わった図形')}</span>
          {#if renderedMode === 'inline'}<span class="lg muted">{tl('Alt+B で変更前の図')}</span>{/if}
        </span>
      {/if}
      <span class="muted">{tl('変更 {modified} / 追加 {added} / 削除 {removed} ブロック', { modified: stats.modified, added: stats.added, removed: stats.removed })}</span>
    </div>
  {/if}
  <div class="pv-tools" class:float={renderedMode === 'single'} data-tour="pv-tools">
    {#if canWiden}
      <button class="btn subtle small" class:on={opts.wide} aria-pressed={opts.wide} onclick={() => onWide?.(!opts.wide)} title={opts.wide ? tl('本文を読みやすい幅に抑える') : tl('本文を横いっぱいに広げる')}><Icon name="fullWidth" size={16} />{tl('横いっぱい')}</button>
    {/if}
    {#if headings.length}
      <button class="btn subtle small" class:on={tocOpen} onclick={() => (tocOpen = !tocOpen)} title={tl('目次')}><Icon name="toc" size={16} />{tl('目次')}</button>
    {/if}
  </div>
  {#if headings.length}
    {#if tocOpen}
      <nav class="toc card">
        {#each headings as h}
          <button class="toc-item" style="padding-left:{(h.level - 1) * 12 + 10}px" onclick={() => gotoHeading(h)}>{h.text}</button>
        {/each}
      </nav>
    {/if}
  {/if}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="pv-root"
    class:mode-side={renderedMode === 'side'}
    class:pv-narrow={!opts.wide}
    class:diff-only={diffOnly && renderedMode !== 'single'}
    style="--pv-size:{opts.fontSize}px;--pv-zoom:{opts.zoom / 100};--pv-l:{curSplit}fr;--pv-r:{1 - curSplit}fr"
    bind:this={root}
    oncontextmenu={onContextMenu}
    onclick={onClick}
    onscroll={onScroll}
    onwheel={markInput}
    onkeydown={onKeyDown}
    ontouchstart={markInput}
    onpointerdown={onPointerDown}
  ></div>
  {#if onSplit && renderedMode === 'side' && rootBox.width > 0}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="emr-vsplit"
      class:active={liveSplit !== null}
      style="left:{rootBox.width * curSplit}px;top:{rootBox.top}px"
      title={tl('ドラッグで左右の幅を変更（ダブルクリックで半分ずつに戻す）')}
      onpointerdown={startSplit}
      ondblclick={() => onSplit?.(0.5)}
    ></div>
  {/if}
  {#if zoomView}
    <MermaidViewer svg={zoomView.svg} caption={zoomView.caption} onClose={() => (zoomView = null)} />
  {/if}
</div>

<style>
  .pv-wrap {
    position: relative;
    height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--bg1);
  }
  .pv-legend {
    flex: none;
    display: flex;
    gap: 16px;
    align-items: center;
    padding: 4px 14px;
    font-size: 12px;
    border-bottom: 1px solid var(--stroke2);
    background: var(--bg2);
    color: var(--fg2);
    padding-right: 110px;
    flex-wrap: wrap;
    row-gap: 2px;
  }
  .lg {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .sw {
    padding: 0 4px;
    border-radius: 2px;
    font-weight: 600;
  }
  .sw.ins {
    color: var(--ins);
    text-decoration: underline 2px;
    background: var(--ins-bg);
  }
  .sw.del {
    color: var(--del);
    text-decoration: line-through 2px;
    background: var(--del-bg);
  }
  .bar {
    width: 4px;
    height: 14px;
    background: var(--chg);
    border-radius: 2px;
  }
  .lg-group {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding-left: 12px;
    border-left: 1px solid var(--stroke2);
  }
  .lg-head {
    font-weight: 600;
  }
  .box {
    width: 18px;
    height: 12px;
    border-radius: 2px;
    border: 2.5px solid var(--fg3);
    background: var(--bg1);
  }
  .box.add {
    border-color: var(--ins);
  }
  .box.del {
    border-color: var(--del);
    border-style: dashed;
  }
  .box.chg {
    border-color: var(--mmchg);
  }
  .pv-legend.roomy {
    padding-right: 220px;
  }
  .pv-tools {
    position: absolute;
    top: 2px;
    right: 14px;
    z-index: 4;
    display: flex;
    gap: 4px;
  }
  /* 凡例の無い単一表示では本文の上に重なるので、下の文字が透けないようにする */
  .pv-tools.float {
    background: var(--bg1);
    border-radius: 6px;
  }
  .toc {
    position: absolute;
    top: 34px;
    right: 14px;
    z-index: 6;
    width: 300px;
    max-height: 60%;
    overflow: auto;
    padding: 6px 0;
    box-shadow: var(--shadow16);
  }
  .toc-item {
    display: block;
    width: 100%;
    text-align: left;
    border: 0;
    background: transparent;
    padding: 5px 10px;
    color: var(--fg1);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .toc-item:hover {
    background: var(--bg-hover);
  }
  .pv-root {
    flex: 1;
    min-height: 0;
    overflow: auto;
    user-select: text;
  }
</style>
