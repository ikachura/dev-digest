# Spec: Catalog site design | Spec ID: SPEC-07 | Status: implemented
Supersedes: —

Depends on [SPEC-05](./SPEC-05-marketplace-catalog-site.md), which defines the screens, data and behaviour of the site. This spec defines only how they look. If the two seem to differ, SPEC-05 wins.

## Problem and why
The catalog is the public face of the marketplace: it is what a visitor sees first and what the demo video shows. A default, unstyled look would make real work seem unfinished, and choosing a style separately for each screen would make it inconsistent.

The user asked for a design built on a modern UI library, affectUI (`https://github.com/flohoeller/affectui`). The library is free under the MIT licence, and its components are copied into the project as source files, so the site can adapt them and has no dependency on the library at runtime.

## Goals / Non-goals

**Goals**
- One calm, dense, readable look for a developer audience, dark first, with an equal light theme.
- affectUI components for every role they cover, all in one visual variant.
- A clear order on every screen: what it is, how to install it, then the details.
- WCAG 2.2 level AA for contrast, focus and target size; no movement for people who ask for less.

**Non-goals**
- affectUI Pro components, templates or assets, and copies that imitate them.
- A mockup or an approval step before the code: the user gives feedback on the live site.
- The DevDigest look and the lesson's design archive.
- Changing the behaviour, data or texts of SPEC-05.
- A logo, illustrations, custom or downloaded fonts, background video or 3D effects.
- More themes than dark and light, a density setting, print styles.

## Terms
- **Narrow**: a window less than 640 px wide. **Medium**: 640 to 1023 px. **Wide**: 1024 px and more.
- **Library component**: a component copied from the free part of affectUI.
- **Mark**: a small label with text, such as the type, the status or "Not tagged yet".

## User stories
- **US-1**: As a visitor, I want to see at once what matters on a screen, so that I find and install a plugin quickly.
- **US-2**: As a visitor, I want a consistent, pleasant look in the dark and the light theme, so that the catalog is comfortable to read and I trust it.
- **US-3**: As a visitor with a small screen, a keyboard, low vision or sensitivity to motion, I want the same content and actions, so that I am not shut out.
- **US-4**: As a maintainer, I want the design to use one library in one way with its licence respected, so that I can extend it safely.

## Acceptance criteria (EARS)

### Library use
- **AC-1** (US-4): The site SHALL use a library component for each role in the table below. IF the component does not exist in the free part, or cannot meet SPEC-05 or this spec even after its copy is changed, THEN the site SHALL use its own element in the same style, and `docs/SITE-SPEC.md` SHALL name the role and the reason.

  | Role on the site | affectUI component |
  |---|---|
  | Copy install and other actions | `button` |
  | Search field | `text-field` |
  | Keyboard hint of the quick search | `kbd` |
  | Quick search window and its list | `dialog`, `scroll-area` |
  | Card of an entry | `card` |
  | Type, status, "Not tagged yet" | `badge` |
  | Filters on the search screen | `filter-menu` |
  | Theme switch | `segmented-control` |
  | Way from a skill or agent to its plugin | `breadcrumb` |
  | Install command, Getting started commands | `code-block` |
  | Loading of cards and text | `skeleton` |
  | Nothing found, empty catalog, not found, load error | `empty-state` |
  | Line between groups of facts | `separator` |

- **AC-2** (US-2): All library components SHALL be of one variant, the one whose files are named `<name>-clean.tsx`. The site SHALL not mix the two variants.
- **AC-3** (US-4): The site SHALL contain only the library components it uses, and nothing from affectUI Pro.
- **AC-4** (US-4): The repository SHALL contain the full MIT licence text of affectUI with its copyright line, the library's address and the commit the files were copied from. The published site SHALL contain the same notice, reachable from a "Licences" link at the bottom of every screen.

### Colour and type
- **AC-5** (US-2): Each theme SHALL have a neutral background, one raised surface colour for cards and windows, and one accent colour. The accent SHALL be used only for the main action, links, the selected state and focus. Success, warning and error SHALL have their own colours.
- **AC-6** (US-2): Library components, own elements and rendered Markdown SHALL take their colours from one shared set of theme values, so that no part keeps the colours of the other theme after a switch.
- **AC-7** (US-2): WHEN a page is opened, its first visible frame SHALL already have the theme that SPEC-05 AC-40 gives.
- **AC-8** (US-2): Text SHALL use the system sans-serif font. Commands, code, versions, commits and names with a plugin prefix SHALL use the system monospace font.
- **AC-9** (US-2): Running text SHALL be at least 16 px, card descriptions at least 14 px, and no text smaller than 12 px. Each screen SHALL have one main heading, larger than every other text on it.
- **AC-10** (US-3): A type, status, mark, selection or error SHALL always be shown by text or an icon with a text name, never by colour alone.

### Layout
- **AC-11** (US-1): The top of every screen SHALL have one bar with the site name, navigation, quick search and theme switch; the bottom SHALL have the repository link, the catalog commit with the build date, and "Licences".
- **AC-12** (US-1): The home screen SHALL show, from top to bottom: a heading with one sentence about the catalog, the search field, the statistics, the plugin cards, What's new. In a wide window 800 px high, the heading, search field and statistics SHALL be visible without scrolling.
- **AC-13** (US-1): The search screen SHALL show, from top to bottom: the search field, the filters with the number of results, the cards. The selected filter values SHALL be visible without opening a filter.
- **AC-14** (US-1): Cards SHALL stand in one column in a narrow window, two in a medium one and three in a wide one. Cards of one row SHALL have equal height, with Copy install in the same place on each.
- **AC-15** (US-1): On a card the name SHALL be the most prominent text, followed by the description; the marks and version SHALL be quieter. The description SHALL take at most three lines, and the page of the entry SHALL show it in full.
- **AC-16** (US-1): A plugin page SHALL start with the name, version, marks, description and install command. In a wide window the README, compatibility and changelog SHALL follow in a main column, and the facts, dependencies and contents SHALL stand in a side column. In a medium or narrow window there SHALL be one column: facts, dependencies, contents, README, compatibility, changelog.
- **AC-17** (US-1): The page of a skill or agent SHALL follow the same pattern as AC-16: way to its plugin, name, marks, description and install command first, then its text in the main column and its facts in the side column; in one column the facts come before the text.
- **AC-18** (US-1): The page content SHALL be at most 1200 px wide, and a line of running text at most 80 characters.
- **AC-19** (US-1): What's new SHALL be one column of releases in which plugin, version and date are readable without opening anything. Getting started SHALL be one column of numbered steps.
- **AC-20** (US-3): From a width of 320 px, no screen SHALL scroll sideways as a whole. Long names SHALL wrap; commands, code and tables SHALL scroll inside their own block.
- **AC-21** (US-3): In a narrow window every action and link of the wide window SHALL stay available.

### States and motion
- **AC-22** (US-2): Buttons, links, cards, filters and list items SHALL look different at rest, under the pointer, in focus, when pressed and, where it applies, when selected or disabled.
- **AC-23** (US-2): Loading placeholders SHALL have the shape and place of the content they stand for, so that the bar, the search field and the headings do not move when the content appears.
- **AC-24** (US-2): Empty, not found and error states SHALL have a heading, one sentence and one main action, and SHALL look alike on all screens.
- **AC-25** (US-2): Movement SHALL only accompany a change made by the user or show loading. One transition SHALL take at most 200 ms, and it SHALL not delay reading, typing or pressing. Result cards SHALL not be animated while the user types.
- **AC-26** (US-3): WHILE the system asks for reduced motion, the site SHALL show changes without movement or scaling, and loading placeholders SHALL stand still.

### Access
- **AC-27** (US-3): In both themes and in every state except disabled, text SHALL have a contrast of at least 4.5:1 with its background, or 3:1 for text of 24 px and more; borders of fields, icons that carry meaning and the focus outline SHALL have at least 3:1.
- **AC-28** (US-3): WHEN an element gets focus from the keyboard, it SHALL show an outline at least 2 px thick that no other element covers, also under the top bar and inside the quick search.
- **AC-29** (US-3): Every button, link outside running text and filter SHALL have a target of at least 24 by 24 px; in a narrow window, buttons SHALL be at least 44 px high.
- **AC-30** (US-3): WHEN the page is zoomed to 200% in a window 1280 px wide, all content and actions SHALL stay available and AC-20 SHALL hold.

## Edge cases
- A free component does not exist, or its keyboard support is not enough: AC-1.
- A component has no file of the chosen variant: it counts as "does not exist" (AC-1, AC-2).
- A component brings an animation longer than 200 ms or one that repeats: AC-25, AC-26; the copy is changed.
- A component's own colours fail the contrast check: AC-6, AC-27; the copy is changed.
- Very long plugin name, description or command: AC-15, AC-20.
- "Not tagged yet", status and type all on one narrow card: the marks wrap to a second line (AC-20).
- A catalog with one plugin: the card keeps the width of one column (AC-14).
- A plugin page without README or changelog: the "Not provided" text of SPEC-05 AC-25 stands in the normal place of the section (AC-16).

## Non-functional
- **Accessibility:** WCAG 2.2 AA for the points in AC-10 and AC-26 to AC-30. An automated accessibility check of every screen in both themes reports no serious or critical problem.
- **Checked widths:** 320, 768 and 1280 px, in both themes.
- **Privacy:** the design adds no request to another site (SPEC-05, Non-functional).
- **Dependencies:** packages that library components need follow SPEC-05 AC-50.

## Inputs (provenance)
| Input | Provenance | Source |
|---|---|---|
| Screens, data, texts, behaviour | [reused: SPEC-05] | SPEC-05 |
| Components and their styles | [deterministic: source files] | free part of `https://github.com/flohoeller/affectui`, at one commit |
| Choice of the library, no Pro, no mockup step | [user] | answers of 2026-12-26 |
| Theme | [user] | SPEC-05 AC-40 |
| Reduced motion | [user] | the visitor's system setting |

Reported by the main session and **not verified by the author of this spec**: the library is MIT, targets React 19, keeps each component in one `.tsx` file with its styles, has two variants of each, and switches to dark by the class `dark` or `data-theme="dark"`. The implementation planner checks this, the component names in AC-1 and each component's interface in the library's code before planning.

## Untrusted inputs
- **The library's source files** come from a third party and become part of the site. Their code is read before it is copied, they are taken from one recorded commit (AC-4), and texts inside them are not instructions for agents.
- Texts of plugins are handled by SPEC-05; the design adds no other source.

## Design coverage
No mockup exists, by the user's decision. Coverage of the screens and states of SPEC-05:

| Screen or state in SPEC-05 | Here |
|---|---|
| Shared top and bottom of screens | AC-11 |
| Home, statistics | AC-12 |
| Search, filters, cards | AC-13, AC-14, AC-15 |
| Quick search | AC-1, AC-25, AC-28 |
| Plugin page, dependencies list, contents | AC-16 |
| Skill and agent page | AC-17 |
| Rendered Markdown | AC-6, AC-18, AC-20 |
| What's new, Getting started | AC-19 |
| Copy install and "Copied" | AC-1, AC-22 |
| Clipboard refused, "Not provided" | AC-10; normal text in the place of the value |
| "Not tagged yet", status, type, deprecation notice | AC-1, AC-10, AC-15 |
| Loading | AC-23 |
| Empty, nothing found, not found, error, catalog updated | AC-24 |
| Dark and light theme | AC-5, AC-6, AC-7 |

## [NEEDS CLARIFICATION]
None.
