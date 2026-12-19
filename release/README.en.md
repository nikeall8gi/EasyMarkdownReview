# EasyMarkdownReview User Guide

**English** | [日本語](README.md)

A lightweight Windows app that **compares Markdown documents like WinMerge**, shows the differences **in the rendered preview as well**, and lets you **add review comments and export them as Markdown**.
The contents of the documents you open are **never sent outside the app**. The only network access is to **the in-house GitLab server you approved** for the GitLab integration.

> **Note:** The app's screens can be shown in English: choose 表示 (View) → Language → English, or Settings → General (it follows Windows by default). This guide shows on-screen labels in Japanese with the English translation, like ［比較］ (Compare); in English mode the screen shows the English one.

---

## Contents

1. [System requirements](#1-system-requirements)
2. [Install and uninstall](#2-install-and-uninstall)
3. [The main window](#3-the-main-window)
4. [Opening files](#4-opening-files)
5. [Comparing (reading the differences)](#5-comparing-reading-the-differences)
6. [Preview in a separate window](#6-preview-in-a-separate-window)
7. [Adding comments and exporting them](#7-adding-comments-and-exporting-them)
8. [Find, replace, bookmarks and go to line](#8-find-replace-bookmarks-and-go-to-line)
9. [Comparing folders](#9-comparing-folders)
10. [Comparing documents on GitLab](#10-comparing-documents-on-gitlab)
11. [Using it from File Explorer](#11-using-it-from-file-explorer)
12. [Mermaid diagrams](#12-mermaid-diagrams)
13. [Settings](#13-settings)
14. [Keyboard shortcuts](#14-keyboard-shortcuts)
15. [Where data is stored](#15-where-data-is-stored)
16. [Security (network access)](#16-security-network-access)
17. [Troubleshooting](#17-troubleshooting)
18. [Changelog](#18-changelog)

---

## 1. System requirements

| Item | Details |
| --- | --- |
| OS | Windows 10 (1809 or later) / Windows 11 (64-bit) |
| Required | Microsoft Edge WebView2 Runtime (included with Windows 11 and recent Windows 10) |
| Memory | Designed to run comfortably on an 8 GB PC. On 16 GB or more, set Settings → メモリ (Memory) to 大容量 (Large) to handle bigger files and lists |
| Document size | Markdown files of 5,000–10,000 lines can be compared |

## 2. Install and uninstall

**Install**

1. Double-click `EasyMarkdownReview_x.x.x_x64-setup.exe`.
2. Follow the steps on screen. No administrator rights are needed; the app is installed for your user only.
3. Start it from "EasyMarkdownReview" in the Start menu.

> If "Windows protected your PC" appears, choose "More info" → "Run anyway". It appears because the installer is not code-signed.

**Uninstall**

In Windows Settings → Apps → Installed apps, choose "EasyMarkdownReview" and click Uninstall.
To also remove your settings and comments, delete the folder listed in [15. Where data is stored](#15-where-data-is-stored).

## 3. The main window

![Window layout](images/en/screen-layout.svg)

| No. | Part |
| :---: | --- |
| 1 | Menu bar |
| 2 | Toolbar |
| 3 | Folder tree |
| 4 | Text compare (diff view) |
| 5 | Preview diff pane |
| 6 | Comment list |
| 7 | Status bar |

- The three pane buttons at the right end of the toolbar show or hide the folder tree on the left (`Ctrl+B`), the preview diff at the bottom (`Ctrl+J`) and the comment list on the right (`Ctrl+Shift+M`). The text compare at the top is always shown. Drag the borders to change column widths.
- In a narrow window, the comment list and then the folder tree fold away automatically. Click a pane button to show one on top; click the middle of the window or press `Esc` to close it. The comment list appears only in comparison and preview tabs.
- The **lock button** on the toolbar switches between read-only and edit mode.
- **Drag a tab** to change the order of tabs. You can also right-click a tab and choose ［左へ移動］ (Move left) or ［右へ移動］ (Move right).
- Lists opened from the menu bar or toolbar stay open when you tick an item, so you can tick several in a row. They close when the pointer leaves them.
- The menu bar, toolbar, tab bar and status bar can be hidden from the ［表示］ (View) menu. With the menu bar hidden, `Alt+F` and the like still open the menus.
- The first time, ［ヘルプ］ (Help) → ［画面ツアー］ (Screen tour) walks you through each part. The chapter buttons jump to the part you want. Even with nothing open, the tour opens sample documents (not files on your PC) to explain the real screens, and closes them again when the tour ends.

### Filtering the folder tree

The boxes above the folder tree filter which files are shown. The same boxes appear in the GitLab folder tree and the merge request file list.

| Box | How to use |
| --- | --- |
| Extension | **Markdown only** (default) / **All files** / **Specify extensions…** (type `md, txt, csv` separated by commas or spaces; `.txt` or `*.csv` also work) |
| Filter by name | Type part of a file name. Case-insensitive. `*` matches any text and `?` any single character, as in `仕様*.md`. Separate words with spaces to show only files that contain all of them. `Esc` clears it |

- The extension setting is saved and used next time. The name filter is cleared when the app closes.
- The name filter searches folders you have already opened. Folders with no matching file are hidden. If a folder name matches, everything inside it is shown.

## 4. Opening files

| To | Do this |
| --- | --- |
| Read one document (preview) | Drag and drop the file onto the window, or ［ファイル］ (File) → ［プレビューで開く］ (Open in preview). Switch preview / source / split with `Ctrl+1/2/3`. In split view the source and preview scroll together; drag the divider to resize them, or double-click it to go back to halves |
| Compare two documents | **`Ctrl+O` (Select files or folders)**, set left (old) and right (new), then ［比較］ (Compare). Or drag and drop two files at once |
| Compare two folders | Choose two folders with `Ctrl+O`, or drag and drop two folders at once |
| Replace one side of a comparison | Drop a file onto the left or right header |
| Recent files | ［最近使った項目］ (Recent) on the start screen, ［開く］ (Open) ▾ → ［最近使ったファイル］ (Recent files) on the toolbar, or ［ファイル］ (File) → ［最近使ったファイル］ |

When no tab is open, the **start screen** shows cards for common tasks and your recent items. It shows as many recent items as fit in the window, and the rest are under ［ほか N 件を表示］ (Show N more). The whole screen fits without scrolling.

**Select files or folders (`Ctrl+O`)** works like the same dialog in WinMerge.

- Type the left (1st) and right (2nd) paths, or pick them with ［参照］ (Browse). The ▼ at the right of each box (or `↓`) lists recent paths, with the file name in large type and the folder below it. Typing narrows the list to items containing that text.
- A side set to ［読み取り専用］ (Read-only) is never edited.
- For folders, choose Markdown only or all files, and whether to include subfolders.
- For files, choose how the comparison opens (text compare / side by side / redline).
- `Enter` compares and `Esc` closes. Hover over an item to see its `Alt` key (for example `Alt+M` for ［比較］ (Compare)).

## 5. Comparing (reading the differences)

The compare screen shows **the text compare (diff view) at the top and the preview diff at the bottom**, the same layout as WinMerge's compare window and diff pane.

### Top: text compare (diff view)

- Changed lines are **yellow** and the selected difference is **red**. Changed characters within a line are highlighted too.
- The thin column on the left (location pane) shows where the differences are in the whole document. Click it to jump there.
- Moving between differences uses the same keys as WinMerge: `Alt+↓` next, `Alt+↑` previous, `Alt+Home` first, `Alt+End` last.
- Drag the border between the two sides to change the widths of left (old) and right (new). Double-click it to go back to half and half.
- **Code colors**: the language is chosen from the file extension, and keywords are blue, strings red, comments green and so on. More than 140 languages are supported, including Python, C/C++, shell, PowerShell, bat, JavaScript, Java, C#, Go, Rust, SQL and YAML. Everything is built into the app, so nothing is downloaded. Turn it on or off with ［表示］ (View) → ［シンタックス ハイライト］ (Syntax highlighting).
  - To change which extension uses which language, write one "extension=language" per line in ［設定］ (Settings) → ［コードの色分け］ (Code colors), for example `inc=C++` or `log=なし` (none).
  - Languages that are missing **can be added later**. Put a JSON file for each language in the folder opened with ［言語の定義フォルダを開く］ (Open language definitions folder) and click ［読み直す］ (Reload). The JSON lists the extensions, keywords, comment marks and string quotes; see `_見本.json.txt` (sample) in the folder. Added languages take priority over built-in ones for the same extension.
- The **down-arrow button** on the toolbar (［差分を patch で出力］ (Export diff as patch), or ［ファイル］ (File) → ［差分を patch で出力…］) saves the change from left (old) to right (new) as a **patch** (the same format as `git diff`). It works for any file, not just Markdown. The headers (`diff --git`, `index`), the function name after `@@` and the way Japanese paths are written all match `git diff`, and the character encoding (such as Shift_JIS) and line endings stay as they are in the file, so `git apply` can use it as is. Paths are from the root of the git repository, or just the file name outside a repository. The compare options that ignore differences are not used.

### Bottom: preview diff pane

Open or close the preview diff pane at the bottom with the middle of the three buttons at the right end of the toolbar, or with `Ctrl+J`. The left button is for the folder tree and the right one for the comment list. A comparison that includes a non-Markdown file (such as `.c` or `.txt`) opens with this pane closed; open it with the button or `Ctrl+J` when you need it.

Choose how to show it in the pane header.

| Header button | Key | Shows |
| --- | --- | --- |
| 並列 (Side by side) | `Ctrl+2` | Old and new previews side by side, aligned paragraph by paragraph |
| 見え消し (Redline) | `Ctrl+3` | One page of the new version with deleted text kept in strike-through, the way edits are marked on paper |
| 新のみ (New only) | `Ctrl+4` | Only the new version, with changed words and added paragraphs marked (deleted text is not shown) |
| ✕ (Close) | `Ctrl+1` | Close the pane and show only the text compare |

- Added text is **red and underlined**, deleted text has a **red strike-through**, and changed paragraphs get a **red bar** on the side. You can make additions green in Settings, and turn the underline off with ［追加した文字の下線］ (Underline added text) in ［設定］ (Settings) → ［比較］ (Compare). In Mermaid diagrams, only the changed boxes and lines, and the changed characters inside shapes, are marked. See [12. Mermaid diagrams](#12-mermaid-diagrams).
- **差分箇所のみ (Changes only)**: when on, unchanged parts fold into "⋯ 変更のないブロック n 個 ⋯" (n unchanged blocks) and only the changed parts are shown.
- **スクロールを連動 (Sync scrolling)**: when on, scrolling the text at the top or moving between differences makes the preview below show the same place, and scrolling the preview moves the text too.
- Drag the border between top and bottom to change the height of the bottom pane.
- In side-by-side view, drag the border between the two sides to change the widths of left (old) and right (new). Double-click it to go back to half and half. It is adjusted separately from the text compare above and is remembered for next time. The pop-out window works the same way.

![How scroll sync works](images/en/scroll-sync.svg)

### Compare options

Change these from the ［ツール］ (Tools) menu or ［設定］ (Settings) → ［比較］ (Compare).

- Whitespace (compare / ignore changes in whitespace / ignore all whitespace), ignore case, ignore blank lines
- ［表示］ (View) → ［Diff コンテキスト］ (Diff context): fold identical lines and show only n lines around each difference
- ［表示］ (View): show whitespace, line breaks, in-line differences and line numbers, and wrap long lines
- ［表示］ (View) also switches the theme, line breaks and the underline of added text in the preview, and Mermaid (auto fix, classic / neo). ［ツール］ (Tools) → ［GitLens］ sets commit titles
- Flashing of the changed spot (default: no flashing), and a color scheme that shows additions in green

### 3-way compare

When two people edit the same document separately, show both edits next to the original and see who changed what.

![3-way compare](images/en/merge3.svg)

- Open it from **［ファイル］ (File) → ［3 者比較（元・自分・相手）］ (3-way compare)**, then pick or drop a file into each of the three slots. Dropping three files at once also opens it.
- As in WinMerge, the order is **left = mine, middle = original, right = theirs**. Use ▾ in a heading to swap them.
- Colors
  - **Blue**: changed only by you
  - **Green**: changed only by the other person
  - **Purple**: changed the same way by both
  - **Red**: changed differently by both (a conflict)
- Changed characters inside a line are marked. Unchanged parts are folded, keeping 3 lines around each change. `Alt+↓` / `Alt+↑` move to the next or previous change.
- For each conflict, choose **［自分］ (Mine), ［相手］ (Theirs), ［両方］ (Both) or ［元のまま］ (Keep base)**, then save or copy the result from **［マージ結果］ (Merge result)**. Conflicts you have not decided get the same `<<<<<<<` markers as Git.
- **［2 つで比較］ (Compare two)** opens original and mine, original and theirs, or mine and theirs in the usual comparison.

## 6. Preview in a separate window

Use the new-window button on the toolbar (［別ウィンドウ］ (New window) above the preview diff) or `Ctrl+Shift+P` to show the preview in its own window. With two monitors you can compare on one and read the preview on the other.

- Switch between **並列 (Side by side) / 見え消し (Redline) / 新のみ (New only)** at the top of the window.
- **差分箇所のみ (Changes only)**: show only the changed parts, or the whole document.
- **テキスト比較とスクロール連動 (Sync with text compare)**: when on, the pop-out and the text compare in the main window show the same place, and scrolling either one moves the other. For a single-file preview it becomes ［ソースとスクロール連動］ (Sync with source) and follows the source and preview in the main window.
- You can add comments in the pop-out too. They are saved in the main window.
- While the pop-out is open, the preview diff at the bottom of the compare screen is hidden and shows "別ウィンドウで表示中" (Shown in a separate window). Close the pop-out (or use ［ここに戻す］ (Bring back here)) and the preview diff returns.

## 7. Adding comments and exporting them

1. **Right-click → ［コメントを追加］ (Add comment)** at the spot, or press `Ctrl+M`. This works in both the text compare and the preview. If you select text first, it is recorded as the quoted passage.
2. Choose a **category** with the buttons at the top (`Alt+1`–`9`), from the drop-down, or **type a new category name**.
3. Check the **author (speaker)**. Choose from the drop-down or **type a name**.
   When a note-taker records what others say in a review meeting, enter the speaker's name. The last name used becomes the default next time, and recent names are suggested.
4. Type the comment and press `Ctrl+Enter` or ［保存］ (Save).

In the comment list on the right you can:

- filter by category and status (未対応 Open / 対応済み Resolved)
- click to jump to the spot, tick Resolved, and edit or delete (right-click)
- **record the response**: double-click (or right-click → ［編集・対応を記入］ (Edit / add response)) to set Open / Resolved and write **what was done** (how it was fixed, or the answer). It appears in the 対応 (Response) column of the list and the export.
- **［Markdown で書き出し］ (Export as Markdown)** (`Ctrl+Shift+E`): turn the list into a Markdown table and save it to a file or copy it to the clipboard, ready to paste into Git, a wiki or a ticket.
- **Work on several at once**: `Ctrl`+click adds one comment at a time and `Shift`+click selects a range. ［全選択］ (All) or `Ctrl+A` selects every comment shown. With two or more selected, a bar above the list lets you **mark them resolved or open, export or copy only those, or delete them**. The same actions are on the right-click menu. `Delete` deletes the selected comments (after asking) and `Esc` clears the selection. Comments hidden by a filter are not included.

Comments are saved automatically and come back when you open the same file (or the same pair of files).

### Importing earlier review comments

Read an exported file (`name_review_date.md`; `名前_レビュー_日付.md` when exported in Japanese) back in to check whether the earlier comments were addressed.

![Review cycle](images/en/review-cycle.svg)

- Use the **import button** (↑ icon) below the comment list: pick one of the files found, or **［ファイルを選んで取り込む…］ (Select a file to import…)** / **［フォルダを選んで探す…］ (Select a folder to search…)**.
- In a comparison, the same menu lets you choose whether the comments go on the **left (old) or right (new)**. Each quoted passage is searched for again in the new document; if it is not found, the comment goes on its original line number.
- The same comment is never imported twice. Importing again updates **only the status and the response** from the file, so if someone edits the Status and Response columns of the table directly (状態 / 対応 in files exported in Japanese), those changes are picked up.
- In Settings → ［過去の指摘］ (Past review comments) you can choose to **search automatically when a file is opened**, the **folder to save to and search** (also where exports are saved), and **which side to attach to in a comparison**.

### Review results table

Collect the comments from many documents into one table, for wrapping up a review meeting or reporting.

![Review results table](images/en/review-table.svg)

- Open it from **［ツール］ (Tools) → ［レビュー結果の一覧表］ (Review results table)**, from the ▾ of ［開く］ (Open) on the toolbar, or with the table button below the comment list.
- **［この PC のコメント］ (Comments on this PC)**: collects the comments written on this PC, from every document.
- **［フォルダのレビュー md］ (Review .md files in a folder)**: collects the exported `name_review_date.md` (or Japanese `名前_レビュー_日付.md`) files from the folder you choose. When the same document was exported several times, the newest file is used.
- Filter by status, category, author or text, and click a column heading to sort.
- **［CSV 出力…］ (Export CSV)** saves the rows shown as a CSV file that Excel can open.
- Double-click a row to open the document and select that comment. Files opened from GitLab cannot be reopened.

### Writing check

The app finds small, recurring issues such as inconsistent spellings, mixed writing styles and long sentences. It runs only on your PC and sends nothing.

![Writing check](images/en/notation-check.svg)

![Glossary, writing style and hard-to-read sentences](images/en/notation-style.svg)

- Click **［表記チェック］ (Writing check)** above the comment list, or use **［ツール］ (Tools) → ［表記チェック］**. In a comparison the right (new) side is checked, and you can switch to the left (old) side.
- What is checked
  - **Inconsistent spellings**: when a document mixes forms such as 「サーバ」 and 「サーバー」, or 「全て」 and 「すべて」, it suggests the more common one. Nothing is shown if only one form is used.
  - **Punctuation**: when 「、」 and 「，」, or 「。」 and 「．」 are mixed.
  - **Full-width letters and digits** and **half-width katakana**: 「ＡＢＣ１２３」 becomes half-width, 「ｶﾀｶﾅ」 becomes full-width.
  - **Dictionary**: open the list with **［辞書］ (Dictionary)** in the writing check pane, enter the wrong and right forms and a note, and click **［辞書に追加］ (Add)**. The app always reports them. You can also select text, right-click and choose ［辞書に追加…］ (Add the selection to the dictionary), or use **［ツール］ (Tools) → ［表記の辞書］ (Writing dictionary)**. Click a row to edit it, × to remove it. Under ［表記チェック］ in the settings you can edit the whole dictionary as text, one "wrong,right" pair per line. Use it for your organization's preferred terms. A note in the 3rd column is added to the comment. → and = are not separators, so they can be part of a term. Quote a term that contains a comma with "…"
  - **Glossary (CSV)**: choose your organization's glossary file under ［表記チェック］ → ［用語集（CSV）］ (Glossary (CSV)) in the settings. Write one "form to avoid,correct form,note" per line. If the first line has headings such as 「誤」 (wrong), 「正」 (right) and 「説明」 (note), those columns are used. As in the dictionary, only "," and tab separate columns, so 「、」, 「／」, → and similar can be part of a term. Write each form to avoid on its own line. CSV files saved from Excel can be read, and thousands of entries do not slow the check down. The note is added to the comment. To start a new one, click ［テンプレート作成…］ (Create template): a CSV with the headings and sample rows is saved and used as the glossary right away. Open it in Excel, add your terms and click ［読み直し］ (Reload).
  - **Mixed writing style**: when 「です・ます」 (polite) and 「だ・である」 (plain) endings are mixed, the endings of the less common style are shown. Body text and list items are counted separately.
  - **Hard-to-read sentences**: long sentences (by default, more than 100 characters), sentences with many commas (by default, 4 or more) and double negatives such as 「ないわけではない」. The limits can be changed in the settings. These become 「提案」 (suggestion) comments.
  - **Broken links**: when the file or image of a relative link, or the heading of a `#heading` link, does not exist. The app only checks whether the file is on your PC and never connects to URLs. For GitLab documents only headings in the same document are checked. Broken links become 「指摘」 (issue) comments.
- Code (\`…\` and code blocks), URLs, link targets and HTML comments are not checked. In Mermaid diagrams, only the node names and arrow labels are checked, by the word checks (dictionary, glossary, spelling variants and so on).
- To check again after editing the document or the glossary, click **↻ (Check again)** at the top of the pane.
- Click an item to list where it occurs, then click a place to **select that text and jump to its line**. In the preview-only view it jumps to the paragraph.
- The button at the right, or **［すべてコメントにする］ (Comment on all)**, adds one 「誤字脱字」 (typo) comment per place. Places already commented get a ✓ and are never added twice.
- The results update as soon as you edit the document.

## 8. Find, replace, bookmarks and go to line

| Action | Key | Description |
| --- | --- | --- |
| Find | `Ctrl+F` | Find dialog. Options: whole word, match case, regular expression, stop at the end, keep this dialog open after searching. Hover over an item to see its `Alt` key |
| Find next / previous | `F3` / `Shift+F3` | Keep searching after closing the dialog |
| Replace | `Ctrl+H` | Only in edit mode |
| Bookmarks | `Ctrl+F2` / `F2` / `Shift+F2` | Toggle / next / previous (`Ctrl+Shift+F2` clears all) |
| Select in-line difference | `F4` | Selects the changed characters in the current difference |
| Go to line | `Ctrl+G` | Type a line number to jump to it |
| Search in folder | `Ctrl+Shift+F` | Search the files in a folder from ［検索］ (Find) in the left pane |

**Bookmarks** mark lines so you can come back to them later.

- **Add or remove**: click left of the line number, or put the cursor on the line and press `Ctrl+F2`. Both left (old) and right (new) can have bookmarks.
- **Move**: `F2` goes to the next mark and `Shift+F2` to the previous one, through the marks on both sides from top to bottom.
- **List**: ［ブックマーク］ (Bookmarks) on the toolbar lists them so you can pick one.

**Cursor line**: when you move the cursor on one side, the other side moves to the matching line. The two sides never highlight different lines.

**Edit mode**: the default is read-only. Turn it on with the lock button on the toolbar, ［ツール］ (Tools) → ［編集モード］ (Edit mode) or ［設定］ (Settings) → ［一般］ (General) to edit text, copy differences (`Alt+→` / `Alt+←`), replace and save (`Ctrl+S`). Saving keeps the original encoding and line endings.

### Search in folder

Search the md files in the opened folder for text.

![Search in folder](images/en/folder-search.svg)

- Click **［検索］ (Find)** in the left pane, or press `Ctrl+Shift+F`. You can also right-click a folder in the folder tree and choose **［このフォルダの中を検索］ (Search in this folder)**.
- Type the text and press `Enter`. You can turn on **Aa** (match case), **ab** (whole word) and **.\*** (regular expression).
- Choose which files to search: Markdown only, all files, or the extensions you list. Subfolders can be included.
- Results are listed by file. Click one to **open the document with that text selected**. Press `F3` to go to the next match.
- The app only reads files on your PC and sends nothing. It stops at 5,000 matches.

## 9. Comparing folders

Choose two folders to list each file as **差異 (Different) / 左のみ (Left only) / 右のみ (Right only) / 同一 (Identical)**. Double-click a row to open the comparison for that file.

- **Folder levels**: folders are shown as headings with their contents **indented**. Turn off **［ツリー表示］ (Tree view)** on the toolbar for a flat list. Click ▾ on a heading to collapse it and ▸ to expand it, or use `←` and `→`.
- **Opening and closing**: double-click a folder row to open or close it. The toolbar buttons, or **［表示］ (View) → ［サブフォルダの展開］ (Expand subfolders)**, open all folders, only those with differences, or only identical ones. ［すべてのサブフォルダを折りたたむ］ closes them all.
- **Narrowing to a folder**: right-click → ［このフォルダだけを比較］ (Compare only this folder) compares inside it in the same tab. **［親フォルダ］ (Parent folder)** (or `Backspace`) goes back up one level. Local folders go up as far as the root folders (the folders you first chose); GitLab goes up to the top of the repository.
- **Which results to show**: click the **eye icon** on the toolbar or open **［表示］ (View)** in the menu bar, then untick different, left-only, right-only or identical items to hide those rows. Tick **［空フォルダの表示］ (Show empty folders)** to also show folders with no files to compare.
- **Result marks**: shown at the bottom left of each folder and file icon. A green circle with a check means identical, a red circle with an exclamation mark means different, and a blue circle with an arrow means the item exists on one side only. Files inside one-sided folders are listed too.
- **Sorting**: click a header (number, name, folder, result and so on) to sort by that column, and again for reverse order. Numbers stay the same when sorted, and the CSV uses the same numbers
- **Number of items**: shown at the bottom as `項目：120`, or `項目：120 / 650` when some are hidden.

Type in the **［名前で絞り込み］ (Filter by name)** box at the top to show only items whose file name, or relative path including folders (for example `仕様/設計書.md`), contains the text. Case-insensitive. `*` matches any text and `?` any single character, as in `仕様*.md`. Separate words with spaces to show only items that contain all of them. It combines with the choices in ［表示］ (View), and `Esc` clears it.

The **down-arrow button** on the toolbar (［差分を patch で出力］ (Export diff as patch)) saves the differences of the shown files (different, left only, right only) as one patch that `git apply` can use. The filter and the check boxes apply as on screen. For a folder that exists on one side only, every file inside it is included, even those whose names start with ".". Binary files such as images are only noted as different, and differences only in line endings are left out. Rename detection, binary contents and line-ending-only differences can be turned on as beta features from the ▾ next to the button, ［ツール］ (Tools) → ［patch］ or ［設定］ (Settings) → ［patch］. This is not available in GitLab folder compare; open the file comparison and export from there.

**Drag the right edge of a column header** to change the column width. Double-click to reset it. When the list becomes wider than the screen, it scrolls sideways.
 **［拡張子］ (Extension)** box to its left chooses which files to compare: **Markdown only / All files / Specify extensions…**. For "Specify extensions…", type `md, txt, csv` separated by commas or spaces and press `Enter`. Changing the extensions re-compares only those files; other files are not read.

Folders in two GitLab commits can be compared on the same screen. See [Comparing GitLab folders](#comparing-gitlab-folders).

## 10. Comparing documents on GitLab

Compare files on your in-house GitLab **without cloning** (only the files you need are fetched). Open the GitLab screen from ［ファイル］ (File) → ［GitLab から開く］ (Open from GitLab) (`Ctrl+Shift+G`), or ［GitLab の資料を比較］ (Compare GitLab documents) on the start screen.

### First-time setup (connection settings)

1. In ［接続設定］ (Connection), enter the **GitLab URL** (the address you use to open GitLab in a browser).
2. Choose how to sign in.
   - **Access token**: in GitLab, create a token with the `read_api` and `read_repository` scopes under User settings → Access tokens, paste it and click ［保存］ (Save). It is stored in Windows **Credential Manager**, so you don't need to enter it again.
   - **ID and password**: sign in with your GitLab user ID and password. **The ID and password are not saved**; you are signed out when the app closes. If you use two-factor authentication, or your administrator has disabled this method, use an access token.
3. Click ［接続確認］ (Test connection). When the GitLab version and your user name appear, you are ready.

**Before the first request, an approval dialog shows where the app will connect and what it will send.** Click ［許可して接続］ (Allow and connect) to allow that one server until the app closes. In-house proxies and certificates come from your Windows settings.

**［更新］ (Refresh)** at the top fetches branches, folders, history and merge requests from GitLab again. Use it when new commits land on a branch. Nothing is refreshed automatically.

If **Git** is installed on Windows, branches, folders, file contents and the branch graph are received with Git. It is faster than the API and lighter on the server. The API is used only for projects, file history, merge requests, and when Git is not available. To keep the load on the GitLab server low, API requests are sent one at a time across the whole app (raise it to 3 with the slider in ［設定］ (Settings) → ［サーバーデータ］ (Server data)), and only the folders you open are read. When GitLab answers that it is busy (HTTP 429 or 503), the whole app stops sending for the number of seconds GitLab asks for, then continues. If GitLab asks for more than a minute, the app tells you instead of waiting. Lists of folders with the same contents are remembered and never fetched twice, even for another commit. Any long fetch can be stopped at once with ［中止］ (Stop) at the bottom of the window.

### Comparing from a file's history

1. Click **［一覧］ (List)** next to ［プロジェクト］ (Project) and choose one of the projects you belong to. You can filter by name. You can also enter the project as `group/subgroup/repo` and click ［開く］ (Open). Projects you have opened before are suggested. The file list appears first, and the branch list is loaded after it.
2. In ［ファイル比較］ (File compare), choose a file in the folder tree on the left. Each folder is fetched one level at a time when you open it, and opening a folder clears the history of the file chosen before. Changing ［ブランチ］ (Branch) switches to that branch's tree and history. The ［ブランチ］ button opens a list of all branches; narrow it with the box at the top of the list and pick one (no typing in). The boxes above the tree filter by extension (including "Specify extensions…") and by name.
3. The commits that changed the file are listed on the right under ［選択中のファイルの履歴］ (History of the selected file), newest first. **Choose the commits to compare in the 左 (Left) and 右 (Right) columns** and click ［比較］ (Compare). The default is "previous ⇔ latest".
   - **［このブランチのみ］ (This branch only)** is checked at first, so only the commits that are **not in the ［基準］ (Base) branch** are shown (the base is the default branch, such as main, at first). Clear it to see the whole history. This keeps changes made on main out of the history after you merge main into your branch. Merge rows such as "main を取り込み" stay, because they may contain conflict fixes. For a branch made from develop and so on, change ［基準］. The list is empty after rebasing onto main, after merging without squash, or for files you have not changed on the branch; then the base branch and the current branch are filled in as 左 and 右.
   - Switch to **［ブランチの流れ］ (Branch graph)** at the top right to see commits from all branches as a **graph of branches and merges** (main, develop, feature, release, hotfix and so on). Commits are listed **newest first** (a child is always above its parent). Each feature branch has its own color. Branch tips get a name label, and **commits that changed the selected file are a filled ●**. You can choose 左 and 右 here too. It shows 100 commits at a time; ［さらに読み込む］ (Load more) shows the next ones.
   - With **"〇〇 を左端に固定" (Keep 〇〇 on the left)** checked, the current branch (the one chosen in ［ブランチ］) becomes **the leftmost line**.
   - With **"選択中のブランチのみ" (Selected branch only)** checked, only the commits in the current branch are shown (everything reached from its tip through its parents, including commits brought in by merges). It picks from what has already been loaded, so no extra requests are made.
   - **Drag the right edge of a column header** to change the column width. Double-click to reset it.
   - The **second row of the list** filters by date (for example `2024/05`), author and content (title, hash, branch name). It searches what is already loaded, so it does not talk to GitLab. ［解除］ (Clear) resets it.
   - You can also type a hash (short is fine), branch name or tag directly into ［左（旧）］ (Left (old)) and ［右（新）］ (Right (new)).
   - ［手元のファイルと比較…］ (Compare with a local file…) compares a file on your PC with the GitLab file.
   - ［右のプレビュー］ (Right preview) lets you read the document at that commit.

### Comparing different branches, files or commits on each side

You can compare things that **differ in branch, file and commit on each side**, such as `docs/仕様.md` in one commit of release/1.0 against `docs/新仕様.md` in another commit of feature/x.

1. Switch to ［左右個別指定］ (Per-side selection).
2. For left (old) and right (new), choose **［ブランチ］ (Branch) → ［ファイル］ (File) → ［コミット］ (Commit)** in that order from the lists. No typing in.
   - Choose ［ファイル］ by browsing folders; only the folders you open are read. Narrow by name with the box at the top, or use ［サブフォルダも検索］ (Include subfolders) to search the whole branch. When you choose a file on the left and the right is empty, the same file is filled in on the right. On a side with no file chosen yet, the list opens at the top folder.
   - **Changing ［ブランチ］ empties the file and commit on that side.** Nothing from the previous branch is kept, so choose the file again.
   - ［コミット］ lists the commits on that branch that changed the file, newest first. The default is the latest. **［このブランチのみ］ (This branch only)** at the top is checked at first, so both sides show only the commits that are not in the ［基準］ (Base) branch. **Each side has its own ［基準］**, remembered for each branch. When there are none, the latest of the branch is used. If the file does not exist in the branch, a message says so. Drag the right edge of a column header to change the column width.
   - **Copy to the other side**: **［右へ］ (To the right)** and **［左へ］ (To the left)** next to ［ブランチ］ and ［ファイル］ copy only that box. Copying only the branch keeps the file on the other side. **［すべて右へ］** and **［すべて左へ］** in the heading copy the branch, file and commit together.
   - **Folders can be compared too.** Click **［選択］ (Select)** to the right of a folder in the list to choose that folder instead of a file. The folder is not opened, so nothing is requested from GitLab. You can also open the folder and click **［このフォルダを選択］ (Select this folder)** above the list. At the top folder it becomes ［リポジトリ全体を選択］ (Select whole repository). The two folders may have different names or locations. ［コミット］ lists the commits that changed the folder; if none is chosen, the latest of the branch is used. The comparison shows the branch name when the latest is used, or the hash when you choose an older commit.
   - **To compare only the changes on your own branch**, choose main on the left and your branch on the right, with the same file or folder, and leave both commits at the latest. Merge the latest main into your branch first, so that only your changes appear; otherwise changes made on main appear too. If you do not want to merge, use ［マージリクエスト］ (Merge requests), which compares from the point where the branch started.
3. Click ［比較］ (Compare). When both sides are folders, the button becomes ［フォルダ比較］ (Folder compare) and opens the same screen as GitLab folder compare, matching files by their path relative to each folder. The left and right folders can be changed in the bar at the top. ［親フォルダ］ (Parent folder) goes back only as far as the chosen folders. ［左右入れ替え］ (Swap sides) swaps the two sides.

**Drag the border between the two sides** to change their widths. Double-click to reset it. The same works in ［マージリクエスト］ (Merge requests). If long branch names are cut off in a list, widen the left side.

### Viewing a merge request's changes

1. Switch to ［マージリクエスト］ (Merge requests) to list open merge requests. You can switch to ［マージ済み］ (Merged) or ［すべて］ (All) and search by title. Each row shows the **author (name and @username), created date and updated date** (merged date for merged ones), and the **number of comments** (the number next to the speech-bubble icon). The count comes with the list, so no extra requests are made.
2. Choose one to see the changed files (modified, added, deleted, renamed) **with numbers**, and the count in the list header. While filtered it shows "shown / total". **Click a header** to sort by that column (number, status, file, commit message, comments), and again for reverse order. Numbers stay the same when sorted, and the CSV uses the same numbers. **Click** a file to show its **preview diff below the list**. Move to the next file with `↑` `↓`, and choose side by side, redline or new only. For Markdown, ［プレビュー］ (Preview) and ［コード］ (Code) at the top right switch between the rendered view and the source (a side-by-side text compare). Other files (`.py`, `.cpp` and so on) are always shown as code. With the ［差分のみ］ (Changes only) switch at the top right on, only the changed parts are shown; off shows the whole file. It works for both views. For code, the number of lines kept around each change is the "Diff context lines" in ［設定］ (Settings) → ［比較］ (Compare), the same as the text compare (3 by default, 0 shows only the changed lines). In the preview too, `Alt+↓` `Alt+↑` `Alt+Home` `Alt+End` move between differences (`Alt+↓` at the last one opens the next file at its first change, and `Alt+↑` at the first one opens the previous file at its last change. To wrap around in the same file instead, change "Alt+↓ / Alt+↑ at the last or first change" in ［設定］ (Settings) → ［比較］ (Compare)) and `Ctrl`+wheel changes the text size. Drag the border between the list and the preview to change the height (double-click to reset); it is kept for next time. Untick ［プレビュー］ (Preview) at the bottom right to hide it. Files you have seen are remembered and not fetched again. When you choose an MR, the contents of the changed files are **prefetched in the background, from the top of the list**. In the column left of each file name, a **green ●** means it is ready and opens at once without asking GitLab, and a **gray ●** means not yet. Choosing a file that is not ready fetches it first. While prefetching, "先読み中" (Prefetching) and ［中止］ (Stop) appear at the bottom right. **Double-click** (or press `Enter`) to open the comparison "merge base ⇔ latest in the merge request". Click the **merge request title** above the list to open the merge request page of GitLab in your default browser. Only the GitLab in the connection settings is opened. If GitLab fails to compute the diff for a large merge request, the changed files are worked out again from a comparison of the merge base and the latest commit. **There is no limit on the number of files.** GitLab stops its diff when the number of files (1,000 by default), the total changed lines (50,000 by default) or the total diff size (about 5 MB by default) goes over its limit, so this can happen with fewer than 1,000 files. When that happens, GitLab is not asked to compute the diff at all; as in folder compare, Git fetches only the list of file names and the app compares the lists on your PC to find every file. The same is done when more than 500 files changed. If Git cannot be used, only the folders whose contents changed are read one by one. Files in folders added or deleted as a whole are all listed too. A notice appears above the list in that case. The list scrolls to the end even with 100,000 files. ［Markdown を一括で開く］ (Open all Markdown) opens every changed Markdown file in tabs.

   You can also see **which commit changed it** (only when Git is installed).

   ![Which commit changed it](images/en/commit-lens.svg)

   - The **Commit message** column in the list: the last commit that changed the file
   - Above each change: the title of the commit that changed it (Git CodeLens)
   - On the left: the last commit that changed the old lines (up to 256 commits back), to compare old and new titles
   - Change how far back it looks in ［設定］ (Settings) → **GitLens**
   - The left and right titles appear together once both are ready
   - Choosing an MR prefetches them in the background; a green dot left of the title means done
   - At the end of the cursor line: the title for that line (Inline Blame)
   - Hover to see the date and the commit hash
   - Lines older than the branch point show nothing
   - Switch them with **［GitLens］** at the top right of the preview, or in ［設定］ (Settings) → **GitLens**. In a compare, ［比較オプション］ (Compare options) → ［GitLens］ works too
3. ［CSV 出力…］ (Export CSV…) asks where to save and writes the shown list (file number, changed file, status) as CSV. The numbers match the screen, and when filtered by extension or name only the shown files are written. It opens directly in Excel. File names starting with `=` and the like get a leading `'` so Excel does not treat them as formulas.
4. **［コメント取得］ (Get comments)** reads the merge request's comments. Comments on diff lines are attached to those lines when you open the comparison, and appear in the comment list with a **GitLab** badge. Replies go into the response field, and resolved threads are marked done. The changed-file list shows the number of comments per file. Drag the right edge of a column header to change the column width (double-click to reset it).
   - After fetching, the switch above the list changes to **［コメント］ (Comment)** and the comments are listed by thread, with replies right below. Comments on the whole MR (not on a line) come first.
   - Filter with **［すべて］ (All), ［未解決］ (Unresolved), ［解決済み］ (Resolved)** and by file, and search by author or text. **［CSV 出力…］ (Export CSV…)** saves the shown comments.
   - **Click a file name** (or double-click the comment) to open the comparison of that file, select the comment and jump to its line. Click ［変更ファイル］ (Changed files) to go back to the file list.
   - Comments are fetched only when you click the button. Click it again to fetch them again. The same comment is never added twice.
   - Nothing is sent to GitLab. Editing a comment in the app does not change it on GitLab.

   ![Reading MR comments side by side](images/en/mr-comments.svg)

### Comparing GitLab folders

Check whether **whole folders disappeared or appeared** between merge requests or commits.

1. Choose a merge request in ［マージリクエスト］ (Merge requests) and click **［フォルダ比較］ (Folder compare)**. It compares the changed folder (one level above the folder shared by the changed files) at the merge base and at the latest commit.
   - In ［ファイル比較］ (File compare), choose the ［左（旧）］ and ［右（新）］ commits and click ［フォルダ比較］. It compares the folder of the chosen file, or the whole repository if no file is chosen. You can also right-click a folder in the tree → ［フォルダ比較（左右のコミット）］ (Folder compare (left/right commits)).
2. The result appears on the same screen as [9. Comparing folders](#9-comparing-folders), as Different / Left only / Right only / Identical. **All folder levels are open from the start.** A folder row marked "左のみ" (Left only) was removed and "右のみ" (Right only) was added. **Only folders whose files are all identical are closed into one row** (フォルダ内はすべて同一, all identical). Double-click a folder row to open or close it; double-click a file row to open the comparison of the two commits.
   - **Only folders whose contents changed are read.** GitLab gives every folder an ID derived from its contents, so folders with the same ID on both sides are not opened. Even with hundreds of thousands of files, it finishes quickly when little has changed.
   - With Git, **everything inside removed and added folders is compared from the start**, so opening a folder needs no request. Filtering by name also searches inside closed folders.
   - With more than 100,000 items in all, the files inside identical folders are not listed. Double-click such a folder to go inside.
   - Without Git, or with more than 300,000 files and folders, **［ファイルを表示］ (Show files)** appears instead. Files are fetched only when you click it.
   - **［CSV 出力…］ (Export CSV)** at the top right saves the shown list with number, relative path and result. Filters and sort order stay as on screen, and files in closed folders are included. It opens directly in Excel.
3. Change the folder in the **address bar** at the top and press `Enter` to compare again. For the two sides, choosing from the list that appears (the commits and branches you opened) compares again right away.

For large fetches (changed files, folder compare, file lists), a **progress bar** in the status bar at the bottom shows "fetched / total, percent and time left". It stays out of the lists so they do not shift. When loading takes longer than 0.4 seconds, a **loading window** also appears at the center, showing what is loading, the seconds passed and the progress. You can keep using the screen behind it, and ［裏で続ける］ (Run in background) closes it so progress shows only in the status bar. While loading, a full-width blue line along the top edge of the status bar also shows the progress, so you notice it out of the corner of your eye. The same happens when opening a file that exists on one side only in folder compare, or a pair of files to compare. ［中止］ (Stop) stops it so you can carry on at once. Fetches that are no longer needed, for example after changing branches or closing a list, stop automatically. For lists over 10,000 items GitLab does not return a total, so the left shows only the count and the right estimates percent and time left from it. For merge requests over the diff limit, the number of folders checked is shown.

Only file and folder lists are fetched from GitLab, and files are compared by whether their contents match exactly. Differences in line endings or whitespace count as "different". There is no modified-date column.

Without a connection, you can still see what the loaded screens look like (sample data, no network access) with **［サンプルを開く］ (Open sample)** in ［使い方］ (How to use) → ［GitLab］, or with the **screen tour**.

Compare, preview, comments and export work just as with local files. GitLab files are read-only. Comments are saved on your PC for each combination of project, hash and path.

![GitLab integration flow](images/en/gitlab-flow.svg)

## 11. Using it from File Explorer

In ［設定］ (Settings) → ［Windows 連携］ (Windows integration) you can add File Explorer right-click menu items, a Start menu entry and a desktop shortcut. No administrator rights are needed.

| Right-click menu item | What it does |
| --- | --- |
| 左側として選択 (Select as left) | Remember this as the left (old) side of a comparison |
| 比較 (Compare) | Compare with the remembered left side. With two files (or two folders) selected, compares those two |
| プレビューで開く (Open in preview) | Open one document in the preview |
| フォルダツリーで開く (Open in folder tree) | Show it in the tree on the left |

On Windows 11 these are under "Show more options" (`Shift+F10`).
To pin the app to the taskbar, try ［タスクバーにピン留め］ (Pin to taskbar) in ［設定］ (Settings) → ［Windows 連携］ (Windows integration). If Windows does not allow it, right-click "EasyMarkdownReview" in the Start menu and choose "Pin to taskbar".

## 12. Mermaid diagrams

- Mermaid diagrams in a document (flowcharts, sequence, class, state, ER, Gantt, block diagrams and more) are shown in the preview. The drawing library is bundled with the app and nothing is loaded from outside.
- **Diagrams written for Mermaid v10 and v11 are shown as they are.** Old syntax and common mistakes (full-width symbols and brackets, a node named `end`, misspelled diagram types, Japanese branch names and so on) are corrected before drawing, and "構文を自動修正して表示しています" (Shown with automatic syntax fixes) appears above the diagram with what was fixed. **The original file is not changed.**
- **In a comparison, only what changed is marked.** Both versions are drawn and compared: added boxes and lines are **bold**, removed ones are **dashed** (in the old diagram), and shapes whose text changed get an **orange border**. Inside shapes, **only the changed characters** get the same underline (added) and strike-through (deleted) as body text. For example, 課長が承認 → 部長が承認 marks only 課 and 部. Changing part of a diagram does not mark the whole diagram. The meaning of each mark is shown in the legend above the preview diff (the 図： part).
- **In redline view, press `Alt+B` to see a diagram before the change.** Press it again to go back. It applies to the diagram under the mouse, or the one nearest the middle of the screen. Clicking the label above the diagram also switches it.
- **Click a diagram to enlarge it.** Tall diagrams open at the top, fitted to the width. Move with the wheel, by dragging or with keys such as `PageDown`, and zoom with `Ctrl` + wheel. `Esc` closes, `0` fits the whole diagram, `1` is 100% and `2` fits the width. The change marks are kept.
- **In long sequence diagrams, participant names stay at the top.** In the enlarged view you can tell whose line is whose however far down you read.
- **To enlarge diagrams in the preview itself**, use `Ctrl` + wheel. Diagrams grow together with the text; move sideways with the scroll bar at the bottom edge or `Shift` + wheel. In side-by-side view both diagrams move together.
- Mermaid has no timing or communication diagrams; use a Gantt chart or a numbered flowchart instead.
- Sankey diagrams only accept letters and digits in names, by Mermaid's specification.

## 13. Settings

Open with ［ツール］ (Tools) → ［設定］ (Settings) or `Ctrl+,` and choose a page from the list on the left.

| Page | Main contents |
| --- | --- |
| 一般 (General) | User name (default comment author), language and language packs, edit mode, theme (default light; dark or follow Windows also available), memory (standard 8 GB / large 16 GB or more), 使用 Core (Cores to use: how many tasks run at once, default 4, up to the number of cores in your PC) |
| サーバーデータ (Server data) | Receiving with Git (on/off, whether Git is installed), requests sent to GitLab at once (1 to 3 with a slider, default 1), MR の先読み (MR prefetch, on/off, default on), GitLab cache (on/off), data kept on your PC and deleting it |
| コメント分類 (Comment categories) | Category names, colors and order |
| 過去の指摘 (Past review comments) | Whether to search for earlier review files on open, the folder to save to and search, which side to attach to in a comparison (old / new) |
| 表記チェック (Writing check) | What ［表記チェック］ (Writing check) looks for (long sentences, sentences with many commas), the wording dictionary, loading a glossary (CSV) and creating its template |
| 表示・フォント (Display and fonts) | Fonts and sizes for the UI, text and preview (default Meiryo UI 14 / Cascadia Mono 15 / メイリオ 15; each list previews its fonts, and fonts not on this PC cannot be chosen), wrapping, showing line numbers, whitespace and line breaks, and which bars are shown |
| コードの色分け (Code colors) | Syntax highlighting on/off, which language each extension uses, adding languages (put JSON files in the `syntax` folder and press ［読み直す］ (Reload)) |
| 比較 (Compare) | How a comparison opens, flashing, colors, ignore options such as whitespace, diff context, what Alt+↓ / Alt+↑ do at the last or first change in the MR preview (next or previous file, or wrap around in the same file; next or previous file by default), what folder compare includes |
| patch | Beta features (rename detection, binary contents, line-ending-only differences). All off by default |
| Mermaid 図 (Mermaid diagrams) | Automatic fixes on or off, diagram look |
| GitLens | Commit messages in GitLab MRs and compares (on/off), Git CodeLens (title above each change), how far back to look for left titles (don't show, 64, 256 or 1024 commits; 256 by default), Inline Blame (title at the end of the cursor line), cursor line frame. The frame is off by default, the others on |
| Windows 連携 (Windows integration) | Right-click menu, Start menu and desktop shortcut |
| セキュリティ (Security) | Network blocking status and the number of blocked requests |
| バージョン情報 (About) | Versions of the app, the bundled Mermaid and WebView2, and where data is stored (［フォルダを開く］ (Open folder) shows it in File Explorer) |

You can also change text size with `Ctrl` + mouse wheel, or `Ctrl+=` / `Ctrl+-` / `Ctrl+0`. In the preview, diagrams change size too.

If lines of text are too long to read comfortably, turn off ［横いっぱい］ (Full width) at the top right of the preview to limit the text width. Press it again to use the full width. It works in the single preview, redline and new-only views, and your choice is remembered. It is hidden when the pane is too narrow for it to make a difference.

### Switching and adding languages

- Japanese and English are built in. Choose one in View → Language or Settings → General and the screen switches at once. The default is "Same as Windows"
- Add other languages with a **language pack** (a JSON file). In Settings → General, [Create template…] saves a sample with the English translations. Change `code` (e.g. `fr`), `name` (e.g. `Français`) and the translations, then load it with [Add language pack…]
- Text without a translation is shown in English. Exported .md and CSV files use the display language for headings and file names. Imports read files written in either Japanese or English

## 14. Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Alt+F` / `E` / `V` / `T` / `H` | Menus (File / Edit / View / Tools / Help) |
| `Ctrl+O` / `Ctrl+N` | Select files or folders |
| `Ctrl+Shift+G` | Open from GitLab (compare commits, merge requests) |
| `Ctrl+Shift+F` | Search in folder |
| `Alt+↓` / `Alt+↑` | Next difference / previous difference |
| `Alt+Home` / `Alt+End` | First difference / last difference |
| `Alt+Enter` | Go to the current difference |
| `Alt+B` | Switch a Mermaid diagram between before and after (redline view) |
| `Alt+→` / `Alt+←` | Copy to right / copy to left (edit mode) |
| `Ctrl+Alt+→` / `Ctrl+Alt+←` | Copy and go to the next difference (edit mode) |
| `Ctrl+J` | Open / close the preview diff pane at the bottom |
| `Ctrl+1` / `Ctrl+2` / `Ctrl+3` / `Ctrl+4` | Text only / preview diff below (side by side) / preview diff below (redline) / preview diff below (new only) |
| `F5` | Reload (compare again) |
| `F4` | Select in-line difference |
| `Ctrl+F2` / `F2` / `Shift+F2` | Toggle bookmark / next / previous |
| `Ctrl+M` | Add comment |
| `Ctrl+Shift+E` | Export the comment list as Markdown |
| `Ctrl` / `Shift` + click | Select several comments (comment list) |
| `Ctrl+A` / `Delete` | Select all comments / delete the selected comments (comment list) |
| `Ctrl+F` / `F3` / `Shift+F3` | Find / find next / find previous |
| `Ctrl+H` | Replace (edit mode) |
| `Ctrl+G` | Go to line |
| `Backspace` | Up one folder (folder compare) |
| `Ctrl+S` | Save (edit mode) |
| `Tab` / `Shift+Tab` | Indent / unindent the selected lines (edit mode; with only a cursor, types a tab) |
| `Alt` + drag | Rectangular selection (a cursor on each line; press `Tab` to indent them) |
| `Ctrl+Shift+P` | Open the preview in a separate window |
| `Ctrl+B` / `Ctrl+Shift+M` | Show or hide the folder tree / comment list |
| `Ctrl+W` / `Ctrl+Tab` | Close tab / next tab |
| `Ctrl+,` / `F1` | Settings / how to use |

## 15. Where data is stored

| What | Where |
| --- | --- |
| Settings | `%LOCALAPPDATA%\EasyMarkdownReview\settings.json` |
| Comments | `%LOCALAPPDATA%\EasyMarkdownReview\reviews\` (one per file or pair of files) |
| Remembered "Select as left" | `%LOCALAPPDATA%\EasyMarkdownReview\select_left.txt` |
| Added language packs | `%LOCALAPPDATA%\EasyMarkdownReview\languages\`. Open it with the folder button in Settings → General |
| Added code-color languages | `%LOCALAPPDATA%\EasyMarkdownReview\syntax\*.json`. Open it from ［設定］ (Settings) → ［コードの色分け］ (Code colors) |
| Error log | `%LOCALAPPDATA%\EasyMarkdownReview\logs\error.log`. Written only when an error occurs, and moved to `error.old.log` when it exceeds 1 MB. Open it from ［設定］ (Settings) → ［バージョン情報］ (About) |
| GitLab access token | Windows Credential Manager ("EasyMarkdownReview:gitlab:…") |
| Proxy that reached GitLab | `%LOCALAPPDATA%\EasyMarkdownReview\gitlab-route.json`. Only the proxy address, no credentials. Delete it to search again on the next request |
| GitLab cache | `%LOCALAPPDATA%\EasyMarkdownReview\cache\gitlab\`. Lists of changed files and folders for merge requests you have opened (file names and paths only, no file contents). Only entries for the same commit hashes are used, so an old list is never shown. Damaged entries are deleted and fetched again automatically. Up to 256 MB (standard) or 1 GB (large), removing the oldest first. Clear it in ［設定］ (Settings) → ［サーバーデータ］ (Server data) |
| Data received with Git | `%LOCALAPPDATA%\EasyMarkdownReview\git\`. Lists of file names and IDs, the contents of files you opened, and the commits of the branch graph. Up to 2 GB (standard) or 8 GB (large), removing projects not used for the longest time first. Delete it per project at any time in ［設定］ (Settings) → ［サーバーデータ］ (Server data) |

Everything is stored only on your own PC. GitLab passwords are not saved. Tokens, passwords and document text are never written to the error log.

## 16. Security (network access)

- The app **does not access the internet**. The contents of the documents you open are never sent outside.
- The only exception is the **GitLab integration**. It connects only to the one GitLab server in ［接続設定］ (Connection), and only after you allow it in an approval dialog before the first request. The approval lasts until the app closes. Only the project name, paths, commit hashes, branch names and credentials are sent; document contents and comments are not. Redirects from GitLab to other sites are not followed.
- External images, scripts and embedded pages in documents are not shown. The status bar shows "外部通信：遮断中" (Network: blocked) and the number of blocked requests. While GitLab access is approved it shows "外部通信：GitLab のみ許可中" (Network: GitLab only).
- External links (`https://…`) in a document open in your default browser **only if you click "許可" (Allow) in a confirmation dialog**.
- Images in the same folder (such as `![figure](images/a.png)`) are shown.

## 17. Troubleshooting

| Problem | What to do |
| --- | --- |
| Not in the right-click menu | Add it in ［設定］ (Settings) → ［Windows 連携］ (Windows integration). On Windows 11 it is under "Show more options" |
| I want the screen in English | Choose English in 表示 (View) → Language. To change the right-click menu text too, add it again in Settings → Windows integration |
| Cannot edit, replace or save | The default is read-only. Use the lock button on the toolbar or ［ツール］ (Tools) → ［編集モード］ (Edit mode) |
| A diagram is not shown | The error and the original text are shown above the diagram. Check that automatic fixes are on in ［設定］ (Settings) → ［Mermaid 図］ (Mermaid diagrams) |
| Cannot connect to GitLab | Check the URL in ［接続設定］ (Connection), the address you open in a browser. For "証明書を確認できません" (Cannot verify the certificate), check with your IT department that the in-house certificate is registered in Windows; for "サーバーに接続できません" (Cannot connect to the server), check the proxy settings |
| GitLab history says the file is not in this commit | The file was deleted or renamed in that commit, or the commit is on another branch without the file. Choose a commit marked ● |
| GitLab says "多すぎて取得できません" (Too many to fetch) | There are more than 300,000 files and folders (2,000,000 in large memory mode). Enter the folder to compare (for example `docs/仕様`) in the ［フォルダ］ (Folder) box at the top and press `Enter`. On a PC with 16 GB or more, setting Settings → メモリ (Memory) to 大容量 (Large) raises the limit |
| A GitLab fetch takes long | The window at the center and the progress bar in the status bar show the count and time left. Click ［中止］ (Stop) to stop it |
| GitLab sometimes takes 1–2 minutes to respond | Your company network may have dropped a connection that was idle. The app reconnects after one minute without traffic. If it is still slow, the error log (Settings → About) records how many seconds connecting and waiting for the response took |
| Only the first GitLab request after starting is slow | Automatic proxy detection may be taking long. The app remembers the proxy that worked and uses it right away from the next start, without searching. If the proxy changes and the connection fails, it searches again on the spot. The error log records how long proxy detection took and which route was used |
| I want the error details | ［設定］ (Settings) → ［バージョン情報］ (About) → エラーログ (Error log) → ［ファイルを開く］ (Open file). GitLab responses (HTTP status and body) are recorded too |
| GitLab says "認証に失敗しました" (Authentication failed) | Check the access token's expiry and scope (`read_api`), or sign in again in ［接続設定］ (Connection) |
| "GitLab が混んでいます" (GitLab is busy) | GitLab cannot accept requests right now. The app waits the number of seconds GitLab asks for and then continues. If GitLab asks for more than a minute, the app tells you; wait a little and try again. If many people use the app at the same time, lower the number of requests sent at once in ［設定］ (Settings) → ［サーバーデータ］ (Server data) |
| Opening GitLab folders or branches is slow | Open ［設定］ (Settings) → ［サーバーデータ］ (Server data). If Git is not installed, click ［Git をダウンロード］ (Download Git), install it and click ［再確認］ (Check again). If the `read_repository` permission is missing, create a token that has it |
| The preview at the bottom is missing | Press `Ctrl+J` (the middle of the three buttons at the right end of the toolbar). Comparisons of non-Markdown files open with it closed |
| The preview does not follow scrolling | Turn on ［スクロールを連動］ (Sync scrolling) in the bottom pane (［テキスト比較とスクロール連動］ (Sync with text compare) in the pop-out) |
| Text is too small or too large | `Ctrl` + mouse wheel, or ［設定］ (Settings) → ［表示・フォント］ (Display & fonts) |
| I want to learn how to use it | `F1` (how to use), or ［ヘルプ］ (Help) → ［画面ツアー］ (Screen tour) |

## 18. Changelog

### 1.22.9 (December 2026)

- Long loads are now shown in a **loading window** at the center. Opening a file that exists on one side only in folder compare showed nothing and looked frozen; this is fixed. MR and folder fetches use the same window. ［裏で続ける］ (Run in background) closes it and shows progress only in the status bar, as before
- While loading, a full-width line along the top edge of the status bar now shows the progress. The small display at the bottom right alone was easy to miss
- In the MR preview, commit titles showed up after the contents. For prefetched files the contents and titles now appear together, so lines no longer jump down when a title is inserted
- In large repositories, titles took several seconds to show even for prefetched files. This is fixed
- In code compares, when a title showed above lines added only on the right, the lines after it did not line up. This is fixed
- Added **［GitLens］** at the top right of the MR preview. Commit messages, Git CodeLens, Inline Blame and the cursor line frame can be switched without opening the settings
- ［比較オプション］ (Compare options) in the toolbar now has inline differences (changed characters) and ［GitLens］. In folder compare it also switches ignoring line ending (CRLF/LF) differences
- ［表示］ (View) in the menu now has the theme, preview line breaks, the underline of added text and Mermaid, and ［ツール］ (Tools) has ［GitLens］, so they can be switched without opening the settings
- ［接続設定］ (Connection settings) on the GitLab screen now has ［受け取り方の設定…］ (Download settings…)

### 1.22.8 (December 2026)

- The notation check no longer suggests changing 「取消して」 to 「取消て」. Words used as verbs are only compared with spellings that have the same okurigana (such as 「取り消して」 and 「取消して」)

### 1.22.7 (December 2026)

- With two windows open, settings changed in one window now take effect in the other when you bring it to the front
- The notation dictionary, column widths and syntax-highlighting assignments now keep the changes from both windows, even when each window changes them separately
- In a large repository whose commit history is too big, only the commit messages are left out. Data already received is kept
- For files whose names contain `[` `*` or `?` (like `[latest]design.md`), the app no longer receives unrelated commits
- The commit-message memory now has a limit, so memory doesn't keep growing when you open many files

### 1.22.6 (December 2026)

- Images and videos written in a document's HTML as `http://asset.localhost/…` are no longer loaded. Even if they point to another server's share, the app doesn't connect
- In a single file's Source and Split views, `Ctrl+S` right after typing now saves. Closing the tab right away also asks whether to save
- In a single file's Source and Split views, adding or removing lines no longer shifts the lines comments are attached to
- If a saved settings or comments file can't be read (for example, another program has it open), the app stops saving and tells you. Your other settings and comments are kept

### 1.22.5 (December 2026)

- In the MR preview, `Alt+↑` at the first change now opens the previous file at its last change, the reverse of `Alt+↓` opening the next file. In Settings → Compare you can make it wrap to the last change of the same file instead

### 1.22.4 (December 2026)

- MR prefetching now also fetches what the commit messages need, at the same time as the file contents. A green dot left of the title means it is done, and the titles show on both sides as soon as you open the file
- When you open a file that is not prefetched yet, its left and right titles are fetched first, and prefetching waits meanwhile
- The left and right titles now appear together once both are ready. The right no longer shows first, out of step with the left
- In the MR file list, click a header to sort by that column; click again for reverse order. You can sort by number, status, file, commit message and comments. Numbers stay the same when sorted
- Folder compare has a new number column, and you can sort by it
- In the MR preview, `Alt+↓` at the last change now opens the next file at its first change. In Settings → Compare you can make it go back to the first change of the same file instead
- After switching away from the GitLab tab and back, the prefetch marks turned gray again. Fixed

### 1.22.3 (December 2026)

- In the MR preview and the compare, the left (old) side now shows the title of the last commit that changed the old lines. Git looks up to 256 commits back; change this in Settings → GitLens. Titles showed only on the right, so lines on the two sides did not line up. This is fixed too
- In the preview with Side by side and Changes only, the left and right sides after an "unchanged blocks" row could swap places. Fixed

### 1.22.2 (December 2026)

- Commit titles now follow the same Fluent 2 rules as the rest of the app: a commit-shaped mark, 12px text and no italics
- The MR sample in the help now has the Commit message column, and this guide has a figure for it
- In English, ages now use the right singular or plural (1 day ago), and the column is named Commit message as in this guide

### 1.22.1 (December 2026)

- Code in the MR preview colored different lines on the left and right. Fixed: as in the text compare, moving the cursor on one side moves the other side to the matching line

### 1.22.0 (December 2026)

- GitLab merge requests now show **which commit changed it**. The list of changed files has a **Commit message** column with the title of the last commit that changed each file. Its width can be changed
- In the MR preview and the compare, the commit title shows above each change (Git CodeLens). For code, it shows at the end of the cursor line (Inline Blame). A gray frame around that line can be turned on in the settings
- Git looks only at commits after the branch point. It takes a few requests to GitLab per MR, and none the second time
- Added a **GitLens** tab to ［設定］ (Settings). Commit messages, Git CodeLens, Inline Blame and the cursor line frame can each be switched. Only the frame is off by default
- Code in the MR preview now colors the cursor line and its line number, as in the text compare
- In GitLab lists (MR changed files, file history, branch graph), dragging a column edge sometimes did not follow the mouse. Fixed
- The screen tour and the help now explain commit messages

### 1.21.1 (December 2026)

- Images and links that point to another server's share (`\\server\share`) are no longer read in the preview. Opening a document never connects to another computer
- Comments, settings and recent files are no longer lost when two windows are open. Only what you changed is saved
- A damaged data file is now kept under another name instead of being removed, and you are told about it
- Replacing one side of a comparison now asks first if that side has unsaved changes. Overwriting a file changed elsewhere asks too
- Comments stay on their lines when you add or remove lines while editing
- In 3-way compare, changing how the files are compared now clears the conflict choices
- Right-click ［辞書に追加…］ (Add to dictionary) in the pop-out now opens the dictionary in the main window
- The comment box no longer closes when you click outside it while typing
- When the file selection screen cannot open a file, the screen now stays open
- Data received with Git is now limited to 2 GB (standard) or 8 GB (large), removing projects not used for the longest time first
- Access tokens saved for https are no longer sent to an http server
- The installer is now shown in English on English Windows
- Menu and toolbar names, and the words in the guide and its diagrams, now match the screen

### 1.21.0 (December 2026)

- Fixed enlarged diagrams shaking left and right and moving only a little at a time when scrolled sideways
- Click a Mermaid diagram to enlarge it. The ［拡大］ (Zoom in) button at the top right has been removed
- In redline view, seeing a diagram before the change moved from clicking the diagram to `Alt+B`

### 1.20.0 (December 2026)

- Added ［横いっぱい］ (Full width) at the top right of the preview. Turn it off to limit the text to a comfortable width. It also works in comparisons, the MR preview and the separate window
- In side-by-side view, scrolling an enlarged diagram sideways now moves the matching diagram on the other side too
- The zoom of the separate window is now independent of the main window. Previously the two were multiplied, so the percentage shown could differ from the real size

### 1.19.0 (December 2026)

- The diagram ［拡大］ (Zoom in) view now opens tall diagrams at the top, fitted to the width. The wheel moves up and down and `Ctrl` + wheel zooms (previously the wheel zoomed). Scroll bars and a ［幅に合わせる］ (Fit width) button were added
- In the ［拡大］ (Zoom in) view, participant names of long sequence diagrams stay at the top as you read down
- Enlarging the preview with `Ctrl` + wheel now enlarges Mermaid diagrams too, and keeps the place you were looking at
- The single preview, redline view and new-only view now use the full width of the window, including the MR preview and the separate window
- In split view of a single file, drag the divider between source and preview to resize them. Double-click to go back to halves; the width is remembered

### 1.18.5 (December 2026)

- Fixed the buttons at the top of a narrow left panel overlapping the ［検索］ (Find) label. When the panel is narrow, the folder and search tabs show icons only

### 1.18.4 (December 2026)

- In the MR changed file list, the prefetch marks now sit in their own column left of the file name, so file names stay aligned even on rows without a mark. The marks are now filled dots (●)
- Added an "MR prefetch" step to the screen tour

### 1.18.3 (December 2026)

- Fixed slow opening of prefetched files. Git was started every time a local file was read, which took seconds per file on PCs where starting Git is slow. One Git process is now kept running and reused
- In the MR changed file list, prefetched files now have a **green-rimmed circle** and the rest a **gray circle**. The count display was removed

### 1.18.2 (December 2026)

- MR prefetch now puts the file you select first. Prefetch goes in order from the first file; when you select a file it has not reached, that file is fetched first. Prefetch waits meanwhile and then resumes where it left off
- Files already fetched that way are skipped by the prefetch (no file is fetched twice)
- A prefetched file now shows its preview as soon as you select it
- Changing the extension or name filter now prefetches again in the new list order (files already fetched are not fetched again)
- After prefetching, the index of the Git store is rebuilt, so reading does not get slower as you view more MRs
- The "prefetch from the selected file" and "read the next 3 ahead" added in 1.18.1 were removed

### 1.18.1 (December 2026)

- When you select a file in an MR, the next 3 files below it are also read in the background, so pressing ↓ shows the preview right away
- When you select a file the prefetch has not reached yet, prefetching also starts from there at the same time
- Folder compare and folder search now read files with twice as many threads as "使用 Core" (Cores to use). With the default 4 that is 8, as fast as before 1.18.0
- When a folder compare takes 3 seconds or more, the breakdown (listing, content compare, counts, amount read) is written to the error log

### 1.18.0 (December 2026)

- When you select a GitLab merge request, the contents of its changed files are now **prefetched in the background, from the top of the list**. They are received in batches, so there are far fewer requests to GitLab and the preview shows at once. Progress appears at the bottom right, and ［中止］ (Stop) stops it. Turn it on or off with **［MR の先読み］ (MR prefetch)** in ［設定］ (Settings) → ［サーバーデータ］ (Server data)
- Added **［使用 Core］ (Cores to use)** to ［設定］ (Settings) → ［一般］ (General). It is how many folder compares, searches and MR prefetches run at once. The default is 4, and you can choose up to the number of cores in your PC
- In the MR preview shown as code, the number of unchanged lines kept around each change now follows "Diff コンテキストの行数" (Diff context lines) in ［設定］ (Settings) → ［比較］ (Compare). Before, it was always 3
- Fixed unchanged lines after a change not being collapsed when "Diff コンテキストの行数" (Diff context lines) is 0, in both the text compare and the MR preview
- Fixed the ∨ button next to ［比較］ (Compare) on the file selection screen, which was as wide as the ［比較］ button

### 1.17.0 (December 2026)

- **Several comments can be selected** in the comment list. `Ctrl`+click adds one, `Shift`+click selects a range, and ［全選択］ (All) or `Ctrl+A` selects them all
- Selected comments can be **marked resolved or open, or deleted, all at once**, and **only the selected ones can be exported or copied as Markdown**. `Delete` deletes them

### 1.16.1 (December 2026)

- The top right of the MR preview is now a **［差分のみ］ (Changes only) switch**. On shows only the changed parts, off shows the whole file. It works for the rendered preview as well as code
- Whether added text is underlined can now be chosen with **［追加した文字の下線］ (Underline added text)** in ［設定］ (Settings) → ［比較］ (Compare). When off, additions are shown with color and background only

### 1.16.0 (December 2026)

- Added **［新のみ］ (New only)** (`Ctrl+4`) to the preview diff. It shows only the new document, without deleted text
- In GitLab merge requests, **clicking a changed file shows its preview diff below the list**. `↑` `↓` move through the files and `Enter` opens the comparison. Markdown can switch between the rendered view and code; other files are shown as code, with ［差分のみ］ (Changes only) or the whole file. Drag the border to change the height. `Alt+↓` and similar keys and `Ctrl`+wheel work in the preview too. Binary files such as images are not fetched
- When opening a comparison of GitLab files such as a merge request, both versions are now received together. Git receives half as often, so it opens faster
- In edit mode, several lines or a box selection (`Alt`+drag) can be indented and unindented with `Tab` / `Shift+Tab`
- Fixed swapping left and right in edit mode marking the files as changed (*) even though nothing was edited
- The text compare, source view and MR code view now **color code by file extension**. Set it in ［設定］ (Settings) → ［コードの色分け］ (Code colors). More than 140 languages are supported, keywords are blue, and missing languages **can be added later** with a JSON file
- A single non-Markdown file now opens in the source view
- Files opened from the File Explorer right-click menu now open in a **new window** by default. You can go back to opening them as tabs in the current window in ［設定］ (Settings) → ［Windows 連携］ (Windows integration)

### 1.15.5 (December 2026)

- Added **［辞書］ (Dictionary)** to the writing check pane. You can see the dictionary any time and add, edit or remove pairs right there. You can also add from the right-click menu of selected text (［辞書に追加…］) or of a result (［辞書に登録…］)
- Added **↻ (Check again)** to the writing check pane
- Text in Mermaid diagrams (node names, arrow labels and so on) is now checked by the dictionary, glossary and spelling variants
- Fixed the side selector in the writing check and the comment list, where the text overlapped the chevron at the right

### 1.15.4 (December 2026)

- The glossary (CSV) now uses the same separators as the dictionary: only "," and tab. 「、」, 「／」, |, ;, → and similar can be part of a term. Write each form to avoid on its own line; rows that listed several forms in one cell, such as 「ログイン、ログオン」, need to be split into separate rows

### 1.15.3 (December 2026)

- In English, exported files are now in English too: headings and file names of the review comment Markdown, the review list CSV, the GitLab changed files CSV and the glossary template follow the display language
- Exported Markdown can be imported whichever language it was written in (Japanese or English)
- Comment categories (Issue, Question…), GitLab change types and review list statuses no longer show in Japanese in English. Categories you have not renamed follow the language when you switch it
- In English, a long file name in the compare header no longer pushes out the button, and labels in a narrow preview diff bar no longer wrap onto two lines
- The writing check dictionary now separates terms with "," (or a tab) instead of "→", so → and = can be part of a term, and a 3rd column can hold a note. Existing "wrong → right" lines are converted to "wrong,right" at startup

### 1.15.2 (December 2026)

- The whole app now uses Fluent 2 controls: check boxes, radio buttons, sliders and drop-downs no longer use the Windows default look, and read better in the dark theme
- Menu bar items now match the right-click menu in size and shape, with icons for check marks and arrows
- Text buttons get the Fluent 2 minimum width; dialog titles and backdrops are consistent

### 1.15.1 (December 2026)

- In English, the screen tour and guide samples (documents, GitLab history, search results) are now in English too
- The "N open" count in the comment list moved from the heading to next to the filter, so the heading is no longer cut off
- The English README and its diagrams are now in English
- Find in folder and folder compare now read several files at once, which is much faster on shared folders. [Stop] still stops right away
- Notifications now follow the Fluent 2 toast layout, with the body text easier to read
- The guide's Shortcuts page now uses two columns so descriptions no longer wrap every few words, and the FAQ cards no longer leave large gaps
- Fixed the overlapping table picture and the icons that broke lines on the guide's Comment page
- The Git picture in Settings → Server data now shows that file contents are fetched with Git too
- In the comment list, comments made from the preview are marked with a book icon instead of "P"

### 1.15.0 (December 2026)

- The screen can now be shown in **English**. Choose it in View → Language or Settings → General and menus, buttons, messages, the guide and the screen tour switch at once. By default the app follows the Windows language
- Added **language packs** for more languages. [Create template…] saves a sample JSON; translate it and load it with [Add language pack…]. Text without a translation is shown in English

### 1.14.4 (December 2026)

- Added **Create template** for the glossary. ［テンプレート作成…］ (Create template) in ［設定］ (Settings) → ［表記チェック］ (Writing check), or ［ツール］ (Tools) → ［用語集のテンプレート作成…］ (Create glossary template), saves a CSV with the headings and sample rows and uses it as the glossary right away
- Requests to GitLab are now sent one at a time by default instead of three. This is the lightest on the server. To make it faster, raise it to 3 with the slider in ［設定］ (Settings) → ［サーバーデータ］ (Server data)

### 1.14.3 (December 2026)

- When GitLab answers that it is busy (HTTP 429 or 503), the whole app now stops sending for the number of seconds GitLab asks for, then continues. The same applies when receiving with Git. If GitLab asks for more than a minute, the app tells you instead of waiting
- When GitLab is busy while receiving with Git, the app no longer switches to the API, so a busy server does not get even more requests
- Added "requests sent to GitLab at once" to ［設定］ (Settings) → ［サーバーデータ］ (Server data). Move the slider left or right to choose 1 to 3

### 1.14.2 (December 2026)

- GitLab branch lists, folders, file contents and the branch graph are now received with Git. It is faster than the API and lighter on the server. When Git is not available, the API is used as before
- The branch list is fetched all at once without paging, even with hundreds of branches. Once received, folders open without any request
- Up to 3 requests are now sent to GitLab at once across the whole app. Both sides of a comparison are read at the same time, so comparisons open faster
- Lists received with Git can now be read by several operations at once
- Removed the duplicate "loading" text at the top right of the GitLab screen. Progress and Stop are shown at the bottom
- Shortened the GitLab connection settings text

### 1.14.1 (December 2026)

- The toolbar buttons Open, Comment and Read-only now show their names, so you can tell them apart at a glance. On narrow windows they show icons only
- Notifications are split into a heading and a body, which makes saved file paths easier to read
- When comparing GitLab files, requests are now sent one at a time to reduce load on the server
- Fixed the close button overlapping settings while scrolling. The sentence length and comma limits are now indented under "Hard-to-read sentences"
- Removed the duplicate "Read-only" indicator from the status bar. Labels now use the full-width colon "："

### 1.14.0 (December 2026)

- The writing check now finds **mixed writing styles** (です・ます / だ・である) and **hard-to-read sentences** (long sentences, many commas, double negatives)
- Load your organization's **glossary (CSV)** to report wording other than the agreed terms. The dictionary also accepts "wrong[Tab]right" pasted from a table

### 1.13.0 (December 2026)

- Added **search in folder**. ［検索］ (Find) in the left pane (`Ctrl+Shift+F`) finds text in the md files of a folder and opens the place you click
- The writing check now also finds **broken links and images**, where the file or heading does not exist
- Added the **3-way compare**. It shows the original, mine and theirs side by side and colors who changed what. Choose a side for each conflict and save the merge result

### 1.12.0 (December 2026)

- Added the **writing check**. It finds inconsistent spellings, full-width letters and digits, half-width katakana, mixed punctuation and dictionary terms, and jumps to the text when clicked. You can also add them as comments in one go

### 1.11.0 (December 2026)

- In GitLab merge requests, the fetched comments can now be **read in one list**. Filter by unresolved, resolved or file, and export them as CSV. Click a file name to jump to that line in the comparison

### 1.10.0 (December 2026)

- Added the **review results table**. It collects the comments on this PC, or the review files in a folder, into one table that you can filter and export as CSV. Double-click a row to open the document

### 1.9.1 (December 2026)

- Lists opened from the menu bar or toolbar now stay open when you tick an item, so you can tick several in a row
- These lists now close when the pointer leaves them
- Fixed the compare button in ［左右個別指定］ (Per-side selection) being out of view until you scrolled when the history was long. It now also stays visible at the bottom in small windows

### 1.9.0 (December 2026)

- GitLab folder compare now uses Git to compare everything at once, including the files inside one-sided folders. There is no need to press ［ファイルを表示］ (Show files) and wait
- Folder compare now opens all folder levels from the start, and double-clicking a folder opens or closes it. To compare one folder only, right-click → ［このフォルダだけを比較］ (Compare only this folder)
- Folder compare now looks more like WinMerge. The result filters moved to ［表示］ (View) on the toolbar and menu, together with tree view, expanding subfolders and empty folders
- Folder and file icons in folder compare have a mark at the bottom left for identical, different and so on. The number of items is shown at the bottom
- Comparing local folders now also lists the files inside one-sided folders
- The CSV also includes files in closed folders
- The folder box is now a full-width address bar. For deep folders, the end of the path stays visible
- In ［左右個別指定］ (Per-side selection), added ［右へ］［左へ］ to copy the branch or the file to the other side, and ［すべて右へ］［すべて左へ］ to copy everything
- Narrowing to a folder or going back up no longer asks GitLab for the latest commit of each branch again

### 1.8.1 (December 2026)

- Fixed Git being skipped with "ファイルが多すぎる" (Too many files) in repositories with more than 300,000 files and folders. Git is now used for folder compare, merge requests, one-sided folders and file lists alike
- Opening a folder with more than 100 items also uses Git
- Merge requests that copy or delete whole folders open much faster. Even 100,000 files take only a few requests to GitLab
- Git is now also used for merge requests with more than 500 changed files, and for ［サブフォルダも検索］ (Include subfolders) in ［左右個別指定］
- The changed-file list scrolls to the end even with 100,000 files
- Fixed an error when pressing ［ファイルを表示］ (Show files) on a folder with about 100,000 files in folder compare
- When Git cannot be used, the reason now appears first in the progress display

### 1.8.0 (December 2026)

- Comparing large GitLab folders is faster. Git fetches only the list of file names, so even 50,000 files take a few requests. Changes of 10,000 files or more are listed in full
- The changed files of merge requests over GitLab's diff limit are found the same way
- On the first start, the app suggests downloading Git if it is not installed. The app still works without Git
- Added ［サーバーデータ］ (Server data) to ［設定］ (Settings). Data fetched from GitLab and kept on your PC can be deleted at any time

### 1.7.0 (December 2026)

- Stopped WebView2, a Windows component, from fetching your account name and photo from a Microsoft server while the app is running
- A GitLab project can be chosen from ［一覧］ (List)
- In ［左右個別指定］ (Per-side selection) of GitLab, each side has its own ［基準］ (Base) branch. If the file does not exist in the chosen branch, a message says so
- In the branch graph, each feature branch has its own color, and all colors are softer
- Folder compare is faster. Comparing 50,000 local files takes about half the time, with progress and ［中止］ (Stop). In GitLab, folders with the same contents are not fetched again
- When opening a GitLab project, the file list appears without waiting for the branch list. Any GitLab fetch can be canceled at once
- Fixed `F5` doing nothing in the GitLab view. It now fetches again, the same as ［更新］ (Refresh)
- Notifications appear at the bottom right with a close button, and confirmation dialogs are easier to read
- Fixed disabled blue buttons looking clickable
- The screen tour has chapter buttons to jump to the part you want
- Added "このブランチのみ" (This branch only) to the file history and ［左右個別指定］ (Per-side selection) of GitLab, to leave out the changes made on main even after merging main into the branch. It is on by default; clear it to see the whole history as before
- In ［左右個別指定］ (Per-side selection) of GitLab, the button for choosing a folder is easier to find, and ［選択］ (Select) in the list picks a folder without opening it
- In ［左右個別指定］ (Per-side selection) of GitLab, you can choose a branch and a folder on each side and compare the folders, even when the two folders are different
- After choosing a merge request, click its title to open the merge request page of GitLab in the browser
- Fixed the selection being invisible on changed lines in the text compare
- For merge requests over GitLab's diff limit, GitLab is no longer asked to compute the diff; changed folders are checked from the start, so large merge requests open faster
- Files in the changed-file list of a merge request have icons, and the status (added, deleted, renamed) is shown in color
- Toolbar buttons are now icons only, and the lock button switches edit mode. Hover over a button to see its name
- Fixed side panes and GitLab sections overlapping in a narrow window. Panes fold away automatically and appear on top only when you click their button
- Lists of changed files and folders for merge requests you have opened are saved on your PC, so they open at once next time without asking GitLab. Damaged entries are fetched again automatically, and the cache can be cleared in ［設定］ (Settings) → ［一般］ (General)
- The notice for merge requests over GitLab's diff limit now makes clear that the limit can be the number of lines or the size, not only the number of files
- When choosing a merge request with many changes, the previous one no longer stays on screen until loading finishes. It is selected at once and the right side shows that it is loading
- Fixed the whole text in a Mermaid box (such as a note) turning red when a line was added; only the changed characters are marked. In the redline view, removed characters are also shown in the diagram with a strike-through
- A comparison that includes a non-Markdown file opens with the preview diff at the bottom closed. Open it with the button or `Ctrl+J`
- The difference in a comparison can be exported as a patch (the same format as `git diff`), for any file type including Shift_JIS files. In a local folder comparison, the differences of the shown files can be exported together as one patch
- Added beta features to ［設定］ (Settings) → ［patch］: rename detection, binary contents and line-ending-only differences. They are off by default
- Added "選択中のブランチのみ" (Selected branch only) to the branch graph, to show only the commits in the current branch
- Column widths in folder compare and in the commit lists of ［左右個別指定］ (Per-side selection) can also be changed by dragging the right edge of a column header
- The merge request list shows the number of comments on each MR. The count comes with the list, so no extra requests are made
- In a merge request's changed-file list, drag the right edge of a column header to change the column width

### 1.6.1 (December 2026)

- Fixed GitLab requests sometimes stalling for 1–2 minutes. Connections left idle are replaced, and a dropped connection is retried once
- The proxy that worked is remembered and used right away from the next start, so the first request after starting is no longer slow
- Slow or failed GitLab requests now record in the error log where the time was spent

### 1.6.0 (December 2026)

- In GitLab merge requests, ［コメント取得］ (Get comments) reads the MR's comments. Comments on diff lines are attached to those lines in the comparison and listed with a GitLab badge. Replies become the response and resolved threads are marked done. Nothing is sent to GitLab
- The changed-file list shows the number of comments per file. Comments not on a line can be read under "MR 全体へのコメント" (Comments on the whole MR)

### 1.5.0 (December 2026)

- Tabs can be reordered by dragging. You can also right-click a tab and choose ［左へ移動］ (Move left) or ［右へ移動］ (Move right)
- GitLab fetch progress is now shown in the status bar at the bottom, so the merge request list no longer shifts down each time you select one

### 1.4.0 (December 2026)

- Folder compare shows folders as headings with their contents indented. Collapse and expand with ▾/▸
- In folder compare, double-clicking a folder goes inside it in the same tab, and ［親フォルダ］ (Parent folder) or Backspace goes back. Local folders go up to the root folder, GitLab to the top of the repository
- The results to show in folder compare (Different / Left only / Right only / Identical) are now checkboxes
- GitLab's branch graph and file history are now sorted newest first. Fixed times within a day sometimes appearing in reverse order
- Removed ［このファイル］ (This file) and ［すべて］ (All) from the branch graph; it always shows all branches
- Reworded the UI: フォルダー → フォルダ, 相違 → 差異 (Different), このファイル → 選択中のファイル (Selected file), and shorter names such as ファイル比較 (Compare files), 左右個別指定 (Choose each side) and 接続確認 (Test connection)
- The English user guide (README.en.md) is now included in the installer
- Released under the MIT License

### 1.3.0 (December 2026)

- Added ［このファイル］ (This file) to GitLab's ［ブランチの流れ］ (Branch graph). It shows only the commits that changed the chosen file, from all branches, as a graph
- The current branch can be placed as the leftmost line of the branch graph
- Column widths in the history and branch graph can be changed by dragging the right edge of a header
- The history and branch graph can be filtered by date, author and content
- Fixed: in Choose each side, branches and files from the previous project remained after opening another project
- In Choose each side, changing a branch now empties the file and commit on that side. The file list opens at the top folder
- Folder icons in the GitLab screen and folder compare are now yellow, like the folder tree
- Faster GitLab folder compare. Only folders whose contents changed are read, and folders whose files are all identical are shown as one row without being opened
- Added ［ファイルを表示］ (Show files) for one-sided folders in GitLab folder compare. Files are fetched only when clicked and added to the list
- Folder compare lists can be exported to CSV
- Added "Choose each side" and "Folder compare" to the first-run tour
- Fixed: when showing a file's history again in GitLab, the previous file's history could remain

### 1.2.1 (December 2026)

- Fixed: clicking ［開く］ (Open) in GitLab could keep loading forever. On GitLab servers that return the same list for the next page, the app now fetches again using page numbers
- Fetching no longer runs forever or shows duplicate items when GitLab keeps returning the same page
- Clicking ［開く］ in Choose each side no longer fetches the unused merge request list

### 1.2.0 (December 2026)

- Added a ［更新］ (Refresh) button to the GitLab screen. Click it to fetch again after new commits land on a branch
- Fewer and faster requests to GitLab. Connections are reused and lists are paged through once each in a lighter way
- In Choose each side, files are now chosen by browsing folders. The list for the whole branch is fetched only when ［サブフォルダも探す］ (Search subfolders too) is clicked
- For merge requests with more than 1,000 changes, only folders whose contents changed are read to find every file
- ［中止］ (Stop) now works at once. A cancelled fetch no longer starts running in the background when another fetch begins
- Reworded the term 版 (version) to コミット (commit) and similar
- GitLab requests that take 3 seconds or more are now recorded in the error log

### 1.1.0 (December 2026)

- In split view of a single file, the source and preview now scroll together. The pop-out follows the source position too
- The start screen is laid out to fit the window without scrolling
- How to use (F1) now explains with short sentences and pictures
- Shorter descriptions in Settings, and picture cards for options that choose a look
- More fonts, chosen from lists with samples. Default fonts are Meiryo UI, Cascadia Mono and メイリオ
- The recent paths list shows the file name in large type with the folder below
- Added a bookmark button and list, and the cursor lines on both sides now line up
- GitLab: no limit on the number of files, a progress bar, comparing with each side chosen separately, folder compare, and author and dates for merge requests
- Mermaid diagram compare marks only the changed characters, and adds the before-change view and a zoom viewer
- The default theme is now light, and the gaps between tabs are gone
- ［コピー］ (Copy) and ［すべて選択］ (Select all) in the Edit menu now work in source and preview views too

### 1.0.0 (December 6, 2026)

- First release
