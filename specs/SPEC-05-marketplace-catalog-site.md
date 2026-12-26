# Spec: Marketplace catalog site | Spec ID: SPEC-05 | Status: implemented
Supersedes: —

Depends on SPEC-04 (marketplace repository and its four plugins). The look of the site is SPEC-07.
Everything here is built in the public repository `ikachura/dev-digest-ai-marketplace`, not in DevDigest. Its files are described from the L08 lesson and SPEC-04; none of them existed when this spec was written.

## Problem and why
Plugins are installed with Claude Code commands, but a command does not help a person find out which plugin solves their task, what is inside it, what it depends on, who owns it and what access it takes. Reading four directories on GitHub is slow and gets worse with every plugin.

The catalog is a static website made from the repository's own files. It lets a person search all plugins, skills and agents, read their documentation and copy the install command. It has no backend, so everything it shows is prepared when the site is built.

## Goals / Non-goals

**Goals**
- Search with cards and filters over all plugins, skills and agents.
- A page for every plugin, skill and agent, with a link that can be shared.
- Copy install, a quick search on Cmd/Ctrl+K, statistics, What's new, Getting started.
- Only real data: every fact comes from a file or a tag of the repository.
- Publishing on GitHub Pages after every merge and every release tag, with a separate visible check on pull requests.

**Non-goals**
- A backend, accounts, ratings, comments, download counters, editing in the site.
- A dependency tree on the plugin page (proposed and not chosen), a dependency graph page, collections, a JSON or RSS feed.
- Semantic or model-based search; an Installed tab; a Registry MCP; preview deployments of pull requests.
- Search results or own pages for hooks, commands and MCP servers. The plugin page lists them.
- Comparing the files of a tag with the files on `main`: the mark of AC-24 says only whether the tag exists.
- Plugins whose files are outside this repository.
- A label that judges an agent as "read-only", or a separate field for the side effects of a hook. The site shows what is declared.
- Interface languages other than English; translation of plugin texts.

## Terms
- **Entry**: one plugin, skill or agent in the catalog. Its **type** is one of these three.
- **Catalog commit**: the commit of `main` that the published site was built from.
- **Build**: one run that makes the index and the site. It has its own ID, a catalog commit and a build date.
- **Metadata file**: the small file with real values that every plugin has. SPEC-04 owns its name, format, allowed values and CI check. The site needs from it: status, support channel, last eval date and the plugin version that eval ran on, network access, secrets the user must provide, and for a deprecated plugin a notice and a replacement.
- **Release tag**: the tag `<plugin>--v<version>`.
- **Install command**: `/plugin install <plugin>@dev-digest-ai-marketplace`.

## User stories
- **US-1**: As a developer, I want to search the whole catalog by my task, so that I find a suitable plugin, skill or agent.
- **US-2**: As a developer, I want to read what an entry does, needs and depends on, so that I can decide whether to install it.
- **US-3**: As a developer, I want to copy a correct command, so that I install a plugin without typing it.
- **US-4**: As a user of a plugin, I want to see its version, changes and release state, so that I know what I will get.
- **US-5**: As a newcomer, I want short steps for connecting the marketplace, so that I can start without asking its author.
- **US-6**: As a maintainer, I want the site to be built from the repository and checked in pull requests, so that it never shows invented or broken data.

## Acceptance criteria (EARS)

### Screens and navigation
- **AC-1** (US-1): The site SHALL have these screens: `#/` home, `#/search`, `#/plugin/<name>`, `#/artifact/<id>` for a skill or agent, `#/whats-new`, `#/getting-started`. Opening any of these addresses directly SHALL show that screen.
- **AC-2** (US-2): The `<id>` of a skill or agent SHALL be made from its type, plugin and name, so that it stays the same in every build and differs for equal names in two plugins.
- **AC-3** (US-1): Every screen SHALL give access to home, search, What's new, Getting started, the quick search, the theme switch and the repository on GitHub, and SHALL show the short catalog commit, linked to GitHub, and the build date.
- **AC-4** (US-1): The home screen SHALL show a search field, the statistics of AC-5, the three newest items of What's new with a link to all, and the cards of the first six plugins by name with a link to all plugins.
- **AC-5** (US-1): The statistics SHALL be the numbers of plugins, skills and agents, equal to the numbers of entries of each type in the index. WHEN the user selects a number, the site SHALL open search filtered by that type.
- **AC-6** (US-2): IF the address names an unknown screen, plugin or artifact, THEN the site SHALL say that it was not found and link to search.

### Search
- **AC-7** (US-1): Search SHALL run in the browser over the name, description and documentation text of every entry (README for a plugin, `SKILL.md` for a skill, the agent file for an agent) and over the plugin's keywords for a plugin.
- **AC-8** (US-1): Search SHALL ignore letter case, match the beginning of a word, and match a query word of five or more letters that has one wrong, missing or extra letter.
- **AC-9** (US-1): Search SHALL return entries that match at least one query word and SHALL ignore the words "a", "an", "the", "for", "to", "of", "in", "with", "i", "need" when the query has other words.
- **AC-10** (US-1): Results SHALL be ordered: first an entry whose name equals the query, then entries that match every query word, then the others. Inside each group, of two entries that match one word equally often, the one that matches it in the name SHALL come before keywords, then description, then documentation text.
- **AC-11** (US-1): WHILE the query is empty, search SHALL show all entries that pass the filters: plugins, then skills, then agents, each by name.
- **AC-12** (US-1): The search screen SHALL have filters by type, status, plugin and keyword, each with the values that exist in the index. Several values of one filter SHALL widen the result, different filters SHALL narrow it. A skill or agent has the status and keywords of its plugin for this purpose.
- **AC-13** (US-1): The query and the filters SHALL be kept in the address, so that a copied link gives the same result. Changing them SHALL not add steps to the browser history. Values in the address that do not exist SHALL be ignored.
- **AC-14** (US-1): Search SHALL show the number of results and at most 50 cards, with a "Show more" button that adds the next 50.
- **AC-15** (US-1): IF nothing matches, THEN search SHALL say so, repeat the query and offer a button that clears the query and the filters.
- **AC-16** (US-1): A card SHALL show the type, name, description, version with the mark of AC-24 where it applies, the status and a Copy install button, and SHALL open the entry's page. The card of a skill or agent SHALL also name its plugin; the version and status on it are those of the plugin. Matches in the name and description SHALL be highlighted.
- **AC-17** (US-1): WHEN the user presses Cmd+K or Ctrl+K, or the visible quick search button, on any screen, the site SHALL open the quick search. It SHALL use the rules of AC-7 to AC-11, show at most 8 entries and a link to all results, move through them with the arrow keys, open the selected one with Enter, and close with Escape, returning focus to where it was.

### Pages of entries
- **AC-18** (US-2): A plugin page SHALL show: name, description, version, status, owner, support channel, last eval, keywords, network access, secrets the user must provide, dependencies, contents, install command, README, compatibility, changelog, and a link to the plugin's directory on GitHub at the catalog commit.
- **AC-19** (US-2): Dependencies SHALL be a list of the direct dependencies from the plugin manifest, each with its name and version range and a link to its page. IF a dependency is not in the catalog, THEN it SHALL be shown without a link. A plugin without dependencies SHALL say that it has none.
- **AC-20** (US-2): Contents SHALL list the plugin's skills and agents with their descriptions and links, its hooks with event, matcher and command, and the names of its commands and MCP servers. Kinds that the plugin does not have SHALL be left out.
- **AC-21** (US-2): The page of a skill or agent SHALL show its name with the plugin prefix (`<plugin>:<name>`), its description, a link to its plugin with the plugin's version and status, the text of its file without the frontmatter, and a link to the file on GitHub at the catalog commit. For a skill it SHALL also list the other files in its directory and say when the skill can be started only by the user. For an agent it SHALL also show the declared model, allowed tools and disallowed tools; IF no allowed tools are declared, THEN it SHALL say that the agent is not limited to a list of tools.
- **AC-22** (US-2): The last eval SHALL be shown with its date and the plugin version it ran on. IF that version is not the version shown on the page, THEN the page SHALL say that the current version has no recorded eval.
- **AC-23** (US-2): WHERE a plugin is deprecated, its page and the pages of its skills and agents SHALL show the notice and the replacement above the install command, with a link if the replacement is in the catalog.
- **AC-24** (US-4): The version of a plugin SHALL be the one in its manifest at the catalog commit. WHILE the build found no release tag for that version, the site SHALL show the mark "Not tagged yet" next to it everywhere the version is shown.
- **AC-25** (US-2): IF an optional value or file is missing (README, changelog, compatibility, keywords, owner, support channel, last eval), THEN the page SHALL say "Not provided" in its place and SHALL not invent a value.

### Rendered Markdown
- **AC-26** (US-2): The site SHALL render Markdown and then sanitise the result. Script, event attributes, forms and embedded frames SHALL never become active, and links SHALL work only with `http`, `https` and `mailto` addresses or as in AC-28.
- **AC-27** (US-2): HTML tags written in the Markdown SHALL be shown as text, so that a placeholder such as `<name>` is not lost; HTML comments SHALL be hidden.
- **AC-28** (US-2): A link to a heading of the same document SHALL scroll to it without leaving the page. A relative link SHALL open that file on GitHub at the catalog commit. Every link that leaves the site SHALL open in a new tab.
- **AC-29** (US-2): The site SHALL not load images from Markdown; it SHALL show a link to the image with its alternative text instead.

### Copy install
- **AC-30** (US-3): WHEN the user presses Copy install, the site SHALL copy exactly the install command of the plugin, without extra characters, and show "Copied" for 2 seconds.
- **AC-31** (US-3): On a card or page of a skill or agent, Copy install SHALL copy the install command of its plugin, and the text next to the button SHALL always name that plugin.
- **AC-32** (US-3): IF the browser refuses access to the clipboard, THEN the site SHALL show the command as selectable text with a message that it must be copied by hand.

### What's new and Getting started
- **AC-33** (US-4): What's new SHALL list one item for every version section in the plugins' changelogs: plugin, version, date and the text of that section. Sections without a version number, such as "Unreleased", SHALL be left out there but stay visible in the changelog on the plugin page.
- **AC-34** (US-4): Items SHALL be ordered by date, newest first; items of one date by plugin name and then the higher version first; items without a date last. An item whose version has no release tag SHALL have the mark "Not tagged yet". The screen SHALL show 50 items and a "Show more" button for the next 50.
- **AC-35** (US-5): Getting started SHALL give, in this order and each with a copy button, the commands for: adding `ikachura/dev-digest-ai-marketplace`, installing a plugin for one project, reloading plugins, updating the catalog, updating an installed plugin. It SHALL explain that the last two are different steps, and link to `docs/RELEASES.md` for returning to a stable version.

### Loading, errors, theme
- **AC-36** (US-1): WHILE the index is loading, the site SHALL show a placeholder and no numbers or "nothing found" text. IF loading fails, THEN it SHALL show an error with a Retry button.
- **AC-37** (US-2): The documentation text of an entry SHALL be loaded when its page is opened. IF that fails, THEN the page SHALL keep the other facts and the install command and show the error with Retry in place of the text.
- **AC-38** (US-4): IF the page code, the index and a documentation text do not come from one build, THEN the site SHALL not show the mismatched data; it SHALL say that the catalog was updated and offer Reload. WHEN the user presses Reload, the site SHALL load all of them from one build.
- **AC-39** (US-1): WHILE the catalog has no plugins, the home and search screens SHALL say that the catalog is empty and link to `CONTRIBUTING.md`.
- **AC-40** (US-1): The first visit SHALL use the dark theme, whatever the system setting. WHEN the user switches the theme, the choice SHALL be remembered in that browser; IF it cannot be stored, THEN it SHALL last until the page is reloaded.

### Index and build
- **AC-41** (US-6): `scripts/build-index.mjs` SHALL make `index.json`, `releases.json`, `stats.json` and `bodies/` in `site/public/` from `.claude-plugin/marketplace.json`, the plugins it lists and the repository's release tags. A plugin directory that is not listed there SHALL not appear in the catalog.
- **AC-42** (US-6): All files of one build SHALL come from one commit and one reading of the tags, and SHALL carry the same build ID. A commit with uncommitted changes, in local work, SHALL be marked as local in place of the catalog commit.
- **AC-43** (US-6): IF the marketplace file, a plugin manifest, the frontmatter of a skill or agent, a hooks file or a metadata file is missing where required, cannot be read or lacks a required field, or IF two entries get one ID, or IF a listed plugin is not in this repository, THEN the build SHALL stop, name the file and the reason, and publish nothing.
- **AC-44** (US-6): IF an optional file or value of AC-25 is missing, or the changelog has no section for the current version, THEN the build SHALL continue and print a warning with the file or plugin.
- **AC-45** (US-6): IF the release tags cannot be read, THEN the build SHALL stop. A repository that has no tags is not such a case.
- **AC-46** (US-6): WHEN a pull request is opened or changed, CI SHALL build the index and the site in a job of its own, separate from the marketplace checks of SPEC-04, and SHALL publish nothing.
- **AC-47** (US-6): WHEN `main` changes, a release tag is pushed or a maintainer starts it by hand, CI SHALL build the site from the newest commit of `main`, also when the tag points to another commit, and publish it to GitHub Pages.
- **AC-48** (US-6): WHEN several publishing runs overlap, an older build SHALL not replace a newer one, and the last published build SHALL include every tag that started a run.
- **AC-49** (US-6): IF a publishing run fails, THEN the site published before SHALL stay available.
- **AC-50** (US-6): `npm ci` in `site/` SHALL succeed in CI against the public npm registry with the committed lockfile, and the lockfile SHALL contain no address of another registry.
- **AC-51** (US-6): One local command SHALL build the index and start a development server; `npm run build:index` in the root and `npm run build` and `npm run preview` in `site/` SHALL also work. The generated files of AC-41 and `site/dist/` SHALL not be committed.
- **AC-52** (US-6): All interface texts SHALL be in English and in one file, not in the components.
- **AC-53** (US-6): The repository SHALL contain `docs/SITE-SPEC.md` in English, in our own words, with the screens, the index fields, the search rules and the contents of the pages.

## Edge cases
- The version is raised to 1.1.0 on `main` before its tag exists: AC-24, AC-34; the mark goes away after the build started by the tag: AC-47.
- The tag is pushed while the build of the merge is still running: AC-48.
- Files of a plugin change on `main` after its tag, for example the last eval date: no extra mark, the page links to the catalog commit (AC-18, Non-goals).
- The last eval ran on an older version: AC-22.
- A tab stays open while a new build is published: AC-38.
- Two plugins have a skill with the same name: AC-2, AC-16.
- A query is a whole sentence: AC-9, AC-10. A query has a typing mistake: AC-8.
- A query contains only ignored words: they are searched as normal words (AC-9).
- A link has an old or wrong filter value: AC-13. An old link to a removed plugin: AC-6.
- A dependency is not in the catalog: AC-19.
- An agent file contains `<untrusted>` or `<name>` in its text: AC-27.
- A README has a table of contents with `#section` links, while the site also uses `#` in addresses: AC-28.
- No plugin yet: AC-39. Hundreds of entries: AC-14.

## Non-functional
- **Speed:** with 500 entries, results appear within 200 ms after a key press in desktop Chrome on a developer laptop.
- **Privacy:** at runtime the site sends requests only to its own address. No trackers, no fonts, scripts or images from elsewhere.
- **Security:** no secret is needed to build or run the site; the publishing job has only the rights that GitHub Pages needs.
- **Accessibility:** every action works with the keyboard; the results count, "Copied" and errors are announced to screen readers. Contrast and focus are in SPEC-07.
- **LLM cost:** none; neither the build nor the site calls a model.

## Inputs (provenance)
| Input | Provenance | Source |
|---|---|---|
| List of plugins | [deterministic: repository file] | `.claude-plugin/marketplace.json` (SPEC-04) |
| Name, version, description, keywords, dependencies | [deterministic: repository file] | `plugins/<name>/.claude-plugin/plugin.json` (SPEC-04) |
| Status, support channel, last eval with version, network access, secrets, deprecation | [deterministic: repository file] | metadata file of each plugin (**new**, owned by SPEC-04) |
| Owner | [deterministic: repository file] | `CODEOWNERS`; if it has no owner for the plugin, the author in the manifest |
| Skills, agents, hooks, commands, MCP servers | [deterministic: repository files] | files of each plugin (SPEC-04) |
| README, changelog, compatibility | [deterministic: repository files] | `README.md`, `CHANGELOG.md`, `COMPATIBILITY.md` of each plugin |
| Release state | [deterministic: git] | tags `<plugin>--v<version>` |
| Catalog commit, build date, build ID | [deterministic: build] | the build |
| Query, filters, theme | [user] | the address; the browser's storage for the theme |

## Untrusted inputs
- **Repository texts** (README, changelog, `SKILL.md`, agent files, descriptions, names, hook commands) can come from any contributor. They are shown as text or as sanitised Markdown (AC-26 to AC-29) and never run. Instructions for agents inside them have no effect, because no model reads them here.
- **The address** (query, filters, names) can be made by anyone. It is used only for lookup and shown only as text (AC-6, AC-13, AC-15).
- The build reads files as data and runs no script that belongs to a plugin.

## Design coverage
Not relevant: no mockup was given. The lesson's design archive was not provided and is not used. The visual requirements are in SPEC-07.

## Assumptions confirmed by approving this spec
These are the author's choices, not answers of the user. They were listed before writing and no objection came back: the copied text for a skill or agent (AC-31), the clipboard fallback (AC-32), one build for all data (AC-38, AC-42), the source of the owner, state in the address and a dark first visit (AC-13, AC-40), no requests to other sites (Non-functional), the link to `docs/RELEASES.md` (AC-35).

## [NEEDS CLARIFICATION]
None.
