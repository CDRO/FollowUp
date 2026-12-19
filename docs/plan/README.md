# Plan

## Where the product stands

**v0.1.0 «Fundament»** (2026-12-01): a board per SQLite file; columns (create, edit, order, delete), cards (create, edit, drag,
keyboard), WIP limits (warn or enforce), saving to the file with comparison before every write, backups, taking over the
structure of another board with a mapping of the existing columns; German and English; tests without and with a browser.

**v0.2.0** (2026-12-01): a column can be split into two sub-statuses («Doing» into «In Progress» and «Ready»), drawn under one
head with a dashed vertical line between them, each with its own WIP limit or none (schema 2, files of schema 1 are upgraded on
opening); the release process: `tools/package.cjs` and the workflow «Paketieren» build `FollowUp-<version>.zip` and the GitHub
release on a tag `v*` or by hand, without tests.

**v0.3.0** (2026-12-01): the card description is Markdown in the editor of the package `nonotes-editor`, with the checklist as
tasks in the text and its progress on the card; transition contracts per lane (rules FollowUp checks, items the person confirms),
enforced on moving (schema 3); builder tools: five shipped structures, the board check, the structure without cards as a file;
the split column redrawn (straight divider, calmer sub-heads).

**v0.4.0** (2026-12-01): due dates and people on cards, swimlanes (the board as a grid), search and filters, the history of
the board and of each card, printing and export as Markdown and CSV (schema 4).

**v0.5.0** (2026-12-01): AI agents – the tool catalog (16 tools), WebMCP in the page for the browser's agent, the local MCP
program `agent/followup-mcp.cjs` on the board file; contracts, limits and structure are enforced for agents in the data layer.

**v0.6.0** (2026-12-02): priorities (four fixed levels), blocked with a reason, card age; rules and limits per swimlane (classes
of service, each rule from a chosen column), limit per person, swimlanes that can be switched off; colours (board accent, column,
swimlane, sixteen card colours, colouring by swimlane, priority or person); light/dark/system; the plugin host with the plugin
«Themes» (24 themes, 48 since v0.7.0); schema 5.

**v0.7.0** (2026-12-02): tags – keywords of the board with a colour, any number per card; in the card dialog, on the card, in
filter, search, export, history and the agent tools (`create_tag`); 24 more themes (48); schema 6.

**v0.7.1** (2026-12-02): themes reworked after the owner's review (Kosmos, Polarnacht, Terminal, Computer, Marmor, Cyberpunk,
Synthwave) and four new ones (Sonnensystem, Unterwasser, Meeresgrund, Outrun): 52 themes; publishing on GitHub Pages.

**v0.7.2** (2026-12-02): Tiefsee and Mondschein reworked after the second round of the review.

**v0.8.0** (2026-12-02): plugin dependencies (`requires`), plugin settings and storage, soft theme transition; the plugin
«Theme-Wechsler» (rotates themes at an interval).

**v0.9.0** (2026-12-02): several boards side by side (switcher at the board name, one board per tab via `#b=…`, manage and
remove), the menu bar («Board ▾», «Datei ▾», «Ansicht ▾», «?») instead of one long menu.

**v0.9.1** (2026-12-02): connection stability after NoNotes and SteeringBoard (time limits, silent retries, working in the
browser copy, automatic reconnect, rolling backup, hold on mass loss), Alt+1…9 for boards, and the fix for a new board that
took over the content of the open one.

**v0.10.0** (2026-12-02): the backlog column per board with start and finish of every card; comments once a card has left the
backlog; logging work with time and estimates as in GitLab (`/protocol`, `/spend`, `/estimate`), each switchable per board;
splitting a card in 2 or N; reminders of due cards per browser; key figures prepared (`docs/plan/metrics.md`); schema 7.

**v0.11.0** (2026-12-02): «Das bin ich» in the board settings – pick which person of the board you are (per
browser and board); reminders from that board then come only for your cards and cards without a person (D93).

**v0.12.0** (2026-12-07): CSV import with preview and sample (D94); Shift+Enter opens a new card, Tab/Shift+Tab from the
add field to the cards (D95).

**v0.13.0** (2026-12-10): card keys «prefix-number» with links that open the card (D96); embedding as a library with
`FollowUpEmbed.mount`, hooks for card content, column head, opening and colours, and the checked-in `embed/` (D97, `docs/EMBED.md`).

**v0.13.1** (2026-12-10): the menu of a sub-status is no longer cut off by its split column (column menus are placed fixed at
their button inside the window).

**v0.13.2** (2026-12-10): «Link kopieren» in the card dialog says when the browser does not allow copying and then shows the
link.

**v0.14.0** (2026-12-11): a refused move (contract, WIP limit of column, swimlane or person) shows a non-blocking message at
the bottom left with a bar for the time left; hovering keeps it until × or Esc. Plugins get `card:move-refused`, the board
element fires `followup:move-refused` (cancelable), the library takes `onMoveRefused` (D98). The theme switcher 1.2.0 from
Cockpit with back, pause and next above the status bar (D99).

**v0.15.0** (2026-12-14): contracts count along the way – moving forward, a card meets the contracts of every lane up to the
target, including skipped ones, confirmed per lane in one dialog; moving back only the target's. A column can be an exit
(«Ausstieg», for example «Abgebrochen») that asks only for its own contract (schema 8, D100).

**v0.16.0** (2026-12-16): themes can move (`motion`: pan, ripple, elements, depth; `packages/ui/motion.js`), switched on or off
under «Darstellung» per browser and off at first when the system asks for reduced motion; thirteen themes move with the values
from the owner's review, Synthwave with a sports car from behind, the Tiefsee hills without a seam (D101). The theme switcher
1.3.0 has all buttons at the bottom right, as in Cockpit (D102).

**v0.17.0** (2026-12-18): «Darstellung › Bewegung anpassen…» lets users adjust each moving theme's values per browser, with a
live preview and «Standard»; the reviewed values are the defaults (D103). Graphit moves with Kupfer's wave (each wave in a random
direction), Sonnensystem with all planets on their orbits and a comet that passes the sun every 120–600 s.

**v0.18.0** (2026-12-19): a new dark theme «Hacker» (53 themes, «Themes» 1.5.0): behind the board groups of terminal windows open
one after another, code scrolls through them, then they close (D105). Retro-Desktop crashes for fun at most once a week with a
blue screen in the style of 1992 that only a reload removes, never over open text (`crash`, `packages/ui/crash.js`, D104).

## Next packages (from the project description, in the proposed order)

| Package | Content |
| --- | --- |
| ~~K1 Card content~~ | built in v0.3.0 |
| ~~K2 Transition contracts~~ | built in v0.3.0 |
| ~~K3 Builder tools~~ | built in v0.3.0 |
| ~~K4 Project management~~ | built in v0.4.0 |
| K5 Key figures | prepared in v0.10.0, not built: proposals and open questions in `docs/plan/metrics.md` (cycle time, throughput, aging WIP, CFD, burnup, burndown …). |
| Ideas, not ordered | Swimlanes with their rules in the structure and in templates; a contract rule «not blocked» or «has tag»; tags in the structure; switching single swimlanes off; Images on cards; `@person` in the text; a calendar file (.ics) of the due dates; undo from the history; swimlanes in the structure; archive for done cards; cycle-time figures from the history; French and Italian. |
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

Answers and choices of v0.3.0:

- **D23** (owner) The description uses NoNotes-editor; the checklist lives in the text, not in a field of its own.
- **D24** The editor does not save by itself in the card dialog (no `onChange`): «Speichern» writes, Esc with changes asks first.
  It opens in «Bearbeiten» without text and in «Vorschau» with text (ticking is the common action); the choice is not remembered.
- **D25** Off in the card editor: people `@…`, questions and decisions, images (no attachment store yet), references `[[…]]`
  (button hidden), embedded videos.
- **D26** Checklist items inside code blocks do not count (the package's `NoNotesTasks.parse` counts them, its preview shows no
  box there).
- **D27** A contract belongs to a lane and governs entering it. Three checked rules (`description`, `checklist`,
  `checklist_done`) plus up to 20 free items to confirm. Always enforced (unlike WIP limits there is no «hinweisen»): a contract
  one can ignore is a note. It applies to moving, not to creating a card, deleting a column, splitting or taking over a structure.
- **D28** `checklist_done` is met by a card without a checklist; «has a checklist» is its own rule, so both can be combined.
- **D29** Splitting a column hands its contract to the left sub-status (the entry), removing the split brings that one back.
- **D30** Builder tools are: shipped structures (also in «Neues Board» and on the empty board), the board check (hints only, it
  changes nothing), the structure without cards as a file. No step-by-step wizard.
- **D31** The release workflow runs `npm ci` because the build copies the editor package; `package-lock.json` is committed.

Answers and choices of v0.4.0 (the owner named the eight features, nothing more):

- **D32** A due date is a date without a time, one per card. «Overdue» is red except in a done column; «soon» means within seven days.
- **D33** People are a list of names per board (no accounts, no handles); a card can have several. Deleting a person keeps the cards.
- **D34** Swimlanes are rows across all columns; a card is in one swimlane or in none («Ohne Bahn», always the last row). WIP limits
  count per column across all swimlanes. Swimlanes are not part of the structure and are not taken over with it.
- **D35** With swimlanes the board is a CSS grid with `subgrid` (Chrome 117, Firefox 71, Safari 16 and newer); without swimlanes the
  layout is unchanged.
- **D36** Search and filter live in the page only (not in the file, not in the address). They hide cards; counters and limits keep
  counting all cards. Printing follows the filter, export does not.
- **D37** The history records what changed, not the old texts: a changed description is one line with the checklist's state. No undo.
  Reordering inside a column is not recorded. The last 5000 lines are kept.
- **D38** «Dein Name» is stored per browser (`localStorage`), as in SteeringBoard, and written into each history line.
- **D39** Printing is a document by columns (one line per card, optionally with descriptions), not a picture of the board.
- **D40** Export formats: Markdown and CSV with semicolons and a UTF-8 mark (opens directly in Excel in Switzerland and Germany).

Answers and choices of v0.5.0:

- **D41** (owner) Contract items a person confirms are blocked for agents by the API, with an error an agent understands.
- **D42** (owner) An agent's changes are marked in the history («<Dein Name> (Agent)»).
- **D43** (owner) WebMCP and the local MCP program, both on one catalog; neither can get around a contract.
- **D44** The enforcement lives in `db.js` (actor of the call), not in the catalog: every way to the data goes through it.
- **D45** «Not getting around a contract» also means for an agent: no card created in a lane with a contract (delete and recreate
  would bypass it), no change to contracts, WIP limits or the WIP mode, no split, no removing a split, no deleting a column, no
  taking over a structure (cards would move unchecked). Rules FollowUp checks itself (description, checklist) an agent may fulfil.
- **D46** Not offered to agents: files, a new board, backups, printing, deleting people and swimlanes. Deleting a card is offered
  and marked destructive.
- **D47** The local program serves one board file per server (one board is one file); several boards are several entries.
- **D48** A refused tool call writes nothing; the local program rereads the file after a refusal.

Answers and choices of v0.6.0:

- **D49** (owner) Priorities are four fixed levels: critical, high, normal, low. Shown by a mark and a bar, not by colour alone.
- **D50** (owner) A swimlane carries its own contract in addition to the column's; every rule has «applies from column».
- **D51** (owner) All proposed rules and limits are built: min people, due date set / not past / N days ahead, min priority, no
  skipping, no moving back; WIP limit per swimlane, swimlane exempt from column limits, limit per person; aging mark, blocked
  with a reason, earlier due warning per swimlane.
- **D52** (owner) Colours: board accent (the eight NoNotes colours, stored in the file), colour per column and swimlane, sixteen
  card colours, «colour cards by»; mode system/light/dark. Themes are a plugin that can be switched off, with 24 themes.
- **D53** (owner) Swimlanes can be deactivated. Built as one switch for the board («Bahnen verwenden» in the swimlane dialog),
  not per swimlane: off shows one row, and assignment, rules and limits stay stored but do not apply. Only a person switches it.
- **D54** «In progress» for the swimlane limit, the limit per person and the aging mark means every column except the first and
  the done columns. These limits are enforced only in the mode «durchsetzen», like column limits; in «hinweisen» they are shown.
- **D55** A contract applies to a transition, so a person may create a card anywhere (as before); an agent may not create one
  where a contract applies, including a swimlane's rules at that column, and may not take a card out of a swimlane with rules
  (the swimlane is the class of the card; whoever changes it chooses the rules). This holds also while swimlanes are off.
- **D56** The limit is checked before the contract (as in v0.3.0); a rule with an invalid number or priority is dropped.
- **D57** Card text keeps the text colour; card fills are the highlight colours of nonotes-editor. Every fill, every accent tint
  and every theme is tested for WCAG contrast (4.5 text, 3 faint). A theme that fails is refused when it is offered.
- **D58** A theme gives hex colours and a background made of gradients and embedded SVG only: no network address, no CSS of its
  own. Mode, theme and enabled plugins are per browser (`localStorage`); the accent and all colours on the board are in the file.
- **D59** The plugin host is the core's (`packages/core/plugins.js`, a copy named `FollowUpPlugins`); the context given to a
  plugin is FollowUp's own and small: themes, events, `getBoard`, `notify`. A person's colour is derived from their position.
- **D60** No change of the structure format: swimlanes (and so their rules) are still not part of a structure; a column's colour is.
- **D61** In a board with swimlanes a row is as tall as its fullest cell (`max-content`); before, rows were squeezed when the
  board grew taller than the window.

Choices of v0.7.0 (tags, more themes):

- **D62** Tags belong to the board (a table, not free text per card): a name once per board (case-insensitive), a colour from the
  sixteen card colours or none, an order. A card carries any number. Deleting a tag keeps its cards.
- **D63** A new tag can be created right in the card dialog; it exists from then on, also if the card dialog is cancelled.
- **D64** Tags carry no rules, so agents may create and assign them (`create_tag`); renaming, colouring, ordering and deleting are
  not offered as tools. «Colour cards by tag» takes the first coloured tag in the order of the board.
- **D65** Tags are not part of a structure (like people and swimlanes).
- **D66** (owner) 24 more themes in the plugin «Themes», among them «Computer» (green on black) and «Cyberpunk»; 48 in all.

- **D67** (owner) The app is published on GitHub Pages like WebKeyboard. WebKeyboard has its `index.html` at the root and is
  served from the branch; FollowUp's page is built, so a workflow (`pages.yml`) builds `dist/FollowUp` on every push to `main`
  and deploys it (Pages source «GitHub Actions»). No tests there, like the release workflow.

- **D68** (owner) Theme review: variants were shown as screenshots of the real app and accepted one by one. A theme needs its
  own motif, not the same starry sky in another colour; «Computer» is the green phosphor screen with clear surfaces, «Terminal»
  a neutral modern console; a repeating pattern must be seamless (Marmor); Cyberpunk (night city in the rain) and Synthwave
  (sunset and grid) differ in motif and colour. Second round: Tiefsee is the real deep sea (black smokers), Mondschein a huge moon from the top right, its details
  blurred, with its glow (v0.7.2). For the blur a theme's embedded SVG may reference its own elements (`url(#name)`).

Answers and choices of v0.8.0 (theme rotation):

- **D69** (owner) A plugin «Theme-Wechsler» that depends on «Themes»: own selection of themes (default all; quick picks light or
  dark only), interval from a list (30 s to 1 h, default 5 min), order in sequence or random, a cross-fade of two seconds.
- **D70** (owner) Dependency: switching the dependent plugin on switches what it needs on first; switching a needed plugin off
  switches its dependents off. `requires` is in the build's catalog; at start a chosen plugin loads after what it needs.
- **D71** The cross-fade: the colour variables are registered as colours (`@property`) and glide; the board's old background
  lies on a layer above the new one and fades out. Not the browser's View Transition: it swallows clicks while it runs.
  «Reduce motion» gets a hard switch. The rotation waits while a dialog is
  open. New in the plugin context (API 1, additive): `themes.list/active/choose/onChange`, `storage`, `settings`, `ui`.

Answers and choices of v0.9.0 (several boards, menu bar):

- **D72** (owner) Several boards like the areas of NoNotes; the board's name at the top is the switcher. One file is still one board.
- **D73** (owner) «Neues Board…» and «Board-Datei öffnen…» add a board and switch to it; nothing is replaced and nobody is asked.
  Only a pristine board (empty, unnamed, no file) is reused, so the first start leaves no empty board behind. A file that already
  is a board is not opened twice.
- **D74** (owner) Each tab has its own open board, named in the address (`#b=<id>`, also by name or position), else the tab's
  session storage, else the last used. With one board the address stays empty.
- **D75** (owner) A menu bar with three short menus and «?» replaces the single menu of 21 entries.
- **D76** Removing a board deletes its copy, remembered file and backups in this browser; a file on disk stays. The dialog says
  what is lost (a browser-only board is gone) and offers «Kopie herunterladen» for every board. The last board cannot be removed.
- **D77** A board is renamed in its settings (the name lives in its file); the directory keeps a copy of the name for the switcher.
- **D78** File handles are also kept for the session per board, so switching works where the browser cannot store a handle.
- **D79** The local MCP program still serves one board file per entry; WebMCP works on the board that is open in the tab.

Choices of v0.9.1:

- **D80** (owner) Alt+1 … 9 switches to the board at that position, Alt+0 opens the switcher (as in NoNotes; by `code`, so
  independent of the keyboard layout). Not while a dialog is open. Chrome on Linux uses Alt+1 … 8 for its own tabs.
- **D81** (owner) Connection stability as in NoNotes 4.4.0/4.6.0 and SteeringBoard NW2: 8 s time limit per file call, one write per
  file, silent retries (0.5/1/2/4/8 s, then a calm bar and every 30 s), the browser copy first, automatic reconnect every 15 s
  and on focus/online, rolling backup, hold on mass loss (at least 3 saved cards, fewer than a quarter left).
- **D82** Not taken over: merging two versions (needs stable ids per card across files; today a conflict asks which version to
  keep and backs up the other), the stop screen with several ways out, the fast read-only start with a progress bar.
- **D83** Bug of v0.9.0: a look into the file of the open board that was still running when a new board was created wrote that
  file's content into the new board. Every late result is now checked against the board it was started for; a test reproduces it.

Answers and choices of v0.10.0:

- **D84** (owner) One column per board is the backlog («Ideensammlung»). Migration: a column named «Backlog» becomes it; otherwise
  the app asks when the board is opened («Später» asks again next time). A new board gets it from its first column or from the
  structure (format 4, `isBacklog`; older structures: the first column). Deleting it makes the first remaining column the backlog.
- **D85** «Started» is when a card first leaves the backlog (or anything left of it); moving back keeps it. «Finished» is entering a
  done column; leaving it clears it. Old cards get both from the history where possible, else from entering their column.
  «In progress» (limits per swimlane and person, aging) now means right of the backlog instead of «not the first column».
- **D86** (owner) No start date field: the start is when the card is pulled from the backlog.
- **D87** (owner) Comments only once a card has started (`started_at`), so also after it was moved back. Plain text, no Markdown
  (smallest option; the description stays the place for formatted text). Deleting a comment removes its logged time; only a
  person deletes, an agent may comment and log time.
- **D88** (owner) Work logging as in GitLab: `/protocol` (ours) and `/spend`, `/spend_time`, `/estimate`, `/estimate_time`,
  `/remove_estimate`, `/remove_time_spent`; units mo/w/d/h/m with 1mo = 4w, 1w = 5d, 1d = 8h; optional date (not in the future),
  the rest of the line is the description; a minus subtracts, never below zero. Command lines are removed from the comment text.
  The button «Arbeit protokollieren» records time and date with the comment. Logging and estimates are switched per board;
  commands on a board without them are refused with a message, not kept as text.
- **D89** (owner) Splitting copies everything incl. the description, shares the estimate evenly (remainder on the first card) and
  leaves logged time and comments on the first card, which keeps its id. «Teilen» = 2, «Aufteilen…» asks for N (2–20). Limits
  apply as for new cards; an agent cannot split where a contract applies.
- **D90** (owner) Reminders per browser and person: «my cards» (assigned to a person named like «Dein Name») from all boards of
  this browser, N days ahead (0–30), overdue always; a system notification where the browser allows it, otherwise a bar in the
  page. Each card at most once a day. Checked at start, every 30 minutes and when the tab becomes visible.
- **D92** (owner) A workflow merges pull requests made by Claude into main automatically (`automerge.yml`), as a squash merge (merge commits are off in the repository). They are recognised by
  their branch `claude/…` in this repository (they appear under the owner's account); forks, other branches and drafts are left
  alone. No tests there, like the release workflow: Claude runs `npm test` before every push. A merge with the GITHUB_TOKEN starts
  no further workflows, so the workflow then starts the Pages deploy itself (workflow_dispatch).
- **D93** (owner) «Das bin ich»: when a board has people, its settings offer a choice of who you are; it is kept per browser and
  board (`localStorage` `followup.me`, board id → person id), not in the file, because a board is shared. Choosing a person also
  fills «Dein Name» with their name. With a choice, reminders from that board cover only that person's cards and cards without a
  person, whatever «Welche Karten» says (the owner's rule); without one, D90 applies. A removed person counts as no choice.
- **D94** (owner) CSV import into the open board («Datei ▾ › CSV importieren…»), with a preview and a sample CSV. Headings as in
  the export; the export gets a column `ID` (first 8 characters of the board id, `-`, card id). A row with an ID of this board
  updates that card and moves it (with all rules); any other row is a new card. Missing columns (before the done columns),
  people, tags and swimlanes are created; a missing sub-status becomes the first. A row that breaks a rule is skipped and listed,
  the rest is imported (one transaction, a savepoint per row). Fields missing in the file stay as they are. Swimlanes only when on,
  estimates only when the board keeps them. At most 2000 rows. Humans only.
- **D95** (owner) Keyboard when adding: Shift+Enter adds the card and opens it with the focus in the description; Shift+Tab goes
  from the add field to the bottom card of that column, Tab to the top card of the next column (its add field when empty); from
  there the arrows. In the empty add field ↑ goes to the bottom card and ←/→ to the neighbouring column.
- **D96** (owner) Every card has a key «prefix-number» (`FU-12`), shown on the card and in its dialog; the number is the card id
  (AUTOINCREMENT, never reused), so no schema change. The prefix is set in the board settings («Kürzel der Karten», A–Z and
  digits, at most 6, starting with a letter) and kept in `meta.card_prefix`; without one it comes from the board name (initials,
  else the first three letters, else «K»). A link `…#b=<board>&card=FU-12` opens the card once the board is drawn; «Link
  kopieren» in the card dialog copies it. Changing the prefix changes every key (old links keep working through the number).
- **D97** (owner) FollowUp can be embedded as a library (`docs/EMBED.md`): `FollowUpEmbed.mount(element, options)` draws the
  board from a backend the host provides (a lean board gets defaults), with hooks for the card content (`renderCard`), the
  column head (`renderColumnHead`), opening a card (`onCardOpen`), what is offered (`can`; editing columns is off unless asked
  for) and colours via CSS variables. Smallest option for the delivery: `tools/embed.cjs` writes one script and one stylesheet
  scoped to `.fu-embed` into a checked-in `embed/` (part of `npm run build`), and `package.json` `files` ships only that folder,
  so a git dependency on a tag needs neither the submodule nor `npm install` here. No data layer, shell, menu, plugins or agents
  in the embedded view; dialogs and menus appear inside the element (`FollowUpUI.setOverlayHost`).
- **D98** (owner) A move refused by a rule of the board (contract of a column or swimlane, WIP limit of the column, swimlane or
  person: `FollowUpBackend.MOVE_REFUSALS`) shows a non-blocking message at the bottom left instead of the status bar, 8 seconds
  with a bar for the time left; pointing at it (mouse or focus) removes the bar and it stays until × or Esc. Before it, the DOM
  event `followup:move-refused` (bubbles, cancelable: `preventDefault()` suppresses the message) goes out on the board, the
  plugin event `card:move-refused` and, embedded, `onMoveRefused` (false suppresses). At most three messages at once. Errors
  that are not refusals stay in the status bar; in the card dialog the refusal stays in the dialog.
- **D99** (owner) The theme switcher 1.2.0 is taken over from Cockpit (Stillseal/cockpit, there a copy of v1.0.0): buttons
  above the status bar (previous; name with a bar for the time left, pause/resume, next), a clock that stops while paused or a
  dialog is open, pause kept across reloads. Adapted: FollowUp's colour tokens only, placed above the status bar; the message
  at the bottom left moves above the left button.
- **D100** (owner) Contracts count along the way: moving forward, a card must meet the contracts of every lane up to the target,
  including the ones it skips (each lane once, in order); moving back, only the contract of the target (as before). «No
  skipping» and «no moving back» are asked by the target lane only. A column can be an exit (`columns.is_exit`, schema 8, for
  example «Cancelled»): moving into it asks only for its own contract; a sub-status follows its column; only people set it. The
  confirm dialog groups the items per lane («Verträge bis «Ziel»»). Creating: an agent is checked as if the card came from the
  first lane; a person still creates cards anywhere without a check (unchanged; confirmed by the owner as the deliberate exception).
- **D101** (owner) Themes can move (`motion` with `kind` pan, ripple, elements or depth, `params`, `build`; `packages/ui/motion.js`).
  Kind and speed are fixed by the theme from the owner's review (a page with Save/Discard per theme); users only switch motion
  on or off under «Darstellung» (per browser, off at first when the system asks for reduced motion). Moving: Terminal, Tiefsee,
  Kosmos, Outrun, Synthwave (with a wedge sports car from behind, generic, no specific model), Wabe, Kupfer, Unterwasser,
  Cyberpunk, Galaxie, Mitternacht, Nordlicht, Meeresgrund; all others stay still. The Tiefsee hills lost the vertical seam at the
  edge of the tile.
- **D102** (owner) The theme switcher 1.3.0 follows Cockpit 1.3.2: all buttons at the bottom right above the status bar; the
  message at the bottom left no longer moves.
- **D103** (owner) The values from the review are each theme's default; users adjust them per theme under «Darstellung ›
  Bewegung anpassen…» (all of the theme's controls, a live preview on the board, «Standard» resets; per browser, only what
  differs from the default is stored). Graphit gets Kupfer's wave (default: each wave in a random direction, also selectable for
  Kupfer), Sonnensystem all planets on their orbits (outer ones slower) and a comet: as if at random every 120–600 s it comes in
  from the top left, turns visibly beside the sun (80 px from its centre, outside its glow) and leaves at the bottom; no orbit is
  drawn, its tail always points away from the sun.
- **D104** (owner) Retro-Desktop gets a blue screen in the style of 1992: as if at random 150–86400 s after the theme is chosen
  (or the page loaded) it covers the whole page and only a reload removes it; it says so itself. Always on (no switch, not tied to
  «Bewegung»); it waits while a dialog is open, a field has the focus or something is dragged, so no unsaved text is lost. At most
  once a week per theme and browser (`followup.theme.crash.last`). Bold, with technical gibberish (registers, stack, modules, a
  memory dump counting up) between the fatal message and «Dein Board bleibt erhalten» at the bottom. Generic
  as `crash: { min, max }` on a theme (`packages/ui/crash.js`), colours as tokens in `board.css`.
- **D105** (owner) A new dark theme «Hacker» (53 themes, plugin «Themes» 1.5.0): behind the board terminal windows open as if at
  random in groups like new windows on a desktop (each one title bar further right and down, shortly after the previous one), code
  scrolls through each once it is open (ssh, assembler, hex, nmap …); groups may overlap; a group closes from the first window to the
  last or the other way round. Adjustable: groups at once, windows per group (as if at random between at least and at most), the delay between windows, how often a group comes,
  how long it stays open, the closing order, lines per second. Defaults from the review: 6 groups, 3–11 windows, 0.3 s apart, a
  group about every 20 s, open 4 s, 30 lines per second, closing order random per group.
- **D91** Key figures are prepared, not built: the data is recorded from now on (`card.move` with column ids), the proposals and
  questions are in `docs/plan/metrics.md`.

## Not verified by tests

WebMCP is tested against a stand-in for `document.modelContext`, not against a real browser agent; the names of that interface
are still a draft (the core's `webmcp.js` encapsulates them). The MCP program is tested over stdio with JSON-RPC messages, not
with a real agent client.

The cross-fade itself (how it looks) is not checked, only that the theme changes, the duration is set and the page stays usable.

The printed page itself (paper size, page breaks) is not checked, only the print document and that the page shows nothing else in
print media.

The workflow «Veröffentlichen (GitHub Pages)» has not run yet; it needs the Pages source «GitHub Actions» in the repository settings.

The workflow «Paketieren» has not run on GitHub yet (it needs to be on the default branch for a manual start, or a tag); its
script `tools/package.cjs` is run and the ZIP unpacked and compared locally.


Several boards with real files (the browser's permission prompt per file after a restart) are tested with the in-memory file
stub only. Two tabs on different boards are tested; two tabs removing or reordering boards at the same time are not.

A real network drive or a real network change (WLAN to LAN) is not tested; the time limit, the retries and the reconnect are
tested with a file stub that hangs, fails and recovers.

Real system notifications are tested with a stub; whether Chrome shows them for a page opened from `file://` is not checked
(on GitHub Pages they work like on any https page).

Reconnecting a remembered file after a restart (the browser's permission prompt for a real file handle) cannot be automated; the
tests replace the File System Access API with in-memory files, whose handles the page keeps for the session only.
