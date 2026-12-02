# FollowUp – instructions for the implementing agent

FollowUp is a Kanban task tool on the technical setup of SteeringBoard and NoNotes: no server, no installation, one local HTML
page, **one board per SQLite file**, plain HTML/CSS/JS, offline. `docs/ARCHITECTURE.md` and `docs/BACKEND.md` describe the
product as built (`docs/PLUGINS.md`: plugins and themes; `docs/AGENTS.md`: agents); `docs/plan/README.md` says where it stands, what comes next and which decisions were taken.

## Hard rules

1. Never modify anything under `vendor/nonotes/` (git submodule, pinned to a NoNotes release tag). Adapted copies live in this
   repository and are listed in `tools/SYNC.md`.
2. No frameworks, no bundlers, no transpilers, no runtime dependencies besides `sql.js` (from the submodule). The Markdown engine
   and editor come from the MIT package `nonotes-editor` (devDependency on a tag, `npm install`); the build copies its files, so
   it is no runtime dependency. Never copy or modify its files; use its globals (`NoNotesEditor`, `NoNotesTasks` …). Browser files are
   IIFEs with one `FollowUp…` global each; Node tooling is CommonJS `.cjs`.
3. Every user-visible string goes through `t()`/`tn()`/`N_()` or static markup (`translateDom`); German (Switzerland, `ss` not
   `ß`) is the source; translate new strings in `lang/en.js` in the same change.
4. The UI talks only to the backend (`FollowUpBackend` contract) and the shell. SQL only in `packages/data/db.js`.
   IndexedDB/File System Access only in `packages/store-local/`.
5. Markdown is rendered only by the package (`NoNotesEditor`/`NoNotesMarkdown`); never `innerHTML` with user data; no inline scripts or event attributes in `index.html`.
6. Data safety first: nothing that cannot be opened replaces the open board; the file is compared before every write; a
   replaced board leaves a backup.
7. Tests run against the built `dist/FollowUp` via `file://`. `npm test` must be green before a change is finished. A new
   backend method or error code needs its line in `docs/BACKEND.md` (the contract test checks it).
8. Do not invent scope. If the plan is silent, choose the smallest sensible option and log it in `docs/plan/README.md`
   (section «Decisions»). No model or tool names in commits.
9. A change to the tables raises `SCHEMA` in `packages/data/db.js` with a step in `upgrade()` and a test that opens a file of the
   older schema. Cards live only in lanes (plain columns and sub-statuses); a split column holds none itself and carries no
   contract.
10. Agents never get around the rules of the board. What an agent may not do is refused in `packages/data/db.js` (`isAgent`,
    `humansOnly`), not in the tool catalog; a function that moves cards between lanes or changes contracts, limits or structure
    needs that check and a test with the agent backend. Tool names, descriptions and error texts for agents are English.
11. Colours are identifiers in the data and tokens in the stylesheet: no colour values in `board-view.js` or the dialogs. A new
    card colour, accent or theme must pass the contrast tests in `test/core.cjs`; a theme never loads anything from the network.

## Commands

```bash
git submodule update --init
npm install                                    # nonotes-editor (copied by the build) and Playwright (tests)
npm run build                                  # dist/FollowUp
npm test                                       # build + test/core.cjs + test/app.cjs
npm run package                                # dist/FollowUp-v<version>.zip, what the release workflow builds (no tests there)
FOLLOWUP_TEST_ONLY=Struktur node test/app.cjs  # one section while developing (after a build)
FOLLOWUP_CHROMIUM=/path/to/chrome npm test     # use a preinstalled Chromium (in the cloud environment: /opt/pw-browsers/chromium)
```
