# Test samples

**English** | [日本語](README.md)

Markdown files for trying out and testing EasyMarkdownReview. The documents themselves are written in Japanese.

| File | Contents | How to open |
| --- | --- | --- |
| [diagrams.md](diagrams.md) | The main Mermaid diagrams (sequence, block, UML, flowchart, and stand-ins for communication and timing diagrams) | Drag and drop to preview |
| [mermaid-v10-v11.md](mermaid-v10-v11.md) | 26 diagrams written for Mermaid v10 and v11 (init directives, frontmatter, new shape syntax, -beta diagrams and more) | Drag and drop to preview |
| [mermaid-autofix.md](mermaid-autofix.md) | Mermaid diagrams with mistakes (to check automatic fixes) | Drag and drop to preview |
| [security.md](security.md) | A document with external images, external links and scripts (to check that no network access happens) | Drag and drop to preview |
| [compare/old](compare/old) ⇔ [compare/new](compare/new) | Old and new versions for comparing (file compare and folder compare) | Choose the two and compare |
| [large/old](large/old) ⇔ [large/new](large/new) | A specification of **about 10,000 lines** (with tables, code and 92 Mermaid diagrams). The new version has about 300 changes: wording, added and removed paragraphs, changed tables and diagrams, and added and removed sections | Set left and right with `Ctrl+O` and compare |
| [design/old](design/old) ⇔ [design/new](design/new) | A detailed design document of **about 10,000 lines with 167 Mermaid diagrams** (for a fictional enterprise system). It covers **26 kinds** of diagrams: every UML diagram (use case, class, object, package, component, deployment, composite structure, profile, activity, state machine, sequence, communication, interaction overview, timing) plus C4, ER, requirement, Gantt, Git graph, kanban, sankey, XY, radar, treemap and more. The new version has partial changes to wording, tables, diagrams (about 50), code, and added and removed sections | Set left and right with `Ctrl+O` and compare |
| [mermaid-text-diff/old](mermaid-text-diff/old) ⇔ [mermaid-text-diff/new](mermaid-text-diff/new) | Diagrams where **only part of the text inside was changed** (flowchart, multi-line text, sequence, class, state, ER, Gantt, mind map), plus unchanged diagrams and a diagram with added shapes. Checks that only the changed characters are marked | Set left and right with `Ctrl+O` and compare |

For folder compare, choose `compare\old` and `compare\new`.

The large sample can be regenerated with `node scripts/gen-large-sample.ts` (same content as the test [tests/large-doc.test.ts](../tests/large-doc.test.ts)).

The design sample can be regenerated with `node scripts/gen-design-sample.ts` (same content as the test [tests/design-doc.test.ts](../tests/design-doc.test.ts)).
