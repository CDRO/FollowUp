# Plan

## Where the product stands

**v0.1.0 «Fundament»** (2026-12-01): a board per SQLite file; columns (create, edit, order, delete), cards (create, edit, drag,
keyboard), WIP limits (warn or enforce), saving to the file with comparison before every write, backups, taking over the
structure of another board with a mapping of the existing columns; German and English; tests without and with a browser.

**v0.2.0** (2026-12-01): a column can be split into two sub-statuses («Doing» into «In Progress» and «Ready»), drawn under one
head with a dashed vertical line between them, each with its own WIP limit or none (schema 2, files of schema 1 are upgraded on
opening); the release process: `tools/package.cjs` and the workflow «Paketieren» build `FollowUp-<version>.zip` and the GitHub
release on a tag `v*` or by hand, without tests.

## Next packages (from the project description, in the proposed order)

| Package | Content |
| --- | --- |
| K1 Card content | Checklists on a card; Markdown description with the editor from the package `nonotes-editor` (devDependency on a tag, copied by the build, as in SteeringBoard). |
| K2 Transition contracts | Conditions a card must meet to enter a column (e.g. checklist done, description present); part of the structure, taken over with it. |
| K3 Builder tools | Help for building one's own Kanban: shipped structures/templates, a guided start. |
| K4 Project management | Due dates, people, swimlanes, search and filters, journal of changes, printing and export. |
| OPS | Tests in CI (the release workflow runs none, by the owner's wish); release notes per version as in SteeringBoard; the i18n tool of the core (`tools/i18n.cjs`) once there are more languages. |

## Decisions

Answers of the owner (2026-12-01):

- **D1** Build like SteeringBoard: NoNotes as a submodule, same package structure, no frameworks.
- **D2** Delivery is a folder (`index.html` plus `js/`, `css/`), not one self-contained file.
- **D3** v0.1.0 is the foundation only; checklists, Markdown, contracts and builder tools follow as packages.
- **D4** Taking over a structure **replaces** the columns; every existing column is mapped to a new one, no import without a
  complete mapping; boards without columns take over without a mapping.
- **D5** The submodule is pinned to NoNotes **v4.8.0** (the newest tag), not to the v4.0.0 that SteeringBoard pins.

Chosen where the request was silent (smallest sensible option):

- **D6** The page has exactly one board open. Another board is another file; «Neues Board…» and «Board-Datei öffnen…» replace
  the open one (its file stays; a board that lives only in the browser asks first and leaves a backup). No «Bereiche».
- **D7** WIP limits: per board «hinweisen» (default) or «durchsetzen». The mode belongs to the structure and is taken over with
  it. Taking over a structure and deleting a column never fail on a limit; the overfull column is shown.
- **D8** The mapping asks for every existing column, also empty ones, preselected by equal name, else same position.
- **D9** The structure carries the name of its board only as origin (`structure_from`); the target keeps its own name.
- **D10** A column can be marked as «Erledigt-Spalte» (`is_done`); nothing depends on it yet (K4 will).
- **D11** Languages: German (source) and English. The core's other packs are not loaded, so the page is never half translated.
- **D12** No three-way merge on a conflict with the file (SteeringBoard has one): the user chooses a version, the other stays as
  a backup. Two tabs: the version saved last wins.
- **D13** `nonotes-editor` is not a dependency yet; it comes with K1.
- **D14** The other board's file is read through a plain file input, so taking over a structure works in every browser.

Answers and choices of v0.2.0:

- **D15** (owner) The release process is the one of SteeringBoard without the tests: a ZIP one can unpack.
- **D16** (owner) A split column is two columns shown under one column, separated by a dashed vertical line; each can have a WIP
  limit or not.
- **D17** Exactly two sub-statuses, one level deep. Stored as rows of `columns` with `parent_id`, so everything that works on a
  column (cards, limits, mapping) works on a sub-status.
- **D18** The limit of the split column itself stays and counts both sub-statuses together; moving a card between its two
  sub-statuses is never refused by it.
- **D19** Splitting puts the column's cards into the left sub-status; removing the split puts the cards of both back into the
  column (left first). A single sub-status cannot be deleted. «Erledigt-Spalte» is a property of the column, not of a sub-status.
- **D20** Taking over a structure maps lanes (plain columns and sub-statuses) to lanes; a sub-status is named «Spalte › Unterstatus».
- **D21** (owner, corrected 2026-12-01) The ZIP has the files at its root, without a folder `FollowUp` around them, as
  SteeringBoard's does. The ZIP is written by `tools/package.cjs` itself, so `npm run package` gives the same file on every system without a `zip` program.
- **D22** The workflow only runs on a tag `v*` or by hand, not on every push; release notes come from the commits.

## Not verified by tests

The workflow «Paketieren» has not run on GitHub yet (it needs to be on the default branch for a manual start, or a tag); its
script `tools/package.cjs` is run and the ZIP unpacked and compared locally.


Reconnecting a remembered file after a restart (the browser's permission prompt for a real file handle) cannot be automated; the
tests replace the File System Access API with in-memory files, whose handles the page keeps for the session only.
