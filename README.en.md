<div align="center">

<img src="src-tauri/icons/app-icon.svg" width="96" alt="EasyMarkdownReview icon">

# EasyMarkdownReview

**A Windows app to compare Markdown documents as they look, and leave review comments on them**

[![Latest release](https://img.shields.io/github/v/release/nikeall8gi/EasyMarkdownReview?color=0078D4)](https://github.com/nikeall8gi/EasyMarkdownReview/releases/latest)
[![License](https://img.shields.io/github/license/nikeall8gi/EasyMarkdownReview)](LICENSE)
![Windows 10 / 11](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?logo=windows&logoColor=white)
![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![Svelte 5](https://img.shields.io/badge/Svelte-5-FF3E00?logo=svelte&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-000000?logo=rust&logoColor=white)
[![Built with Claude Code](https://img.shields.io/badge/Built%20with-Claude%20Code-D97757?logo=anthropic&logoColor=white)](#use-of-ai)

[**Download**](https://github.com/nikeall8gi/EasyMarkdownReview/releases/latest) · [User guide](release/README.en.md) · [Changelog](release/README.en.md#18-changelog) · [Security](SECURITY.md)

**English** | [日本語](README.md)

<img src="docs/images/en/screenshot-compare.png" width="880" alt="The compare screen with the text diff, the rendered preview diff and the comment list">

</div>

> [!NOTE]
> The app's screens are available **in Japanese and English**. Switch with View → Language, or Settings → General (it follows Windows by default). Other languages can be added with a JSON language pack.

## Features

| | |
| --- | --- |
| 👀 **See changes as rendered** | Changed text is shown in red and underlined, removed text struck through. Mermaid diagrams mark only the shapes, arrows and words that changed |
| 💬 **Comment in place** | Right-click to record findings and questions. Export the list as Markdown and paste it into Git, a wiki or a ticket |
| ⌨️ **WinMerge-style keys** | `Alt`+`↓` / `Alt`+`↑` jump to the next / previous change. Folder compare lists differences at a glance |
| 🦊 **GitLab integration** | Compare commits and merge requests without cloning. Pick commits from a branch graph |
| 🔒 **Nothing leaves your PC** | Opened documents are never sent out. The only network access is to the GitLab server you approve |
| 🌐 **Japanese and English** | Switch the whole screen live. Exported files (review Markdown, CSVs, glossary template) follow the language, and imports read either language. Add other languages with a JSON language pack |
| 🪶 **Lightweight** | Runs smoothly on an 8 GB office laptop. Diffs 10,000-line documents line by line |

<p align="center">
  <img src="docs/images/en/screenshot-gitlab.png" width="720" alt="GitLab file history with the branch graph">
  <br><sub>Pick the commits to compare from the GitLab branch graph</sub>
</p>

## Download

Get one of these from the [releases page](https://github.com/nikeall8gi/EasyMarkdownReview/releases/latest).

| File | Use |
| --- | --- |
| `EasyMarkdownReview_x.y.z_x64-setup.exe` | Installer. Installs for the current user only, no admin rights needed |
| `easy-markdown-review.exe` | Portable executable, no installation |

The app is not code-signed, so Windows may show "Windows protected your PC". Click "More info" → "Run anyway".

**Requirements:** Windows 10 (1809 or later) / Windows 11 x64, and the Microsoft Edge WebView2 Runtime (included in Windows 11 and recent Windows 10).

## Getting started

1. In File Explorer, right-click the old file → **左側として選択** (Select as left), then right-click the new file → **比較** (Compare). The File Explorer menu is in Japanese
2. Right-click a passage → **Add comment**, or press `Ctrl+M`
3. Click **Export as Markdown** in the right pane

On first launch, Help → Screen tour walks you through the screen.

## What it can do

- **Text compare** with the same keys as WinMerge, plus a **rendered preview diff** side by side, as a redline, or new only (`Ctrl+2` / `Ctrl+3` / `Ctrl+4`). ［横いっぱい］ (Full width) switches the text between the full width and a narrower, easier-to-read width
- **Mermaid diagrams**: v12 is bundled, diagrams written for v10 and v11 also render, and common syntax mistakes are fixed automatically before drawing. The file itself is never changed. Click a diagram to enlarge it, and press `Alt+B` in redline view to see it before the change. Side by side, scrolling an enlarged diagram sideways moves the same diagram on the other side
- **Single-file preview** with source and preview side by side; drag the divider to change their widths (double-click for halves)
- **Folder compare** with filters by extension and name, and CSV export
- **Review comments** with categories, authors and status. Re-import an exported list to carry findings over to the next version
- **GitLab** (self-managed 15.7 or later): file history, branch graph, merge requests, folder compare between commits, and comparing different branches and files on each side. Commit messages in a column of the MR list, above changed blocks (on the left, the commit before the change; both sides appear together) and at the cursor line, switched in the GitLens settings tab (with Git). Choosing an MR prefetches them, with a green dot when ready. Requests are sent one at a time, to keep the load on your server low
- Character encodings are detected automatically (UTF-8, UTF-8 BOM, Shift_JIS, UTF-16) and kept when saving
- Fluent 2 design throughout (buttons, inputs, check boxes, radio buttons, sliders, drop-downs, menus, notifications and dialogs share one set of controls), in light and dark themes

## Privacy and security

**Opened documents are never sent outside the app.** This is enforced by design and checked by tests.

- The Rust side includes no HTTP library. There are no auto-updates, telemetry or crash reports
- GitLab is accessed through Windows WinHTTP from a single file. You approve the server before the first request. Only GET requests are sent (except the login), and redirects are not followed
- The WebView only talks to the app itself (CSP). `fetch`, `XMLHttpRequest`, `WebSocket` and similar APIs are blocked, and external images in Markdown are not loaded
- Links open in your browser only after you confirm in a native dialog

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Building

Tools are managed with [mise](https://mise.jdx.dev/) (`mise.toml`).

```powershell
mise install                      # Rust and pnpm (Node.js)
mise exec -- pnpm install         # dependencies
mise exec -- pnpm tauri dev       # run in development
mise exec -- pnpm build:release   # build the exe and the installer (NSIS)
mise exec -- pnpm test            # frontend tests (Vitest)
mise exec -- pnpm test:rust       # Rust tests, including the no-network checks
```

`pnpm build:release` remaps source paths so the exe does not contain your Windows user name.

## Use of AI

This app is developed with AI, mainly Anthropic's **Claude Code**. Much of the code, tests and documentation was written by AI. The author decides what to build and checks the result with the tests and the real app before publishing.

- Commits marked `Co-Authored-By: Claude` were made together with Claude Code
- The app itself does not use AI, and never sends your documents or comments to any AI service
- The working rules given to AI assistants live in `.github/` (for GitHub Copilot)

## License

[MIT License](LICENSE)
