# Corelith navigation — canvas

The exported Corelith navigation design project: 236 boards across 14 sections, laid
out at their original canvas positions. This is reference material for the app's
navigation and settings, not production code.

## View it

```sh
pnpm docs:serve
```

Then open <http://127.0.0.1:4321/design/navigation-canvas/>.

The canvas needs an http origin — opening `index.html` from disk leaves the boards
blank because they fetch their runtime and assets relatively.

Drag to pan, ⌘/Ctrl + scroll to zoom, `F` to fit a section, `0` for actual size. Each
board's ↗ link opens it on its own.

## Layout

```
docs/design/navigation-canvas/
  index.html      canvas viewer
  viewer.js       pan, zoom, lazy board loading
  viewer.css
  project/        the export, unmodified
    canvas.json   board positions, section pages, canvas notes
    *.dc.html     one file per board (dark variants are separate files)
    _runtime/     React, ReactDOM and the .dc.html runtime
    ds/           design-system tokens and component CSS
    *.css         theme, nav, bar, settings, setup, sync, redesign
    assets/       uploaded images
    README.md     the export's own file-by-file listing
  ```

Boards are flat because they reference `./assets/`, `./ds/` and `./_runtime/`
relatively; the export's README lists them by section.

## Sections

| Section | Boards |
| --- | --- |
| Navigation | 71 |
| Settings | 20 |
| App bar | 12 |
| Offline and sync | 15 |
| Guided setup | 37 |
| Redesign plan | 4 |
| Nothing left behind | 3 |
| The tree | 2 |
| Recipes by context | 16 |
| Context | 9 |
| Work, Plans and apps, Vane | 10 |
| States | 10 |
| Build map | 1 |
| Sidebar by role | 26 |

## Work map

Boards are also grouped by the build phases in `BM-map.dc.html` (see `WORK.md`
and `work-map.json`). The viewer has a "Work phases" toggle that lists, per phase,
the boards to consult and the "done when" criterion. Each phase has an index
folder under `project/work/phase-N-*/` listing its boards.

## Source of truth for the sidebar

The sidebar is specified across four boards, and everything else follows them:

- **Redesign plan** — `project/PL-brief.dc.html`, `PL-law`, `PL-sections`, `PL-tests`
- **Nothing left behind** — `project/LG-registry.dc.html`, `LG-rest`, `LG-management`
- **The tree** — `project/TR-slots.dc.html`, `TR-destinations`
- **Build map** — `project/BM-map.dc.html`

`Registry.dc.html`, `Matrix.dc.html` and `Mgmt-Map.dc.html` carry the destination
registry those four rest on. Role sidebars (`SB-*`, `RS-*`, `SN-*`, `MG-*`) are
applications of them, not new sources.

## Provenance

Exported from the Claude design canvas ("Corelith navigation") on 1 December 2026.
The export leaves out hidden files and editor state; script-built `/_blob/` image
references are not rewritten and do not load.
