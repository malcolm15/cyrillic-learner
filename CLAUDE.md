# CYRILICA.COM: Project Context

Orientation for Claude Code (CC). Read this at the start of every session.

## Overview
- **Site:** https://cyrilica.com, a free Cyrillic alphabet learning SPA
- **Repo:** github.com/malcolm15/cyrillic-learner
- **Owner:** Malc (malcolm15)
- **Goal:** organic search growth, monetized with display ads from Journey by
  Mediavine (see "Display ads (Journey by Mediavine)").

## Workflow and who does what
- Malc directs all strategy and editorial and is the sole decision-maker. He does
  not write code.
- Strategy, decision-framing, copywriting, and prompt preparation happen in a
  separate Claude.ai chat. Those prompts get relayed to CC.
- CC (you) executes: read the codebase, propose a scoped plan, show a diff, and apply
  only after Malc approves.
- Malc tests on the live site and reports back with specifics.

## Release actions and work environment (firm)

**Approval.** Every action that publishes, deploys, merges, submits, deletes
remotely or otherwise modifies an external service requires Malc's explicit
approval, even if Claude Code's permission system does not produce a prompt.

**Plain, top-level commands.** Release actions run as plain, top-level
commands. `gh pr merge`, `gh pr create`, the IndexNow send
(`node scripts/indexnow.js` with `--send`), every `git push` (branch pushes and
remote branch deletes), and any other command that changes GitHub, Netlify or
IndexNow each run as their own Bash command, typed in full. Never put one
inside a script, a function, a subshell, `bash -c`, a chain (`&&`, `;`, `|`),
or behind `env` or any other prefix. Never pass `--no-verify`. The command's
description names exactly what it does. No dry-run or simulated pushes.
Scripts may still prepare and check (gates, comparisons, IndexNow dry runs) but
never merge, send or push. Why: Claude Code's ask rules match the command text,
so an action inside a script or behind an unrecognised prefix runs without the
prompt Malc relies on.

**Network scope.** Network limits apply to every command, read-only operations
and dry runs included. When a phase names the network destinations or tools it
may use, anything else needs separate approval.

**Pre-push gates.** Before every branch push, run each gate as its own command
over the whole push range (`origin/main..<branch>`: every outgoing commit, not
only the last) and show its output in the report:
1. Commit identity (see "Commit identity" under "Operating principles").
2. Local-only files. This must exit 0 and print nothing:
   `git log -m --full-history --no-renames --name-status --format='commit %h %s' origin/main..<branch> -- ':(glob)**/.claude/**' ':(glob)**/CLAUDE.local.md' ':(glob)**/.mcp.json' ':(glob)**/.env' ':(glob)**/.env.*'`
   Any output is a STOP, even when a later commit removes the file: the
   repository is public, so a pushed commit publishes every file it adds. A
   non-zero exit is a STOP, the same as a match. The five pathspecs are
   `LOCAL_ONLY_PATHSPECS` in `scripts/pre-render.js`, whose build check
   ("Local-only files passed") covers the tracked tree at the branch head;
   change both together.
3. Verified diff. All three checks must pass: (a) `git diff --name-only
   origin/main <branch>` lists exactly the approved files, no more and no
   fewer; (b) the full, unfiltered `git diff origin/main <branch>` is
   byte-identical (`cmp` exit 0) to the saved diff of the build that was
   verified, and non-empty; (c) each commit's own diff is byte-identical to its
   approved patch. Run them especially after any rebase or recreated commit. If
   any check fails, STOP without pushing.

**Work files.** Work files live under `~/.cyrilica/research/<task folder>/`,
which is not synced to iCloud. Never keep work only in `/tmp` or `$TMPDIR`, and
never use `~/Documents` or `~/Desktop`. Two tool-state folders keep their
documented homes: `~/.cyrilica/indexnow/` (IndexNow baselines and failed lists)
and `~/.cyrilica/harness/` (the cursive generators' output). Throwaway scratch
that a tool deletes on exit, such as the demo recorder's temporary Chrome
profile, may use `$TMPDIR`; anything worth keeping goes to the task folder.

**Session scope.** Cyrilica sessions run in a VS Code window opened on
`~/Projects/cyrillic-learner` only. `~/.cyrilica` is the one additional
directory (project local settings), and `claudeMdExcludes` keeps its old
CLAUDE.md copies out of memory.

## Operating principles (firm)
- **Audit-first.** Read before you write. Show findings before changing anything. For
  structural work, run a read-only Phase 1 audit and stop at a gate for review before
  any Phase 2 build.
- **Exhaustive verification for structural or destructive changes.** For any
  change that deletes code, removes a function, or claims a complete inventory
  (e.g. "every occurrence of X", "all N instances", "this class is used nowhere
  else"), do not trust a reasoned scan. Use an exhaustive search (grep the whole
  file/repo for the literal string) and report the raw count. Before deleting any
  function or file, prove that whatever replaces or supersedes it actually covers
  every case the deleted code handled, case by case. This applies regardless of
  which model is running. (Context: audits have come back incomplete more than
  once when relying on a reasoned pass instead of an exhaustive one, and a "just
  delete it" recommendation would have broken direct article loading if not
  verified first.)
- **Browser tests against production.** Automated browser tests against
  production must block Google Analytics, Google Tag Manager, and Google
  advertising network requests, including applicable subdomains, and the Journey
  by Mediavine ad script's host, `scriptwrapper.com` (blocking the script stops
  every ad request it would make). This applies to every harness tool, not only
  the demo recorder (`scripts/demo/block.mjs`). Never generate automated ad
  traffic: Journey counts visits from bots and scripts as invalid traffic.
  Mediavine's injected privacy notice and consent controls are checked by Malc in
  a normal browser, never by a harness. Verify analytics
  instrumentation locally through dataLayer where possible, without sending
  synthetic page views or events to Google. Report any test that requires an
  exception.
- **Shell commands.** The shell on this machine is zsh, which does not split an
  unquoted variable into words: `cmd $LIST`, `set -- $OUT` and `for x in $FILES`
  all pass one argument, and the failure is usually silent. Quote every
  variable. When a command needs several arguments, put them in an array
  (`args=(a b c); cmd "${args[@]}"`); that is the standard. `${=VAR}` forces
  splitting and is only for the rare case where splitting is deliberate, with a
  comment saying why. Start any multi-command shell workflow with
  `set -o pipefail` so a failure earlier in a pipe is not hidden by a later
  command that succeeds, and take an exit status from the command that matters.
  Give every wait loop a timeout. Anything that parses fields or makes decisions
  is safer as a short node or python script than as inline shell.
  Multi-line shell work goes in a script file run with bash, starting
  `#!/usr/bin/env bash` and `set -euo pipefail`, never typed into zsh. Check
  that a local port is free before binding it.
- **Unicode escapes in source files.** Text sent through the agent's tool
  input has its \u escapes decoded before it reaches the file, so writing
  `\u0400` directly puts the literal character Ѐ in the file instead. Write
  a Unicode escape with a script that builds the backslash (for example
  `chr(92) + 'u0400'` in Python), then confirm at byte level that the file
  holds the six ASCII characters and no literal character, and report both
  counts. This happened twice, in Batch 67 and Batch 68.
- **Show the diff before applying.** Never write or commit until approved.
- **One source of truth.** No duplicated data or functions that can drift. Reuse
  shared functions, tokens, and data.
- **Low risk tolerance.** Conservative, well-scoped changes. When in doubt, do less
  and confirm. Confirm a class or selector is not reused elsewhere before changing it.
- **No em-dashes anywhere**, including code comments, articles, and any copy. Use
  commas, periods, or parentheses. This applies to ALL article body prose, not
  only code and examples; approximately 300 em-dashes in article prose were
  removed in commit f03a815. Exception: four em-dashes are intentionally kept in
  how-to-type-cyrillic (in the layout-choice section and macOS Step 5), where the
  macOS keyboard layout names "Russian — Phonetic" and "Russian — PC" contain
  em-dashes as displayed in the macOS UI. Changing them would make the typing
  instructions inaccurate. Do not "fix" these. This count was five until
  September 2026: the fifth was "Russian — Mnemonic", which was never a real
  layout name (Microsoft calls the Windows layout "Russian Mnemonic", no dash), so
  it was an error rather than a deliberate exception and was removed. A grep that
  finds four, not five, is correct and is not a missed cleanup.
- **Commit separately, push together.** Logically distinct changes get their own
  commits with clear messages, pushed as a batch.
- **Commit identity.** Commits use the author email
  29524210+malcolm15@users.noreply.github.com, set in this repo's git config.
  GitHub keeps the personal address private and rejects any push that exposes it.
  Before every push, check the author and committer lines of the push range: only
  the noreply address, no trailers. This is the first pre-push gate (see
  "Release actions and work environment").
- **Desktop and mobile are separate concerns.** Desktop-only changes go inside
  @media (min-width: 769px). Mobile uses @media (max-width: 768px). Do not alter
  mobile when the task is desktop-only.
- **Edit CSS a whole block at a time.** When editing an existing CSS rule, replace
  the complete selector block (old block to new block). Never substitute a bare
  declaration such as `color: inherit` or `vertical-align: top`, even with a count
  limit. Every batch that touches the stylesheet prints the full CSS diff before
  commit. This rule exists because unanchored declaration substitutions silently
  changed the wrong rule twice: `.related-article-card` in Batch 41 and
  `.comparison-table td` in Batch 42.

**Reports put everything in the message body.** Whatever a prompt asks a report
to show (diffs, file listings, commit messages, command output, test results)
must appear in the message body itself. Tool output is not visible to the person
reviewing the report, so "printed in my tool output above" does not count as
shown. If something is too long to include, say so and ask before abbreviating;
never summarise a diff or file that was asked for in full.

## Stack
Vanilla JavaScript SPA. No frameworks, no build step, no bundler. Core files:
- `index.html`: the SPA shell and all page content (home, about, settings, contact,
  privacy, the articles list, the reference table). Pages are sections toggled by a
  `.active` class via `showPage()`.
- `css/styles.css`: all styles, including the dark mode token system.
- `js/core.js`: SPA router, settings, study-quiz data (`CYRILLIC_DATA`), article
  metadata (`ARTICLE_META`, `ARTICLE_ORDER`), dynamic SEO/schema injection, and audio
  playback (`playPronunciation`).
- `js/articles.js`: the `ARTICLES` array. Each article is one object: `id` (slug),
  `title`, `relatedArticles` (3 slugs), `content` (an HTML template literal).
- `js/article-scripts.js`: article-page interactivity: the quiz engine
  (`QUIZ_CONFIGS`, `initArticleQuizzes()`), the copy-paste tool, embedded mini
  quizzes, a separate audio function (`playAudio`), and all per-article interactive
  feature logic (printable chart, cursive engine).
- `netlify/edge-functions/`: server-side Deno edge functions. Currently one function,
  `head-rewrite.ts`. Deployed automatically with each deploy, Deploy Previews
  included.
- `scripts/`: dependency-free node generators run by the Netlify build command
  (netlify.toml): generate-article-heads.js (which writes both
  `netlify/lib/article-heads.ts` and `netlify/lib/page-heads.ts`, committed) then
  pre-render.js. The articles/ output directory and `articles.html` (the /articles
  listing document) are gitignored deploy artifacts, never committed.
- `scripts/images/`: Pillow (Python) generators for five comparison images:
  `make_ukrainian_image.py`, `make_belarusian_image.py`,
  `make_bulgarian_image.py`, and the two Serbian ones, `make_serbian_image.py`
  and `make_serbian_letters_image.py`. Run by hand, never by the build. Each
  resolves the repo root from its own path and writes into images/, so it can
  be run from any directory. The `/scripts/*` 404 rule in _redirects
  keeps them off the live site.
  `scripts/images/layout.py` is the shared layout helper: `baseline_row()` draws
  mixed fonts on one baseline using Pillow's `anchor="ls"`, and
  `stacked_row_lines()` implements the row-308 rule, where every band in a row
  shares one ink-top line set below the deepest ink in that row. New or rebuilt
  image scripts import from it and must not reimplement either rule.
- `scripts/cursive/`: the cursive alphabet data (S1 shapes, S2 stroke evidence,
  the stroke plans) and its hand-run generators. INTERNAL: never served (the
  `/scripts/*` 404 rule covers it). The build runs none of the generators that
  write files, but it does load `build-strokes.js` (and through it `output.js`)
  to check the data: the two JSON files agree, every stroke plan passes its
  evidence checks, and the generated stroke table is current. So both modules
  must stay safe to load with no harness present. See "Cursive data
  (scripts/cursive/)".
- `downloads/`: the printable worksheets (PDF). SITE. See "Downloads
  (/downloads/)".
- `audio/`: the 33 letter pronunciation files (MP3), referenced from
  `CYRILLIC_DATA` in `js/core.js`. They are human recordings of the letters'
  sounds by a professional voice actor the owner commissioned through Upwork,
  under a work-for-hire contract that transferred all rights to the owner;
  `a.mp3` was re-recorded by the same voice actor on 2026-07-17 (a299be5), as
  confirmed by the owner. This is the source for the site's "real recorded
  audio" wording, and the Russian keyboard's "Letter sounds" plays the same
  clips.
- `images/`, `sitemap.xml` (static, hand-maintained, uses an `xmlns:image`
  namespace).

Cross-file gotchas:
- **Audio is triggered in two places:** `playPronunciation()` in core.js (study quiz
  and chart) and `playAudio()` in article-scripts.js (article pages). Changes to
  audio behavior usually need to be applied in both.
- **The fixed nav's height has one source:** `--nav-height` (74px: the 70px bar
  plus its 4px bottom border) on `:root` in `css/styles.css`, and
  `.nav-container` derives its height from it. In-page anchor targets clear the
  nav through `scroll-margin-top: calc(var(--nav-height) + 12px)` in one rule
  (`#article-content h2[id], #article-content h3[id], #print-controls`, the
  history-of-cyrillic contents headings and the chart's print row); any new
  anchor target must be added to that rule's selector. `scroll-padding` on the
  root is deliberately not used:
  it would also change the quiz's focus scrolls. A load with a hash
  (`showArticle` in `js/core.js`) switches smooth scrolling off until its scroll
  is done, waits for the window load event, finishes the article card's 0.6s
  `fadeIn` entrance animation if it is still running (its transform shift is
  not corrected by scroll anchoring), then scrolls instantly and restores smooth
  scrolling, so the target lands clear of the nav (ledger row 380). Only that
  animation is finished; normal loads keep the fade-in, and the contents links
  keep their smooth scroll.
- Per-page meta, canonical, Open Graph, Twitter, and Article JSON-LD schema are
  injected dynamically by core.js based on the active page (`injectArticleSchema()` /
  `removeArticleSchema()`), plus the article BreadcrumbList. Both removal paths look
  the blocks up by `id` (`article-schema`, `breadcrumb-schema`), so any JSON-LD
  without one of those ids can never be removed or replaced on render.
- **The shell carries no BreadcrumbList.** One `index.html` serves six SPA routes
  and is the template for every emitted document, so any trail baked into it is
  wrong for at least five of them. Articles
  carry exactly one, with `id="breadcrumb-schema"`, emitted by
  `scripts/pre-render.js` and replaced one for one by `injectArticleSchema()`.
  The build asserts both: zero BreadcrumbList objects in `index.html`, exactly one
  per emitted article and inside that id. The site-wide WebSite and Organization
  blocks in the shell are separate and unaffected. The shell carries no
  SoftwareApplication block: the one it had until Batch 70 could never qualify
  for Google's rich result (that needs ratings or reviews the site does not
  have), carried two properties outside schema.org's definitions for the type
  (`targetProduct`, `browserRequirements`) and rode along on every article and
  standalone page. Do not reintroduce application markup site-wide.
- **No backslash escapes inside `onclick` attributes in article content.** Use a
  typographic apostrophe (U+2019) in share labels, never `\'`. pre-render.js copies
  the content template literal as written, while core.js assigns the evaluated
  string through `innerHTML`, so an escape makes the attribute differ between the
  static page and the hydrated DOM. The build enforces this, and also that each
  article has exactly four share handlers (`copyArticleLink`, `shareToBluesky`,
  `shareToReddit`, `nativeShare`), each passing its own slug, 112 in total, and
  that every `onclick` in every emitted page parses as JavaScript.
- **Share labels may differ from the article title; listing labels may not.**
  The build fails unless each `/articles` listing `<h3>` in index.html equals
  its article's title (`scripts/pre-render.js`, the listing check after
  `LISTING_LABELS`). The only exceptions are the shorter labels listed in
  `LISTING_LABELS` (`history-of-cyrillic`, `how-to-type-cyrillic`), and an
  entry that equals the title fails too. Share labels are not compared with the
  title. Batch 56 Phase 1 checked all 27 articles and found 6 differing labels, on
  `lost-letters`, `belarusian-alphabet`, `bulgarian-alphabet`,
  `montenegrin-alphabet`, `history-of-cyrillic` and `how-to-type-cyrillic`. Every
  one of the 6 was never the article's title field at any commit in the file's
  history, so a difference is not, by itself, evidence of a stale label.

## Hosting and deployment (current: Netlify)
- Served by **Netlify**, fronted by **Cloudflare for DNS only**.
- Deploys **automatically whenever a commit lands on `main`**. Under the ruleset
  below that means merging a pull request: the merge is the deploy, and it is a
  release action (see "Release actions and work environment"). It is
  atomic, so there is no partial-upload problem (this is a change from the old GitHub
  Pages manual-upload era; ignore any older guidance about uploading files together).
- **Branch protection.** A repository ruleset on `main` requires a pull request and
  the Netlify Deploy Preview check (`netlify/dapper-axolotl-1f65df/deploy-preview`)
  to pass, and blocks force-pushes and deletion, with no bypass list. That blocks
  ordinary direct pushes to `main`, so every change reaches production through a PR
  whose preview built. It does not protect against a compromised admin credential,
  which can change the rules or merge a PR, and any tool holding the `gh` login has
  that power. GitHub Actions are disabled for the repo.
- **Routing. There is no `/*` catch-all.** `_redirects` has an explicit rewrite
  for each of the seven SPA routes: `/<route> /index.html 200` for six of them,
  and `/articles /articles.html 200` for the listing, which has its own emitted
  document (see "The /articles document"). `scripts/pre-render.js` fails the
  build if that set does not match `VALID_PAGES` in `js/core.js` exactly, so the
  two cannot disagree without failing the build. Articles are
  not listed: `articles/<slug>.html` is a real file and Netlify serves an HTML file
  at its extensionless path by default, so `/articles/<slug>` resolves with no rule.
  Everything matching no rule and no file gets a real 404 from `404.html`, which
  Netlify picks up automatically for a `404.html` at the site root.
  (A `/* /index.html 200` catch-all held this together until Batch 50. It was
  removed because it answered every unknown URL with the homepage shell at 200,
  which made each one a soft 404 and, worse, served the AdSense script and fired a
  real ad request on screens Google's publisher policy calls dead ends.)
- **Adding a new SPA page:** add it to `VALID_PAGES` in `js/core.js` AND add a
  `/<name> /index.html 200` line to `_redirects`. The build fails if the two
  disagree, so a forgotten rewrite is caught before deploy rather than becoming a
  404 on a real route. It also needs a `PAGE_META` entry in `js/core.js` (the
  build asserts `PAGE_META` keys equal `VALID_PAGES`) and its key added to
  `EXPECTED_KEYS` in `scripts/page-meta.js`, whose fail-closed parser rejects any
  other entry count.
- **Why the `.html` article redirect lives in the edge function.** Both places
  could do it: `_redirects` would need 28 forced rules, one per slug, generated at
  build time. The edge function needs none, because it already imports the
  generated `HEADS` map and can test a slug against it, so the redirect set tracks
  the article set with no second list to keep in step. That is a maintenance
  argument, not a capability one: no measurement in Batch 50 showed `_redirects`
  unable to do the job.
- **`404.html` rules.** No ad script (error and dead-end screens carry no ads:
  never the Journey tag, and no AdSense string), no canonical, `noindex, follow`,
  and its pre-paint theme snippet byte-identical to the one in `index.html`. All
  four are asserted by the build.
- **Post-deploy check after any routing change.** Confirm all 28 article URLs
  return 200 with their pre-rendered body, not the shell. Extensionless resolution
  is default Netlify behaviour that the article URLs depend on, and it is not
  something this repo controls, so it is checked rather than assumed:
  `curl -s -o /dev/null -w "%{http_code} " https://cyrilica.com/articles/<slug>`
  for each slug, and confirm one body contains `data-prerendered=`. Also confirm
  `/articles` returns 200 with the listing document (one `<h1>Articles</h1>`, no
  `id="home-page"`) and `/articles.html` returns a 301 to `/articles`.
- **Served files.** Netlify publishes the repo root (`publish = "."`), so every
  committed file is public unless blocked. Any new file at the repo root, and any new
  top-level folder, must be classified SITE (needed by visitors or crawlers) or
  INTERNAL (docs, scripts, build inputs, generated data). INTERNAL paths are added to
  the 404 block at the top of `_redirects` in the same commit. Netlify splats only
  work at the end of a path, so a new root file needs its own named rule. Blocking is
  case-sensitive while static files are served case-insensitively; case variants are
  an accepted residual risk because the repo is public and only the committed
  spelling is discoverable. An encoded slash also bypasses the directory denies
  (`/scripts%2Fpre-render.js` and `/netlify%2Flib%2Farticle-heads.ts` were served
  at 200 in the Batch 69 audit). That is accepted for the same reason: the repo is
  public and holds no secrets. If the repo ever goes private, neither bypass is
  acceptable any more, and the fix is a publish directory: `publish` pointing at a
  build output folder that holds only SITE files, so the site serves what is copied
  in rather than blocking known internal paths.
- **Downloads (/downloads/).** A SITE folder of committed PDFs, today the six
  cursive worksheets linked from russian-cursive. Every name carries a version
  (`...-v1.pdf`), so a changed file ships under a new name, which is what makes
  the `/downloads/*` rule in `_headers` safe: `Cache-Control: public,
  max-age=31536000, immutable`, plus `X-Robots-Tag: noindex` so the PDFs stay out
  of search and the article that links them is what ranks. `/downloads/*` is in
  the edge function's `excludedPath`, because a PDF viewer asks for byte ranges,
  and the PDFs are not in the sitemap. The files come only from
  `scripts/cursive/build-worksheets.js`, copied in by a reviewed batch. The build
  (`assertDownloads()`) fails unless, while the folder exists, every file is a PDF
  with a `-v<N>` name under 512 KB, the `_headers` rule holds exactly those two
  values, the edge exclusion is present, no `_redirects` rule answers first, and
  every article link to a download names a file that is there and carries the
  `download` attribute. Each link fires `worksheet_downloaded` with `file` and
  `paper`.
- **Content containers.** Any list or table a reader should see must be static HTML
  in articles.js, guarded by a pre-render assertion. Scripts attach to existing
  markup; they do not build readable content into empty containers.
- **Navigation controls are links.** Controls whose purpose is navigating to a
  crawlable page or URL are real `<a href>` elements in the served HTML. Actions
  (opening settings, starting a quiz round, toggling state) stay `<button>`. Any
  in-app link handler returns early through `isModifiedClick()` so browser-native
  link behaviours pass through. The article prev/next bar is asserted in
  pre-render.
- **History entries.** showPage, showArticle and showArticleIndex push a history
  entry by default. Any code reacting to a URL the browser has already changed
  (popstate) must pass { push: false }. Pushing on Back/Forward erases forward
  history and records page views the visitor never chose. Article links push
  nothing: the full page load they trigger adds the one entry itself.
- **Article links load full pages.** Every in-app link into an article (the
  listing, links inside articles, related cards, previous and next, the homepage
  quick-start strip) goes through `navTo`, `navToArticle` or `navigateArticle`,
  which hand the slug to `loadArticle()` in `js/core.js`: a full document load of
  `articlePath(slug)`, the one builder of an article's clean URL (the history
  entry `showArticle` pushes uses it too). Nothing is shown or pushed first.
  Journey by Mediavine places its in-article units, video player and related
  units only on a document load, so an article swapped in place got none
  (ledger row 372). Every other route stays in place: the shell routes, the
  in-app listing, article to listing, quiz and Settings, and Back/Forward
  between those entries. `showArticle` still renders an article on a direct load
  (`handleInitialURL`) and on popstate. The shell's own article view is
  unreachable in production: every article link calls `loadArticle`, which
  assigns the prerendered URL, and `showArticle`'s only callers are the load
  replay, `handleInitialURL` and popstate, so it keeps an `<h2>` title over
  `<h2>` sections (ledger row 396) until that view is removed. Modifier clicks
  still fall through to the browser. GA4 counts one page view per article load,
  from the load itself.
- **Cloudflare caches JS, CSS, and media files (the А audio swap required a purge).**
  After a push, a hard refresh or Cloudflare purge may be needed to see changes. If a
  code change appears not to have taken effect, suspect cache before suspecting the
  code, and verify the function actually loaded (check it in the browser console)
  before re-editing. Measured on 2026-11-30 (ledger row 396): `/css/styles.css`,
  `/js/*.js` and the article documents come from Netlify's edge with
  `Cache-Control: public,max-age=0,must-revalidate` and an ETag, and Cloudflare
  does not proxy them (DNS only), so a browser revalidates on every load and a
  page can mix old and new files only on the one load that straddles a deploy.
- **Byte comparisons against a Deploy Preview.** Netlify injects one badge
  block into every Deploy Preview document, and production never carries it.
  Strip it before comparing preview and production bytes. Two forms have been
  seen. Until 2026-10-22 the block's second line was blank; since then it
  holds an HTML comment ("This div is automatically inserted by Netlify for
  all Deploy Preview URLs."), and the block has moved a few lines down the
  document. Match it anywhere in the document, with the comment optional:
  `<div data-netlify-deploy-id="HEX" data-netlify-site-id="UUID"
  data-vcs="github" style="position:fixed">` newline, two spaces, an optional
  `<!-- ... -->`, newline, `  <script async src="/.netlify/scripts/cdp"></script>`,
  newline, `</div>`, newline. Require exactly one match per preview document
  and none in production. Record the deploy id from the badge: it also proves
  which deploy served the page.

### Solved history: the SPA 404 problem (do not reintroduce)
The site was previously on GitHub Pages, which served `404.html` for every non-file
path and returned a 404 HTTP status to crawlers. Google saw 404s and indexed almost
nothing for months despite all the content existing. Migrating to Netlify on
2026-05-22 (the `/* /index.html 200` rule) fixed this; indexed pages jumped from 1 to
23 within a week. That catch-all was retired in Batch 50 and replaced with explicit
route rewrites plus a real 404 page, with build assertions that fail if a declared
SPA route loses its rewrite or an article loses its emitted file. Lesson carried forward: when something is checkable (Search Console,
config files, live behavior), check it rather than reasoning from general claims like
"Google handles JavaScript fine." Those leftovers have since been cleaned up: the GitHub-era `404.html`, the `CNAME`
file, and a dead `sessionStorage.getItem('redirect')` check in core.js whose matching
relay script no longer existed. All removed June 2026. The `404.html` at the repo root
today is not that file: it was written in Batch 50 and is served for paths that match
no rule and no file on disk.

### Solved history: the shell breadcrumb Google displayed (do not reintroduce)

A BreadcrumbList listing Home, About, Contact was added to `index.html` on
2026-02-13 in `df27e39` ("Further SEO optimization") and never edited again. It
had no `id`, so neither removal path in core.js could see it, and because
pre-render.js uses index.html as its template every one of the 27 article pages
shipped it alongside the correct `id="breadcrumb-schema"` trail. Both blocks were
present and valid in the static HTML and in the rendered DOM on all 27, with the
generic one first in document order, and Google displayed "cyrilica.com > About >
Contact" on live result pages for at least two articles. Found 2026-10-06 and
removed in Batch 54. Why Google chose that block over the correct one was not
verified; only that it was present and first. Nothing in the codebase read or
depended on the generic shell block: no build needle, shell constant or
edge-function match targeted it or its distinctive Home, About, Contact content.

### Solved history: the share-button apostrophe escapes (do not reintroduce)

Found 2026-10-10: 16 share-button `onclick` attributes across 4 articles were
broken by an escaped apostrophe in the title label. pre-render.js copies the
content template literal as written while core.js uses the evaluated string, so
one backslash level is resolved in the hydrated DOM and not in the static HTML.
`montenegrin-alphabet`, `cyrillic-letters-not-in-russian` and
`kazakhstan-latin-transition` used `\'` and were invalid after hydration, which is
the state users click in; `letter-yo-story` used `\\'` and was invalid only in the
static HTML. Fixed in Batch 56 by replacing the escape with U+2019 so no backslash
remains, plus the build assertions described above.

## Edge function (first server-side logic)

`netlify/edge-functions/head-rewrite.ts` intercepts every 200 text/html response
and rewrites head tags before they reach the client: the canonical (set to the
actual request path), the robots meta (switched to `noindex, follow` for
`/contact`, `/privacy`, `/about`), and, for `/articles/<slug>` paths, the `<title>`
and `<meta name="description">` (set to the per-article values so each article has
unique raw-HTML head content instead of the identical shell head), and, for the
six non-home SPA routes (`/articles`, `/about`, `/contact`, `/privacy`, `/terms`,
`/settings`), the title, description, og:title, og:description, og:url,
twitter:title, twitter:description and twitter:url, set to the values `showPage()`
applies on render (`PAGE_META` in `js/core.js`, via `netlify/lib/page-heads.ts`),
and, on the
homepage only, three hreflang alternates (COUPLING 4 below). 301 responses
and non-HTML assets pass through untransformed. Fail-open: if transformation errors,
or an article slug is not found, the original response is returned unchanged.

Why it exists: non-rendering crawlers (Bing confirmed 2026-07-14) index raw HTML
before JavaScript runs. The static canonical link in index.html's head said
`https://cyrilica.com` for every URL. The inline script right after it corrects it
for rendering browsers but is invisible to raw-HTML crawlers.

Three canonical layers that must stay consistent:
1. Edge function -- rewrites raw HTML per request (non-rendering crawlers).
2. Inline head script, right after the canonical link in index.html -- corrects on
   page load (rendering browsers).
3. `core.js` dynamic injection -- updates on SPA navigation within a session.

CRITICAL COUPLING 1: the function string-replaces ten tags in index.html's head
byte-for-byte: the canonical link, the robots meta, the title, the description,
og:url, og:title, og:description, twitter:url, twitter:title and
twitter:description (the title, description, og and twitter constants are
byte-for-byte match targets for the shell's tags, as are the matching needles in
`scripts/pre-render.js`; `DEFAULT_TITLE` and `DEFAULT_DESC` in `js/core.js`
carry the same title and description text and nothing checks them). If those
tags change, update the match strings in `head-rewrite.ts` or the function
silently stops working.
`scripts/pre-render.js` asserts nine of those ten strings, all but the robots
meta, occur exactly once in `index.html` (its nine head `T` needles) but does
not compare them to `head-rewrite.ts`.

CRITICAL COUPLING 2: the per-article title and description come from
`netlify/lib/article-heads.ts`, generated from js/articles.js by
`scripts/generate-article-heads.js`. The manual regeneration step is RETIRED:
the Netlify build command regenerates it on every deploy (and pre-render.js
cross-asserts it against a fresh derivation, failing the build on drift).
Regenerating locally after editing an article title or opening paragraph is
still good hygiene so the committed copy stays truthful, but deploys no longer
depend on it. Same coupling class as COUPLING 1. The
generator derives title and description with the identical logic core.js uses on
render, so raw HTML and rendered agree exactly; it HTML-escapes the values and skips
(with a loud warning) any article whose first paragraph could diverge from the
browser (block-level tag or unknown entity), leaving that article on the shell head.
The data is a TypeScript module imported normally by head-rewrite.ts (not a JSON
import), so a data-file problem cannot fail the module load and regress the
canonical / robots rewrites. It lives in netlify/lib/, not netlify/edge-functions/,
because Netlify treats every file in the edge-functions directory as its own
function entry point (this is the mistake that broke the first b4cf079 deploy).
`netlify/lib/page-heads.ts` is the same class of artifact for the six non-home
SPA routes: the same generator writes it from `PAGE_META` in `js/core.js`, which
`scripts/page-meta.js` reads as text and never evaluates. That parser is
deliberately fail-closed: it accepts only the exact shape the literal has today
(one entry per line, bare key, title, desc and url as single-quoted literals with
no backslash or embedded quote, home using the DEFAULT constants, exactly the
seven keys it lists) and fails the build on anything else, so a reformat of
`PAGE_META` is a deliberate change to the parser as well. pre-render.js asserts
the artifact equals `PAGE_META` (decoded) and that `PAGE_META` keys equal
`VALID_PAGES`. `PAGE_META` stays the single source of truth for those heads; the
artifact is derived, committed, and regenerated on every deploy. Titles there use
` | Cyrilica` as the separator (Batch 70), never an em-dash.

CRITICAL COUPLING 4: `HREFLANG_HOME` in `head-rewrite.ts` is the homepage's half
of a reciprocal hreflang pair (en, es and x-default, x-default being the English
homepage). The other half is emitted on `/es` by `scripts/pre-render.js` from
the `alternates` field of its entry in `scripts/standalone-pages.js`. The build
asserts each of those exact tags appears once in `head-rewrite.ts`. The tags are
inserted after the canonical only when the path is the homepage, and fail open.
They must never go in `index.html`: it is the shell for six other routes and the
template for every emitted page, so they would land on all of them. The build
asserts `index.html`, `404.html` and every emitted page other than `/es` carry
none.

## Article pre-rendering (deploy-time)

Every push, the Netlify build command (netlify.toml) runs
scripts/generate-article-heads.js then scripts/pre-render.js. The pre-renderer
reads index.html as the template and emits articles/SLUG.html (flat files: a
SLUG/index.html directory layout makes Netlify 301 the extensionless URL to the
trailing-slash form, adding a redirect hop on every indexed article URL) for all
28 articles: per-article head (title, description, canonical, og and twitter),
article body in the DOM, prev/next, related-articles grid, and Article plus
BreadcrumbList JSON-LD with id="article-schema" / id="breadcrumb-schema" so the
JS render replaces them instead of duplicating. Those ids are load-bearing: a
block without one is never replaced. The pre-renderer parses the emitted JSON-LD
and fails the build unless each article has exactly one BreadcrumbList object and
it sits inside id="breadcrumb-schema", and unless index.html has none. Netlify
serves these real files at their extensionless paths (there has been no /*
catch-all since Batch 50), so crawlers get full article content in raw HTML. The
homepage and utility pages stay SPA-shell (their content is already static in
index.html). The /articles listing has its own document; see "The /articles
document" below.

Fail-loud by design: every template replacement is an exact-match assertion and
any mismatch fails the build, which keeps the last good deploy live. This is a
deliberate coupling to index.html markup structure: shell changes that touch the
generator's needles break the build loudly and the needles must be updated.

Each emitted page carries data-prerendered="SLUG" on body. handleInitialURL in
core.js checks it and skips hiding the article view on boot (no flash);
everything else, including the full showArticle re-render and ArticleScripts
init, runs exactly as on a shell page.

Emitted articles are self-contained documents: the generator strips every other
route's section (home, the articles listing, about, settings, contact, privacy,
terms), wraps the article in a <main> landmark, and makes the article title the
document's only <h1>. Rationale: each URL should return a document that
represents that URL; before this, all 28 files shared a byte-identical block
that was 60% of their text under a heading structure whose only h1 was the
homepage's. Consequence for the SPA: core.js boot code is null-guarded (the
on / setToggle / setDisplay helpers), and showPage / showArticleIndex fall back
to a real page load (window.location.assign) when a route's section is absent.
On shell routes every element exists, so those guards are no-ops there.
Article-to-article navigation is a full page load, like every in-app link into an
article (see "Article links load full pages").

The edge function is unchanged and verified no-op on pre-rendered pages: their
heads no longer contain its byte-for-byte match targets, so every replace
misses safely. That includes the /articles listing document. It still does real
work for the homepage, utility noindex, and the six SPA routes that are
rewritten to the shell. The `/articles` entry stays in its `VALID_PAGES` copy and
in `page-heads.ts`, where it is the parity record the listing document's head is
asserted against.

### The /articles document

`scripts/pre-render.js` also emits `articles.html` at the site root, and
`_redirects` rewrites `/articles` to it (`/articles /articles.html 200`), with a
forced `/articles.html /articles 301!` so the file's own path is not a duplicate
at 200. A forced 301 on a rewrite target does not affect the rewrite: `/` and
`/index.html` already pair the two the same way.

It is built from `index.html` like an article: the head needles set to the
`/articles` entry of `page-heads.ts` (asserted equal to `PAGE_META.articles`),
home and About through Terms cut out, `#articles-page` active and wrapped in
`<main>`, the listing heading `<h2>Articles</h2>` emitted as `<h1>Articles</h1>`,
and Articles marked active in the nav. The listing is copied from `index.html`
byte for byte (asserted), so `index.html` stays the one place it is edited. The
empty, hidden `#article-view` is still emitted and asserted. Since ledger row 372
the listing's links load articles as full pages, so nothing on this document
opens an article in place any more; removing the view would be a separate
cleanup. The duplicated closing `</div>`
pair after the listing in `index.html` (ledger row 364) is dropped from this
document only. `#articles-index h1` shares the `h2` rule in `css/styles.css`, so
the page looks as it did. The build asserts one `<h1>`, one `<main>`, no other
route's section, equal `<div>` open and close counts, the head, the nav state,
the 28 listing links, no BreadcrumbList and no `data-prerendered`, plus the
routing rules and the `.gitignore` entry.

Scope: a directly loaded /articles now has a visible h1 and a main landmark,
with or without JavaScript, and its raw HTML is the listing alone. The listing
reached in-app from the homepage or any other shell route is still the shell's:
it uses the shell's h2 and has no main (ledger row 367). This does not fix
accessibility on every navigation path.

`/articles` stays in `VALID_PAGES` and the router is unchanged. On the listing
document, the header link to Articles and browser Back and Forward stay in
place; listing links load the article as a full page (see "Article links load
full pages"), and Home and the other shell routes are real page loads, as they
are from an article.

**The listing check.** The build parses the listing in `index.html` and asserts
that its order is `ARTICLE_ORDER`, each href equals its `navTo` slug, its
categories are the `ARTICLE_META` sections in order, every label equals the
article's title except the entries in `LISTING_LABELS` in
`scripts/pre-render.js` (an entry must be in use and must differ from the
title), and every blurb and category description is non-empty plain text.

## Standalone pages

A standalone page is an indexable URL that is not an article and not an SPA
route. There are three: `/teachers`, `/es` (the Spanish quiz) and
`/russian-keyboard` (the Russian keyboard, below).

**Where they live.** `scripts/standalone-pages.js`, build time only. Each entry
carries `slug`, `title`, `description`, `h1`, `keySentence`, `published`,
`modified`, `breadcrumbName` and `bodyHtml`. The file is never served
(`_redirects` answers `/scripts/*` with a 404) and never loaded by a browser, so
the copy costs no runtime bytes. `js/articles.js` stays articles only.

**How they are emitted.** `scripts/pre-render.js` builds them from the same
`index.html` template as articles, reusing the same head needles. Three
`cutBetween` calls remove the home section, the whole articles page (listing,
article view, back links, tool CTA, related grid, prev/next bar) and about
through terms. What survives is the nav, the pre-paint theme snippet, the theme
toggle, the footer and the three core scripts. The page's content goes in where
those sections were, inside a single `<main>`. Output is `<slug>.html` at the
site root, gitignored beside `articles/` and rebuilt on every deploy.

**They stay out of the router.** `slug` must never enter `VALID_PAGES` in
`js/core.js`. Two things break if it does. `handleInitialURL()` looks up
`getElementById(pageName + '-page')` and would hand the document to
`showPage()`, which calls `removeArticleSchema()` and resets the title,
description, og, twitter and canonical to the shell defaults, with no
`PAGE_META` entry to restore them. And the build asserts that the `_redirects`
shell rewrites match `VALID_PAGES` exactly, so adding the slug there forces a
`/<slug> /index.html 200` rule, which serves the SPA shell at that URL and
destroys the only reason the page exists. For the same reason the content
container is `id="<slug>-content"`, never `id="<slug>-page"`, and it carries
`class="page-content active"`, because `.page-content` is `display: none`
without `active` and the page would render blank with JavaScript off.

**They stay out of the edge function.** `/<slug>` and `/<slug>.html` go in
`excludedPath` in `netlify/edge-functions/head-rewrite.ts`, not in its
`VALID_PAGES` copy. The static file already carries its own canonical, robots,
title, description and JSON-LD, so the function has nothing to add and one thing
to get wrong: an unknown path gets its robots meta rewritten to `noindex`, and a
standalone page inherits `index.html`'s `index, follow` tag byte for byte.
Excluding it also keeps that `VALID_PAGES` copy an exact mirror of `js/core.js`.

**Plain hrefs only.** Nothing on a standalone page may call `navTo`,
`navToArticle`, `showPage` or `showArticle`. `showArticle` reads
`#article-view` unguarded and throws on a document that has no article
containers; `showPage` resets the head. The build asserts the page body has no
router call, and no `onclick` attribute except the exact values the entry lists
in `allowedOnclick`. `/es` allows `selectAllGroups()`, `clearAllGroups()` and
`checkAnswer()`, because core.js wires those three quiz buttons only through
their `onclick`. `onchange` follows the same rule, counted strictly and
permissively: none in `<main>`, except on a page with `settingsPanel`, which
may carry exactly the five quiz toggles' values, read at build time from
`index.html`'s Settings page. The router-call ban has no exception. Links out
of the page through the inherited nav and footer are fine: those call
`showPage`, which finds no section and falls back to
`window.location.assign`.

**Lists.** The global reset at the top of `css/styles.css` removes the browser's
list padding and `.content-text` does not restore it, so `css/styles.css` gives
every `ul` and `ol` inside `.content-text` on a page whose body carries
`data-standalone` the same 30px left indent article lists get (selectors
`body[data-standalone] .content-text ul` and
`body[data-standalone] .content-text ol`). Without it, outside list markers are
painted left of the card's content box and clipped at its edge. The
`data-standalone` body attribute is therefore also a CSS hook: do not rename or
remove it.

**Media.** Video and images a standalone page embeds live in `media/<slug>/`,
committed as inputs, not build output, and every filename carries a version
(`quiz-demo-wide-v1.mp4`). A changed clip ships under a new name, so the bytes
behind a URL never change, which is what makes the immutable `Cache-Control` in
`_headers` for `/media/*` safe. `/media/*` is also in `excludedPath` in the edge
function: a video is fetched with byte-range requests and a function that
rewrites the response body cannot pass a 206 and its `Content-Range` through.
The build asserts, off the emitted bytes, that every `src` and `poster` exists
on disk and is within its limit (1.5 MB for video, 50 KB for a poster), that
each video element carries `muted`, `loop`, `playsinline`, `preload="none"` and
numeric `width` and `height`, that none carries `autoplay`, and that the edge
exclusion, the caching rule and the absence of any matching `_redirects` rule
are all in place. `autoplay` is banned rather than discouraged: it begins the
download before any script can decide and `prefers-reduced-motion` cannot stop
it, so playback is started from the page's own inline script, which also means a
visitor who asked for reduced motion downloads no video at all and sees the
poster plus a Play button. Where two clips exist for two widths, the breakpoint
lives in exactly one place, the CSS media query; the script asks the layout
which element is visible rather than keeping a second copy of the number.

**Demo clips.** The `/teachers` clips are regenerated with one command,
`scripts/demo/make-demo.sh <output-dir>`, which launches a throwaway headless
Chrome on 127.0.0.1, records both widths against production, encodes them with
AVFoundation, makes the posters, and verifies the holds, the rest at the end and
the loop seam. It needs four things: Google Chrome, `swift` from the Command
Line Tools, `node` and `python3`, and it checks for them before it starts. There
is no ffmpeg and nothing to install. None of these tools ever deletes or
overwrites a file, so give the script a fresh or empty output directory each
run; if anything it would write is already there it refuses before Chrome
starts. It writes to the directory you give it and never into `media/`, so
copying the output in under the next version number stays a deliberate step.
Nothing under `scripts/demo/` is referenced by the build or served:
`_redirects` answers `/scripts/*` with a 404.

**Serving.** `<slug>.html` at the root is served by Netlify at `/<slug>` at 200,
and at `/<slug>.html` at 200 as well, so `_redirects` carries a forced
`/<slug>.html /<slug> 301!`. The trailing-slash form needs no additional rule,
based on Netlify's observed behavior for file-backed paths
(`/articles/getting-started/` returned a 301 to `/articles/getting-started` on
production on 2026-10-19). Verify that `/<slug>/` redirects to `/<slug>` on the
Deploy Preview for every new standalone page.

**Dates.** `published` and `modified` are the local date of the commit that adds
or changes the page. The build asserts that `modified` equals the JSON-LD
`dateModified` and the page's `lastmod` in `sitemap.xml`, so the three cannot
drift. Adding a link to a standalone page from the footer is not body copy, so
it does not bump any other page's `lastmod`.

**JSON-LD.** Two blocks, `id="page-schema"` (a `WebPage`) and
`id="page-breadcrumb-schema"` (a two-step `BreadcrumbList`, Home then the page).
The ids deliberately differ from the article ones, because
`removeArticleSchema()` deletes `#article-schema` and `#breadcrumb-schema`.

**Inbound links.** Set by `inbound`. The default, `'footer'`, is for an English
page with no nav entry: the footer link and one contextual link are how readers
and crawlers reach it. The build asserts the footer link appears exactly once in
`index.html`, exactly once in `404.html` and exactly once in every emitted
document, and that the contextual link appears exactly once in the About
section. A page with its own footer (`chrome`) is checked for exactly one
`href` to the page in that footer instead. `'language'` is for a page in
another language (`/es`); see "Language entry (/es)" below. The always-visible
homepage line it replaced (`lang-switch`) is retired, and the build asserts it
appears nowhere.

**Per-page options.** All optional, all defaulting to what `/teachers` has
always had, which is why `/teachers` is emitted byte for byte as before: `lang`
(the `<html lang>`, asserted on every emitted document), `schema` (`inLanguage`,
`audience` on or off, the `about` name and description), `breadcrumbHomeName`
(default `Home`; `/es` uses `Cyrilica`), `chrome` (replaces the English nav
list, logo link, theme and menu labels and footer; the build fails if any
English chrome survives), `quizPage`, `groupTitles`, `inbound`, `inboundLabel`,
`footerLabel`, `alternates` (hreflang, see COUPLING 4), `allowedOnclick`,
`settingsPanel` (the /es settings panel, below), `pageScripts` and
`guardedLetterTools` (both below). `/russian-keyboard` uses the last two.

**Page scripts (`pageScripts`).** A page's own scripts, as root-relative paths
to files directly in `js/` (`['/js/name.js']`), so the dependency guard and the
AdSense and free-text scans read them. Each is emitted as a plain classic tag,
`<script src="/js/name.js"></script>` with no `async`, `defer` or `type`,
directly after `/js/article-scripts.js` on that page only, so it runs after the
three core scripts in document order. The script loading contract is unchanged
and ignores it. "Page scripts passed": every listed file exists, sits directly
in `js/`, is not a core script and is listed by one page only (checked before
anything is emitted); on its page the tags follow `article-scripts.js` directly,
in order, each once; and its path appears in no other document, `index.html` and
`404.html` included.

**Letter tools on a standalone page (`guardedLetterTools`).** `true` opts a page
into the checks the articles' letter tools get: every Cyrillic letter in
`<main>` inside a guarded element, `lang="ru"` outside the quiz's own grids
and letter (the same function the quiz pages run); `BUTTON_LABELS` entries
that name the page with `page: slug` instead of `article:` checked on its
`bodyHtml` exactly as on an article; and no `aria-label` there carrying
Cyrillic. An entry naming a page that has not opted in fails the build. The
page's label spans are counted apart from the articles', whose guard totals
cover article content only. Any other value than `true` fails the build.

**Pages that carry the quiz.** A page that declares `quizPage` may contain
`id="reference-container"`, which is banned on every other standalone page. It
must then carry every id in `index.html`'s quiz block (the char-reference card
through `#quiz-container`, read from the shell at build time, not hand-listed)
exactly once, except `settings-btn`, which must be absent; exactly one
`char-reference` element; the six study groups, checked by the same function as
`index.html`, with the page's titles and its display value for every letter;
and no same-page `href="#..."` in `<main>`, because core.js's popstate handler
would send the next Back press to the English homepage. Never ship
`#reference-container` without `#start-btn`: `updateStartButton` reads it
unguarded and the throw aborts the rest of core.js. Answer tables are checked
against what core.js does (`assertAnswerTable`), for the English quiz (each
`CYRILLIC_DATA` roman) and for every `quizPage` (display value plus extras),
both with `ANSWER_VARIANTS` included: every key a real letter; every value
non-empty, trimmed and lowercase; no value accepted for two letters (the
existing Ы/Й `y` is the one exemption); no value a proper prefix of another for
the same letter, since Auto-Submit would fire early. A page may not repeat a
shared variant in its own table. Every string key must exist in core.js's
`QUIZ_STRINGS_EN` with exactly the same placeholders, and the serialised object
may contain no `<`. A page's answer table and runtime strings live only in its
`quizPage` in `scripts/standalone-pages.js`.

**The Spanish page (/es).** Launched without native-speaker review, by decision:
Spanish copy is corrected after launch from live feedback, as plain copy edits
in its entry in `scripts/standalone-pages.js` (dates, sitemap `lastmod` and
IndexNow as for any body change). The quiz's audio paths in `CYRILLIC_DATA` are
relative (`audio/a.mp3`), so `/es` must only ever be served at that flat path:
from `/es/` every sound would request `/es/audio/...` and fail, and `/es/` would
be a duplicate URL. The build asserts no `_redirects` rule serves `/<slug>/`
with a 200; that Netlify actually redirects `/es/` is checked on every Deploy
Preview, not assumed.

**The /es header.** `/es` opens like the homepage: a `<header>` with the
homepage's `logo-display` (guarded, see below; its Л span calls
`burstConfetti(event, this)`, which is in `/es`'s `allowedOnclick`), the
approved H1 as `<h1 class="subtitle">`, and a `site-description` that is
exactly the `keySentence`. The H1 is the page's only `<h1` and visible, unlike
the homepage's `sr-only` one; the build accepts it bare or with
`class="subtitle"`, and the `keySentence` must still appear exactly once.
`.subtitle` sets `font-weight: 400`, so the h1 is not synthetically bolded
(Bebas Neue is loaded at 400 only) and matches the homepage's subtitle.

**Language entry (/es).** Set by `inbound: 'language'`. Two links, no
redirects, and hreflang unchanged (COUPLING 4). First, a quiet footer link,
`<a href="/es" hreflang="es" lang="es">Quiz en español</a>` (`footerLabel`),
last in `footer-links` in `index.html` and `404.html`, so through the template
on every English document; `/es`'s own footer does not carry it. Second, a
homepage link, `<p class="lang-suggest"><a href="/es" hreflang="es"
lang="es">Practicar en español</a></p>` (`inboundLabel`), in the HTML for
everyone but hidden by
`.lang-suggest` in `css/styles.css` and shown by `html.lang-es .lang-suggest`.
A small script after the theme script in `index.html`'s pre-paint `<script>`
adds `lang-es` to `<html>` when `navigator.languages[0]` (falling back to
`navigator.language`) matches `/^es(-|$)/i`. Only the primary language counts,
and it runs before layout, so showing the link never shifts the page. The
script is part of the template, so every emitted page (articles, `/teachers`,
`/es`) carries it too. That is harmless and deliberate, not stripped: the
class is read by the `.lang-suggest` rule alone, and only the homepage has
that element. It sits outside the theme script, so `404.html` (which does not
carry it) still matches the theme script byte for byte. The build asserts the
footer link once in the footer of `index.html`, `404.html` and every English
emitted page, and no other `/es` link there; the suggestion once in the home
section and exactly two `href="/es"` in `index.html`; none in About or in
`/es`'s own footer; no `lang-suggest` on any emitted page; the script once in
`index.html` and in every emitted page, after the theme script, and not in
`404.html`; and `html.lang-es` exactly once in `css/styles.css`, in that rule,
with `.lang-suggest` hidden by default. The footer link, the attributes and
the inherited script are not content: they do not move any page's dates.

**Translation guards (both quizzes).** A page translator (Chrome's, or the
translate.goog proxy) rewrites the quiz as if it were prose: И shown as
"AND", y as "and", ya as "already", Cyrillic transliterated. So the six
study grids open with `<div class="reference-grid notranslate"
translate="no">`, `#current-char` and `#current-char-lower` carry
`translate="no"` and the `notranslate` class (both, since translators differ
in which they honour), and the answer in the wrong-answer and skip feedback sits
in its own guarded span (`setQuizText`). Titles, buttons and instructions
stay translatable. On `/es` every Cyrillic letter in the prose is wrapped by
`ru()` in `scripts/standalone-pages.js` (a `lang="ru"` guarded span) and
every romanization or quoted sign by `rom()`; the visible text is unchanged.
The build asserts the grid tag in the shared study-group check (so on
`index.html` and `/es`), the guard on both letter elements, and, on a page
with `quizPage` or `guardedLetterTools`, that every Cyrillic letter in `<main>`
sits inside a guarded element, which outside the grids and letter must also be
`lang="ru"`. The logo is guarded too: a translator turns CYRIЛICA into
CYRILICA. The nav logo (template, so every page; `404.html` has its own copy)
and every `logo-display` carry `notranslate` and `translate="no"` on the whole
logo, and every Л span (`class="letter-l"`) is `lang="ru"`. The build asserts
exactly one guarded nav logo on `index.html`, `404.html` and every emitted page,
every `logo-display` guarded, and every Л span `lang="ru"`. The articles'
letter tools are guarded too, under their own rules (below). Explanatory
prose is never guarded.

**Article letter tools (translation guards).** On production a translator
changed all 92 copy tiles, 21 of 33 chart letters, 22 of 33 big-letter cells
and 11 of 33 chart sounds ("И" to "Y", "g" to "gramo"). The tools in 9
articles now carry translate="no"
plus the notranslate class, listed in `ARTICLE_GUARDS`, `PARTIAL_WRAPS` and
`MINI_QUIZZES` in `scripts/pre-render.js`. Three rules:
- Whole element, when it holds only letters, a romanization or a letter
  name: `.letter-chars`, `.letter-name` and `.letter-sound` (chart),
  `.big-letter`, `.ff-letter` (false-friends and the lookalike glyphs),
  `.cursive-letter-btn`, and `.copy-glyph`, a span around the glyph inside
  each copy tile (the tile and its "Copied!" stay translatable). A whole
  guard never takes in a neighbouring space or punctuation. `.letter-sound`
  includes "hard sign" and "soft sign", which stay English by decision.
- Partial wrap, when Russian sits beside an English gloss: in
  `.letter-example` the Russian word, in `.ff-example` the Russian word and
  its romanization (two spans), F2 spacing, the gloss left translatable.
- Never guarded: prose, headings, inline examples, explanatory table cells
  and the cursive caption. Guarding follows the class list, never the
  presence of Cyrillic, and no check asks for prose to be guarded.
`lang` is `ru` except where the letter belongs to another language: each
`.big-letter` takes the language of its table row (`uk`, `be`, `sr`, `mk`,
`cnr` for С́ and З́; a cheat-sheet row naming several languages takes the
first named), and the Serbian mini quiz is `sr`. Romanizations have no
`lang`. The mini quizzes' letter spans are guarded by id, their answer
inputs carry the main quiz's four attributes, and their feedback answer is
written by `setQuizText`. `buildPrintChart` guards the cells it creates,
because a translator also rewrites nodes added after load.
The build asserts, per article: every element of each listed class guarded,
with its expected lang, text only, counts pinned; big-letter letter by
letter with its row's lang; the 92 copy tiles in their exact form, each
data-char (what is copied) equal to its glyph, no whitespace, matching the
expected tile list; both partial wraps in their exact form; F2 spacing on
every partial-wrap span in article content; no `translate="no"` in article
content outside the lists; the mini quizzes; and the guard lines in
`buildPrintChart`. A new letter tool must use a guarded class, or be added
to the lists.

**Button names (letter-announcing buttons).** A translator rewrites an
`aria-label` like any text ("Play pronunciation of А" came back as "... de
A", "Copy И" as "Copiar y"), and an attribute cannot hold a guard. So a
button whose name announces a letter takes it from its own label through
`aria-labelledby`, never from `aria-label`:
`<span id="copy-label-2" class="sr-only" aria-hidden="true">Copy<span
lang="ru" translate="no" class="notranslate"> И</span></span>`. The
instruction stays translatable; the letter is guarded with its language and
the space before it inside (F2). `sr-only` keeps the label rendered, so a
translator sees it; `aria-hidden` keeps a screen reader from reading it a
second time as text. The label goes inside the button only where no script
rewrites the button's text (the chart cards); otherwise beside it in the
same card (the lookalike buttons, whose copy button swaps its own text),
each label on its own line so its words never run into the next. Today:
the 33 chart play buttons and the 8 listen and 8 copy lookalike buttons,
listed in `BUTTON_LABELS` in `scripts/pre-render.js`. The label text counts
toward the Article schema `wordCount`, by decision. The build asserts, per
article: each listed button (counts pinned, none elsewhere) has no
`aria-label` and an `aria-labelledby` naming exactly one id that exists
once, whose element is exactly the sr-only aria-hidden label with the
expected instruction and the button's letter (its `data-letter`, or its
card's), with whitespace on both sides; no `aria-label` in article content
carries Cyrillic; and the F2 span check and the `translate="no"` total count
the label spans. A new button that names a letter must follow the same
pattern and be added to `BUTTON_LABELS`. On a standalone page that sets
`guardedLetterTools`, an entry names the page (`page: slug`) instead of an
article, and the same checks run on its `bodyHtml`. The keyboard's entry also
sets `spokenNames: true`: a key showing a digit or symbol is named by its
spoken name in a translatable `kb-name` span instead of a guarded letter (see
"The Russian keyboard"); every other entry keeps the guarded-letter rule.

**Spacing around guarded text (F2).** A translator drops a space, a comma or a
closing bracket that sits just outside a `translate="no"` span ("ANSWER:TS",
"Вisv,Нisn"), and keeps what is inside it. So guarded spans take their
neighbours in: `setQuizText` puts the space before a filled value inside its
span, and on `/es` each `ru()`/`rom()` span takes the space before it and the
punctuation and space after it, e.g. ``igual:${ru(' В ')}es${rom(' v,')}``.
The visible text is unchanged. The build fails if a guarded span in the
`<main>` of a quiz page or of a page with `guardedLetterTools` has a space
just before it or a space or punctuation just after it. On the quiz pages it
also runs `setQuizText` from core.js source on a minimal DOM for every
English and page string: the text must equal `quizString` exactly, every
filled value must be in its own guarded span, and no space may sit just before
one, outside it. (Text after a filled value is not checked; today every
placeholder ends its string or is followed by "/".)
When adding a guarded token to the prose, write the space and punctuation
inside the call.

**Answer box and screen readers (both quizzes).** `#answer-input` carries
`autocomplete="off" autocorrect="off" autocapitalize="none"
spellcheck="false"` on `index.html` and every quiz page (asserted). Both
quizzes have an `sr-only` `<label for="answer-input">`, `aria-live="polite"`
on `#feedback` and an `aria-label` on `#audio-btn` (asserted on `index.html`
and every quiz page). Every Settings checkbox on `index.html`, darkmode
included, is named by its row's `setting-label` through `aria-labelledby`
(asserted, as on `/es`); the build reads each checkbox's id and onchange by
name, in any attribute order, and fails unless every one is parsed.

**The /es settings panel.** `settingsPanel: true` gives `/es` one
`<details class="quiz-settings" id="quiz-settings">`, closed by default,
between the char-reference card and `#quiz-container`. Only one of those
cards shows at a time, so it sits under Empezar before a session and above
the quiz card during one. The summary is the `.btn .btn-settings` button;
inside are the five quiz toggles in the Settings page's markup with the
same ids and `onchange` values as `index.html`, so `loadSettings` syncs
them and the localStorage keys and `setting_changed` events are the English
page's. Each checkbox is named by its Spanish label (`aria-labelledby`).
There is no `darkmode-toggle` (the theme stays in the nav) and no
`settings-btn` (it would open the English Settings page). The build asserts
one closed panel, after the char-reference card and directly before
`#quiz-container`, with one `<summary>`; each of the five ids once, inside
it, `type="checkbox"`, with exactly `index.html`'s `onchange` and an
`aria-labelledby` that resolves to a `setting-label` element; and no
`darkmode-toggle` or `settings-btn`. It does not check the summary's
classes, the row markup, which label a toggle points at, or the label text.
Never duplicate the panel: the toggle ids must stay unique.

**The Russian keyboard (/russian-keyboard, ledger row 383).** A text box that
types Russian from the visitor's own keyboard or 47 on-screen keys, in two
layouts: phonetic (the AATSEEL student layout, with TypeIt's punctuation:
Shift+comma `;`, Shift+period `:`; the default) and standard Russian ЙЦУКЕН
(Windows KBDRU). Its entry sets `guardedLetterTools: true`,
`pageScripts: ['/js/keyboard.js']`, `schema: { audience: false }` and, as the
first line of `bodyHtml`, the blocklist div that removes Journey's video player
on desktop and mobile (other units stay; see "Page controls" under Display ads).
- **One table.** `KB_KEYS` (48 key positions: code, the US character unshifted
  and shifted, the on-screen row; `IntlBackslash`, on ISO keyboards only, has no
  on-screen key) and `KB_LAYOUTS` (per layout, code to unshifted and shifted) in
  `js/keyboard.js` are the one source for both layouts, the physical keys and
  the on-screen keys. They are strict JSON, parsed as text by
  `scripts/pre-render.js` ("Keyboard script passed"): each layout carries the 33
  letters of `RUSSIAN_LETTERS` in both cases exactly once, Ё is U+0401, no
  output is a letter outside Cyrillic, no capital sits in an unshifted slot, the
  agreed phonetic punctuation and the ЙЦУКЕН number row hold, and every position
  matches `KEYBOARD_EXPECTED` in `scripts/pre-render.js`: two 96-character
  reference strings transcribed from the Phase 1 maps, never copied from the
  script, so a layout change is a product decision made in both places. The
  page's 47 key buttons are static HTML for the phonetic layout, unshifted, and
  "Keyboard page passed" requires each to be exactly the markup the table gives,
  in order. The script rewrites a key's `data-letter`, letter and label together
  when the layout, Shift or Caps Lock changes. Each key is named through
  `aria-labelledby` (`BUTTON_LABELS`, `page: 'russian-keyboard'`): a letter key
  "Type ф", with the letter in a `lang="ru"` guarded span; a digit or symbol key
  by its spoken name in a translatable `kb-name` span, "Type 1", "Type comma",
  "Type exclamation mark". The names are `KB_KEY_NAMES` in `js/keyboard.js`,
  strict JSON that "Keyboard script passed" holds to exactly the 23 symbols
  the table puts on on-screen keys (digits are spoken as themselves); the
  script switches a key's span between the two forms as its character changes,
  and one rule (`keyboardNameSpan` in `scripts/pre-render.js`) builds the
  static markup's expected labels.
- **Physical keys.** In order: Russian input off, an IME composition (keyCode
  229, `isComposing`), a dead key, or Ctrl, Cmd or Alt held (AltGr included)
  leave the key to the browser; so does a key that already types Cyrillic (a
  Russian system layout). Phonetic letters follow the letter printed on the key
  (`event.key`), and a punctuation position is remapped only where the phonetic
  output differs from the US key, so digits and symbols stay the visitor's own;
  ЙЦУКЕН follows key position (`event.code`). Caps Lock: the on-screen Caps
  Lock is the visitor's choice and changes only when they click it; no physical
  keypress sets it. For a key Cyrilica remaps, the effective Caps Lock is the
  on-screen one or the hardware one (`getModifierState('CapsLock')`), and Shift
  inverts it, so Caps+Shift gives lowercase. A key an OS Russian layout already
  types in Cyrillic is left to the browser and untouched by either Caps Lock.
  On-screen keys follow the on-screen Shift and Caps Lock only. Esc turns
  Russian input off and only off; with input off Esc is the browser's, and the
  switch turns input on. The flash: a key the engine types lights its on-screen
  key. A key left to the browser lights an on-screen key or control only when it
  shows exactly what the browser types, and never prevents the key or types:
  Space, Backspace, Delete and Enter (NumpadEnter too) light their controls; a
  letter the OS types in Cyrillic lights the key showing it, in either case; any
  other key lights the key at its position only if that key's current character
  equals `event.key`, so a digit or symbol lights only when the on-screen Shift
  matches the physical one, and a UK or German layout's differing symbols never
  light. Nothing lights with input off, in phone mode, during a composition or a
  dead key, or with Ctrl, Cmd or Alt held. A held physical Shift and the
  computer's Caps Lock light their on-screen buttons (`kb-held`, set by
  `heldKeys` from each key event and from a pointerdown on the box, through
  `shiftKey` and `getModifierState('CapsLock')`, never stored), with the same
  eligibility: Russian input on, not in phone mode, no Ctrl, Cmd or Alt down.
  `dropHeld` clears both on the box's focusout, with input off and in phone
  mode. Neither light touches `shiftOnce`, `state.caps`, `aria-pressed` or the
  glyphs: the on-screen keys still follow the on-screen Shift and Caps Lock
  only. A Caps Lock changed while the box lacked focus shows on the next click
  in the box or keystroke. There is no window listener, because the lights
  exist only while the box has focus.
- **The engine and its modes.** Every edit goes through one insertion function
  per mode, chosen once at load by a probe and never changed. The probe types
  two letters into an off-screen textarea with `execCommand('insertText')` and
  undoes them, checks both, and gives focus, selection and scroll back in the
  same task. *Native mode* (the prototype engine in Chrome and Safari on macOS
  by the owner, the built page in headless Chrome; Firefox untested as of Batch
  B): all edits use `execCommand`, so everything is in the browser's own undo
  history and every undo path is the browser's. *Fallback mode* (if the probe
  fails): native edits still happen natively and are recorded from `input`
  events, the engine's own edits use `setRangeText`, and every undo and redo
  (keys, buttons, a cancelable `beforeinput`) is the engine's; if the browser's
  own undo acts anyway, the engine puts the text back as it knows it and then
  does its own undo. The rule that governs both: no undo path the visitor can
  reach may duplicate, corrupt or lose text. A native insertion that fails later
  is reported in the status line and the mode is kept; nothing else writes to
  the box. On a Deploy Preview host only, `?kbmode=fallback` forces fallback
  mode for testing; production ignores it. In fallback mode the engine handles
  Cmd or Ctrl+Z, Shift+Cmd or Ctrl+Z and Ctrl+Y itself, deciding by the letter
  as the browser does: `event.key` when it is a Latin letter, the key's place
  only when `event.key` is a letter of another script (an OS Russian layout),
  and never for punctuation, so QWERTZ Ctrl+Y redoes and Dvorak's Ctrl+; is left
  alone. Never assign the box's `value`: it leaves the browser's history
  pointing at text that is no longer there (the build rejects any `.value =`).
  Testing status: Firefox untested as of Batch B (above). VoiceOver on iPhone:
  waived by the owner, unverified; accessibility semantics checked in
  Chromium's tree. Tapping the on-screen keys on an iPhone in Safari: verified
  by the owner on Deploy Preview 38.
- **On-screen keys.** A pointer press keeps focus in the box (`pointerdown` and
  `mousedown` are prevented, because iOS honours only the second); a key
  activated from the keyboard moves focus into the box, restores the selection,
  types, and gives focus back. "Use my phone keyboard" (shown on touch screens)
  turns remapping off. Turning it on removes `inputmode`, hides the keys,
  disables the Russian input switch, blurs the box and shows the hint "Tap the
  text box to type."; nothing tries to open the system keyboard from script,
  because a focus from the switch's change handler does not open it on iOS. One
  tap on the box opens it. Off restores `inputmode="none"`, the keys and the
  switch, hides the hint, and focuses the box with `preventScroll`. The system
  keyboard opening on the tap: verified by the owner on production on
  2026-11-09 (iPhone, Safari): with the switch on, one tap on the text box
  opens the system keyboard, which types as itself. The switch lives in memory
  only: it never writes the stored Russian input setting, which applies again
  unchanged when it goes off, and Esc does nothing while it is on.
- **Focus.** A pointer-made change to the layout radios, the Russian input
  switch or the sound switch returns focus to the box (`preventScroll`); a
  keyboard-made change (Space, Enter, arrows) leaves focus where it is; in phone
  mode nothing refocuses. A change counts as pointer-made when a pointer event
  (pointerdown or pointerup, never mousedown alone) reached the control within
  the last 1.5 s and no key was pressed on it since. On
  landing, with `(hover: hover) and (pointer: fine)`, nothing focused, no
  `#fragment` and the phone switch off, the box takes focus with
  `preventScroll`; touch screens land unchanged. No `autofocus` attribute.
- **What the visitor types.** It lives only in the box, in a Copy they ask for,
  and, in fallback mode, in the engine's in-memory history. `js/keyboard.js` may
  not contain any string in `KEYBOARD_BANNED` (markup writers; the title,
  cookies, session storage and `document.domain`; logging; history and location
  writes and navigation; the clipboard readers; anything that loads or sends,
  `fetch(`, `sendBeacon`, `XMLHttpRequest`, `WebSocket`, `EventSource`, workers,
  dynamic import, `Image(`, `.src`; `postMessage`), run strings as code, assign
  or compound-assign a value or a location, build any element but the probe's
  one off-screen textarea, write any attribute outside `KEYBOARD_ATTRS` (the
  probe textarea's five, the mode marker, each key's `data-letter`, the Shift
  and Caps Lock `aria-pressed`, and `lang`, `translate` and `class` on each
  key's name span), name
  any hostname or URL but the one Deploy Preview pattern behind
  `?kbmode=fallback` (exactly once), or touch any `window` property beyond its
  storage, `gtag`, scrolling, `matchMedia` and `CYRILLIC_DATA`. Copy writes to
  the clipboard only inside its click handler; the page never reads the
  clipboard; with the box empty it announces "Nothing to copy" and writes
  nothing. What Copy reports is announced once by the sr-only status region
  and shown for a moment in the aria-hidden note over the Copy button (1.5 s,
  6 s for the failure wording), each message replacing the last, restarting
  the timer and ignoring a stale result; "Keyboard page passed" pins the
  note's markup. Three settings
  are stored (`kbLayout`, `kbRussianInput`, `kbSound`), each read against its
  allowed values with a default otherwise. The box sits in no form and has
  `spellcheck="false"`. The honest claim, on the page and in the privacy policy
  ("Text You Type"), is that Cyrilica's code never saves or sends the text. It
  does not cover Google Analytics or Journey, which run on the page like every
  other: no page claims the text is private.
- **Letter sounds.** Off by default. Turning them on loads all 33 clips at once,
  from the paths in `CYRILLIC_DATA`, so no request depends on what is typed; Ь
  plays at `KB_SOFT_SIGN_RATE`, which the build holds equal to the rate in
  `js/core.js`. `playAudio` is never used here: it logs and reports the letter.
- **Analytics.** Through `kbTrack(name, params)` only, against the `KB_EVENTS`
  allowlist the build parses: `setting_changed` (`keyboard_layout`,
  `keyboard_russian_input`, `keyboard_sound`, with `setting_source:
  'keyboard_page'`), `keyboard_copied` (method: button or browser),
  `keyboard_used` (input_source: physical or onscreen, once per page load) and
  `keyboard_audio_failed` (the error's name, once per page load). No event names
  a letter: a timestamped event per key would let the text be read back.
- **Layout.** The heading, controls, text box, keys and action row fit a
  1280x800 window; the prose sits below. The four letter rows hold only their
  13, 13, 11 and 10 keys, each one thirteenth of the row, and Shift, Caps Lock,
  Backspace, Delete and Enter, then Space, have rows of their own in the markup,
  so keyboard focus moves row by row as the keys appear at every width (not CSS
  `order`, which would leave focus following the markup). On phones the keys sit
  1px apart so each is at least 24px wide on a 360px screen. Keys are at least
  44px tall at every width and the box's text is at least 16px. Every `.kb-*`
  hover rule sits inside `@media (hover: hover)`: a tap on a touch screen
  leaves `:hover` stuck, and a stuck hover must never look like a switched-on
  Shift or Caps Lock. Hover is a light tint, a switched-on key is a solid fill
  with a white label, and `:active` (gold) is the press feedback on touch.
  The phone-keyboard hint sits under the controls row, hidden unless the
  switch is on ("Keyboard page passed" pins its markup). The prose below the
  tool is one card, `<div class="card kb-prose">`, which "Keyboard page
  passed" requires exactly once: on desktop only (`@media (min-width: 769px)`)
  its headings and text are capped at 700px, about 72 characters, and at
  every width paragraphs and lists sit 12px apart and list items 8px; no rule
  styles the card box. There is no ad
  sidebar, by the owner's decision (Journey's sidebar documentation could not be
  read; it answered 403), so `journey-sidebar` still appears nowhere.

**Landing scroll (both quizzes).** `startQuiz` scrolls the top of the quiz
screen to 12px below the fixed nav, instantly (the root's smooth
scroll-behavior is switched off for that one call): `#quiz-settings` on a page
that has one (`/es`, which it first closes, since left open it would fill the
screen above the quiz), otherwise `#quiz-container` (the English homepage).
The focus scroll from `nextQuestion` was unreliable on both: Chrome's scroll
anchoring could undo it when the selection card collapsed, and an answer box
only partly under the nav got no scroll at all, so the quiz could land
off-screen.

**Homepage hero on short desktop windows (ledger row 389).** Journey's sticky
unit covers the bottom of the homepage's selection card on laptop screens, so
`@media (min-width: 769px) and (max-height: 974px)` in `css/styles.css` tightens
the hero above it: no margin under the logo, line-height 1 on the heading, the
tagline's margins 2px above and 4px below, and 4px under the header. That
reclaims 23px: at 1728x910 the card's bottom moves from 825 to 802 (the
Begin Learning button's from 807 to 784). The rules are scoped to
`#home-page.active:not(:has(> #quiz-container.active))`, the landing state
only, so the quiz screen (where the header stays in the document), the other
shell routes and `/es`, which shares the hero's classes, are unaffected, and
the learning state measures exactly as before. Taller windows keep today's
spacing (975px is where the untrimmed card clears a 150px band), and browsers
without `:has()` drop the rules and keep it too. Spacing only: no font size,
copy or markup changed.

## SPA routing and canonicals

Direct-load routing: `handleInitialURL()` in core.js, for article paths, no longer
routes through `showPage()`. That was resetting the canonical to the homepage
mid-init. It now activates the articles DOM directly and calls `showArticle()`
straight away.

Deferred start: `showArticle()` returns early while `document.readyState` is
`loading`, recording the requested slug in a single pending slot and arming one
`DOMContentLoaded` listener that replays it. It has to, because `js/articles.js`
and `js/article-scripts.js` load after `core.js`, so `ARTICLES` and
`ArticleScripts` do not exist yet. Last request wins, and `showPage()` and
`showArticleIndex()` clear the slot, so an article waiting on the gap never
opens on top of a route the reader picked instead. This replaced a 100ms timer
that lost the race on 80 of 80 throttled loads, taking every per-article
initialiser down with it because the throw happened at the top of
`showArticle()`.

Script loading contract: `index.html` and every emitted article page must load
`/js/core.js`, `/js/articles.js` and `/js/article-scripts.js`, exactly once
each, in that order, as classic scripts with no `async` and no `defer`. The
order and the parser-blocking execution are what make the deferred start
correct. `scripts/pre-render.js` checks all of this on the shell and on each
emitted page, standalone pages included, and fails the build otherwise. A
standalone page's own scripts (`pageScripts`, see "Standalone pages") come
after the three and are outside this contract.

Not-found state: when `showArticle()` receives a slug not in ARTICLES, it renders a
friendly error, resets the canonical to `/articles`, hides the prev/next bar and
related-articles section, and returns without injecting schema. The success path
explicitly restores the prev/next display in case a prior not-found visit hid it.

`_redirects` 301s for retired slugs:
- `/articles/cyrillic-alphabet-chart` -> `/articles/russian-alphabet-chart`
- `/articles/cyrillic-handwriting` -> `/articles/practice-writing-cyrillic`
- `/articles/common-cyrillic-mistakes` -> `/articles/common-mistakes`
- `/articles/cyrillic-vs-latin` -> `/articles/false-friends`
- `/reference` -> `/articles/russian-alphabet-chart`
- `/articles/the-cyrillic-backwards-r-myth-why-hollywood-gets-it-wrong` ->
  `/articles/backwards-r-myth`
- `/articles/cyrillic-pop-culture` -> `/articles/backwards-r-myth` (forced,
  `301!`)

Navigation behaviors:
- Quiz-CTA buttons call `showPage('home')` and land at the top of the page (no
  `scrollIntoView`).
- `showPage('home')` while a quiz is mid-session on home calls `newSession()` to
  restore the character-selection view rather than leaving a broken mid-quiz state.

## Theme architecture (dark mode)
Toggled by the `body.dark-mode` class, persisted in localStorage under `darkMode`
(`'true'`/`'false'`). The key name is load-bearing: existing visitors' saved
preferences depend on it.

**Role tokens.** Every dark-mode rule references a token from `:root`; no
dark-mode rule carries a literal colour. Tokens are named for what a colour is
*for*, not what it looks like, so the palette can change without re-triaging 150
rules. The roles:
- surfaces, back to front: `--dark-bg`, `--dark-surface`, `--dark-raised`, `--dark-border`
- text: `--dark-text`, `--dark-text-dim`, `--dark-text-muted`, `--dark-heading`, `--dark-heading-sub`
- links: `--dark-link`, `--dark-link-hover`
- accents: `--dark-accent` (red, small accents only), `--dark-accent-2` (brand gold)
- calls to action: `--dark-cta-bg`, `--dark-cta-bg-hover`, `--dark-cta-text`
- states: `--dark-focus`, `--dark-ok`, `--dark-warn`, `--dark-bad`
- one-offs: `--dark-quiz-bg`, `--dark-shadow`, `--dark-scrim`

Light-mode brand tokens include `--dark-blue` #1A237E and `--cream` #F5F1E8. The
`--dark-` prefix on `--dark-blue` is historical: it is the brand navy, and it has
nothing to do with the dark theme.

Two rules keep the theme from drifting back: **red never fills a large area**
(it is for CTA fills, small accents and error states), and **headings take the
text colour, links take the link colour**. Before this split one token was the
heading colour, the link colour, the logo, the nav fill, the button text and the
focus ring all at once, which is what made the theme read as "red on black".

**Applied before first paint.** An inline script is the first element inside the
opening body tag in `index.html`. It has to stay there: `document.body` already
exists at that point and nothing has painted, so a saved dark preference never
shows a flash of the light theme. Putting it in `<head>` instead would mean
moving the class to `<html>` and rewriting all 150 `body.dark-mode` selectors.
Two constraints on that script: its comment must not spell the opening body tag,
because `scripts/pre-render.js` asserts exactly one occurrence of it in the file;
and the pre-render also asserts the snippet and the header toggle survive into
every emitted article, because the no-flash guarantee depends on both.

**`FOLLOW_SYSTEM_THEME`** is defined once, in that snippet, and read by
`js/core.js`. `false` (current) means a visitor with no saved preference gets the
light theme, exactly as the site has always behaved. `true` hands that decision
to `prefers-color-scheme`. Turning it on is a one-line change; the Settings
checkbox sync and the `setting_source: 'system'` analytics path are already built
and tested for it.

**One entry point.** `setTheme(dark, source)` in `js/core.js` is the only thing
that changes the theme. Both controls call it (the header button and the Settings
checkbox), so they cannot drift apart, and every change is recorded in GA as
`setting_changed` / `setting_name: 'dark_mode'` with `setting_source` naming the
control. `loadSettings()` reads the theme back off the body rather than
recomputing it, so the controls can never disagree with what is on screen.

History: the green "Matrix mode" and its rain animation are archived in git
(`git show 61e2368:docs/matrix-rain.md`). Do not reintroduce the green palette or
the rain unless asked. The palette before the Batch 45 overhaul was an AMOLED
true-black background with a single bright red accent (`#FF5C5C`); it is in git
at `5ce633d`.

## Fonts
Loaded from Google Fonts: IBM Plex Mono (base/body monospace), Bebas Neue (condensed
all-caps display font for the logo, most headings, and buttons), and Merriweather
(loaded but effectively unused). Article listing titles on the Articles page
deliberately use IBM Plex Mono for legibility rather than Bebas Neue.

## Adding an article (checklist)
A new article touches FIVE places, all using the identical slug:
1. `js/articles.js`: the article object (`id`, `title`, `relatedArticles`, `content`).
2. `js/core.js`: an `ARTICLE_META` entry (`section`, `published`, `modified`,
   `keywords`; all four required or schema injection breaks) and the slug placed in
   `ARTICLE_ORDER` in the correct category group. Bump `modified` whenever you
   meaningfully change an article's content.
   For link-only edits that wrap existing words in internal anchors without
   changing visible text or substantially restructuring navigation, leave
   `ARTICLE_META.modified` and the sitemap `<lastmod>` unchanged by default. Bump
   both dates together if the change materially alters the page's content or
   navigation. Either way, state the decision and the reason in the commit body.
   (Decided in Batch 57, 2026-10-11.)
3. `index.html`: an `.article-item` block in the right category group, at the
   position `ARTICLE_ORDER` gives it and labelled with the article's title. The
   build checks both; a deliberately different label goes in `LISTING_LABELS` in
   `scripts/pre-render.js`.
4. `sitemap.xml`: a new `<url>` entry (add an `<image:image>` entry too if the
   article has an image).
5. Nothing manual for heads or pre-rendering: the deploy build regenerates
   `netlify/lib/article-heads.ts` and pre-renders the article automatically.
   Optionally run `node scripts/generate-article-heads.js` locally to keep the
   committed artifact current.

Categories (exact strings): `Getting Started`, `Alphabet Variants`,
`History & Culture`, `Learning Tools & Resources`.

Conventions: `relatedArticles` is always exactly 3 slugs. Every link that navigates
uses a real href, never `href="#"`. The one carve-out is a control that performs an
action with no destination: the Bluesky and Reddit share buttons in each article's
share-section use `href="#"` because they have no URL for a modifier-click to open.
Three patterns:
- Article-to-article links: `<a href="/articles/SLUG" onclick="navTo(event, null, 'SLUG')">text</a>`
- Homepage quick-start strip: `<a href="/articles/SLUG" onclick="navToArticle(event, 'SLUG')">text</a>`
- Page links (about, settings, etc.): `<a href="/PAGE" onclick="navTo(event, 'PAGE', null)">label</a>`

The real href is required so right-click, middle-click, and Cmd/Ctrl-click open in a
new tab. `navTo` and `navToArticle` intercept plain left-clicks: a page link
switches the page in place, and an article link loads the article as a full page
(see "Article links load full pages"); modifier-clicks fall through to the
browser. In-article section headings are `<h2>`, quiz titles and the Table of
Contents heading are `<h2>`, quiz completion messages `<h3>` (ledger row 396).
The template's Related Articles heading is `<h2>` and its cards `<h3>`.
Comparison tables use the `.comparison-table` class with
`.big-letter` spans for Cyrillic characters (light, dark, and mobile styles exist).
`.big-letter` is a guarded letter tool (see "Article letter tools"): it carries
translate="no", notranslate and its row's lang, and its count and letters are
pinned to cyrillic-letters-not-in-russian, so a new use must also be added to
`ARTICLE_GUARDS` and `BIG_LETTER_LANGS` in `scripts/pre-render.js`.
Prefer crisp HTML card grids over raster images for text-heavy graphics; the pattern
lives in `.false-friends-grid` / `.ff-card` (false-friends article).
Articles end with the standard quiz-cta and share-section blocks; copy the
share-section Bluesky SVG verbatim from an existing article rather than retyping the
path. Images use absolute paths (`/images/file.png`), not relative (relative paths
break under SPA URLs like `/articles/name`).

Meta descriptions auto-generate from the article's first `<p>`, truncated to 155
characters at a word boundary. The opening paragraph of every article is its search
snippet; edit it with care.

**The snippet-change test.** When editing anywhere near the start of an article's
opening paragraph, the question is whether ANY character inside the first 155
changes, not whether the claim being corrected sits there. An edit that starts at
character 136 moves the snippet even if the error it fixes is at character 200.
(This was learned the hard way in September 2026: a fix to lost-letters corrected
a claim well past the cutoff, but the rewritten sentence began inside it.)

**The guard.** Compare the md5 of `netlify/lib/article-heads.ts` before and after
regenerating it, on every content change. That byte comparison is what actually
catches an unintended snippet change; the reasoning check above is a convenience,
not the protection. If the heads change and you did not intend it, rework the edit
so the first 155 characters survive. If the change is intended, record the before
and after description text so a later click-through shift can be traced to it.
**Retitles (ledger row 382).** A retitle changes `netlify/lib/article-heads.ts`
on purpose: the article's title line changes, while its description and the
related-card previews, which come from the first paragraph, do not. So the
article-heads md5 moves with every retitle and `page-heads.ts` does not. Row
382: article-heads went from `2eff666d7a812be37c91a2877ccfd2a4` to
`233bc75e18d8eca99a710909fd34bbb0` with the Glagolitic retitle and to
`d074b776c3ab1c64403ab08c55d8bdd0` with the Ukrainian one; page-heads stayed
`e073e31a9ea1dc099961840d33ccfe17`. The title field has hand-written copies
that must move with it: the `/articles` listing `<h3>` in index.html, which the
build checks against the title (or `LISTING_LABELS`), and the four share-button
labels in the article's content, which nothing checks. Future note: the
Glagolitic page is historical prose, while people searching "glagolitic script"
may want a letter chart; that search-intent question is not addressed here.


**The modified-date check.** After any content edit not covered by the link-only
default above, confirm the edited article's `ARTICLE_META.modified` in
`js/core.js` and its `<lastmod>` in `sitemap.xml` both equal the date of the
commit. The two fields move together. If one changes and the other does not, or
if either shows an older date, stop and find out why before pushing. A commit
that leaves both files unexpectedly unchanged is the warning sign.

**Why.** Nothing else verifies a date field. In September 2026 the date-bump helper
silently wrote a hardcoded 2026-09-16 for two days across 22 articles, and it only
surfaced because a commit came back with those files unexpectedly unchanged. That
was luck, not a check.

**IndexNow baseline before every production merge.** Cyrilica tells Bing (and
Yandex, Naver, Seznam, Yep; not Google) which URLs changed, through
`scripts/indexnow.js`. The list is computed by comparing production before and
after the merge, so the baseline has to be captured while production still
serves the old commit. Run `node scripts/indexnow.js baseline` before merging
and confirm the recorded `commitRef` matches the current `origin/main`. **No
production merge happens until the baseline is captured.** Baselines live in
`~/.cyrilica/indexnow/`, named `baseline-<commit_ref>.json`, and `diff` and
`submit` select the one whose `commitRef` is parent 1 of the merge commit and
refuse if none matches.

After the production checks pass, run `node scripts/indexnow.js submit
<merge-sha>` to see the classified list (CHANGED, ADDED, REMOVED, DEINDEXED,
REDIRECTED, UNEXPECTED), then, once Malc approves the list, re-run with
`--send` as its own top-level command (see "Release actions and work
environment"). Any UNEXPECTED row blocks
the send: it usually means a URL left the sitemap but is still live and
indexable, so the sitemap edit was the mistake, or a page is in the sitemap and
carries noindex at the same time. Record the response code in the batch report.
A 200 means the list was received, not that anything was indexed.

**Heading levels are invisible markup.** A heading-level change that keeps the
heading text and renders pixel-identically (ledger row 396) is invisible markup,
like the keep-together wrappers and the content marker: no `modified` or
`lastmod` bump and no IndexNow submission. The dry run still lists every page
whose bytes changed as CHANGED; record that count in the merge notes and do not
run `--send`.

**Head changes and retitles (ledger row 382).** Removing the site-wide meta
keywords tag is invisible head markup in the same sense: no bump and no IndexNow
submission. A head-only change to a page's title or description, their og and
twitter copies, or the homepage's sr-only `<h1>` takes no `modified` or
`lastmod` bump, but the affected sitemap URL is sent to IndexNow, since the
title and description are what a search engine displays. After an article
retitle, the retitled article and `/articles` take their date bumps and are
sent; a page that changes only through a Related card or a prev/next label, and
`/` through its hidden listing, takes no bump and is not sent. When a merge's
CHANGED list holds more than the URLs to send, record the dry-run count in the
merge notes and send only those URLs with `submit --urls <url,url,...> --send`,
under the same approval and as its own top-level command.

Every run that reaches the submission stage ends with one line,
`INDEXNOW RESULT: <label>`, where the label is `SUBMITTED` for 200,
`ACCEPTED_PENDING_VALIDATION` for 202, `FAILED_RETRY_REQUIRED` for any non-2xx,
timeout or network error, or `NOTHING_TO_SUBMIT` for an empty list. Record that
label. A noindex directive counts when the meta name is `robots`, `bingbot` or
`msnbot`, since those remove the page from Bing; `googlebot` does not, because
Google does not consume IndexNow.

**A failed submission must be retried by hand.** Nothing retries it
automatically, and a later batch's diff only covers what that batch changed, so
the missed URLs will not reappear on their own. On failure the script writes the
failed list to `~/.cyrilica/indexnow/failed-<timestamp>.json` and prints a
ready-to-run `submit --urls <list> --send` command; with Malc's approval, run it
as its own top-level command, never from a script. A failed
submission never blocks or reverts a batch, which is why it exits 0: it is one
search engine missing one notification, not a reason to undo verified work.

**The key.** The key is 32 lowercase hex characters and is public by design. It
exists in exactly one place, the name of the `<key>.txt` file at the repo root,
and the script derives both the key and its `keyLocation` from that filename, so
the served file and the submitted key cannot drift apart. **That file must
contain the key and nothing else: no trailing newline, no BOM, no whitespace.**
Create it with `printf '%s'`, never `echo`, and check afterwards that it is
exactly 32 bytes. Before sending, the script fetches the live key file and
requires its body to equal the key byte for byte with no trimming; that check is
deliberately stricter than Bing may be, so it fails visibly on a doubtful key
file rather than sending and hoping. No build check validates this file, so that
preflight is what prevents an avoidable invalid-key submission. It does not
replace the API's own answer: if a 403 comes back anyway, the run reports it
like any other failure.

**Junk URLs in Search Console (ledger row 382).** The 2026 exports list URLs
such as `/articles/cyrilica.com/articles/...` and `/articles/cyrilica-com...`,
nested up to 85 deep, that were minted outside the site (no commit ever linked
them), were served 200 by the old `/*` catch-all until 8b588ce on 2026-10-05,
have been real 404s since, and are left alone.

**Homepage and /articles lastmod.** Bump the home `<lastmod>` in sitemap.xml
whenever visible homepage body copy changes, and the `/articles` `<lastmod>`
whenever visible listing copy on /articles changes, in the same push. Both live in
index.html: the homepage is `#home-page`, the listing is `#articles-page`, which
the build copies into `articles.html`.

**The ledger.** Audit findings, fixes and their sources are tracked in the
audit ledger at https://claude.ai/artifact/M46nX3e969NgxikPqtVWQD. "A source
cited in the ledger" below means a source named in one of its rows.

**The claim guard.** A CLAIM is anything a reader could check and find false:
facts, rankings, causes, dates, counts, statements about what people do, feel or
notice, and interpretations of a work stated as fact ("the film uses X as Y").
Every claim added or reworded by a commit needs a source in that commit or an
existing source cited in the ledger. OPINION is an evaluative word in the site's
own voice ("memorable", "worth a look") that is not presented as consensus. It
needs no source and is logged as OPINION. A commit that removes or replaces an
unsourced claim must not add any new claim without a source in the same commit.
Attributing a view more widely than the source does is a claim error: "scholars
say" when the source says "others", or "known for" when the source describes a
criticism. Standard dictionary glosses of common words are covered by
Wiktionary, cited once in the ledger. A statement about where or how a word is
used still needs its own source.

**The claim table.** Every Phase 2 report includes a claim table: each sentence
the draft adds or rewords, classified as SOURCED (cite it), TRUE BY
CONSTRUCTION, OPINION, NOT A CLAIM or UNSOURCED. A draft with any UNSOURCED row
does not ship. This applies to wording Claude.ai suggests, not only to wording
you write.

**Gates.** If an instruction says to show something before doing it, treat it as
a STOP and wait for approval. When unsure whether something is a gate, stop.

## Interactive features

**Printable chart generator** (russian-alphabet-chart): `buildPrintChart()` and
`printChart()` in article-scripts.js. The `@media print` block in styles.css is the
only print CSS in the project. Output is one page; forces light-mode rendering even
in dark mode. GA event: `chart_printed`. The cells it builds carry the cards'
translation guards (see "Article letter tools" above).

**Cursive stroke-order** (practice-writing-cyrillic): `CURSIVE_STROKES` in
article-scripts.js is the single source of truth for the six letterform paths
(т и ш л м д). Engine uses rAF stroke-dashoffset animation with a moving pen-tip
dot, applied to SVG paths in a `skewX(-10)` group for cursive slant. GA event:
`cursive_animation_played`. Sources and
evidence for the letterforms: т and д: shape derived from the Wikimedia Commons
Russian cursive chart (public domain); stroke order checked against the
Middlebury Institute Russian handwriting guide, with inferred joining movements
recorded in the Batch 71 evidence ledger. и, ш, л and м: shape checked against
both sources and passing. Stroke order checked against the Middlebury guide: и, л
and м pass; ш is provisional, because the guide shows no direction arrows on its
stems. None is yet verified by a native speaker; corrections are deliberate
one-path edits in `CURSIVE_STROKES`.

**The cursive widget factory.** The engine is `initCursiveWidget(prefix,
strokes, opts)` in `js/article-scripts.js`; each article that carries a widget
calls it once from its `ArticleScripts` entry. practice-writing-cyrillic calls
`initCursiveWidget('cursive', CURSIVE_STROKES, { initial: 'т', descenders: ['д']
})`. `prefix` scopes every id the widget reads from its markup
(`<prefix>-picker`, `-stage`, `-letter-group`, `-caption`, `-replay`, `-slow`,
`-guide-descender`) and every id it generates (`<prefix>-dot-start`,
`<prefix>-path-N`, `<prefix>-dot-tip-N`), so two widgets on one page cannot
collide. `strokes` is the widget's stroke table; both options are required:
`opts.initial` is the letter preselected on load (drawn statically, caption left
as the HTML placeholder) and `opts.descenders` the array of letters that show
the descender guide (empty if none). Classes are shared (`.cursive-stroke`,
`.cursive-letter-btn` and so on), so every widget takes the same stroke widths.
The engine reads no geometry: the viewBox, guide lines and slant live only in
each widget's markup. Under prefers-reduced-motion, selecting a letter shows the
finished letter and starts no animation. Replay (labelled Watch again on
russian-cursive) always animates, because pressing it is an explicit request to
see the stroke order. This is intended design; keep it for every widget.

**Adding a cursive widget.** (1) Markup in the article's content, copied from
practice-writing-cyrillic with every id renamed to the new prefix; its own
viewBox, guide `<line class="cursive-guide" .../>` elements and letter-group
`transform`. (2) A stroke table named `CURSIVE_STROKES_<NAME>` in
`js/article-scripts.js`, in the same one-entry-per-line grammar, inside the
CURSIVE STROKE ORDER section. (3) One call, `initCursiveWidget('<prefix>',
CURSIVE_STROKES_<NAME>, {...})`, from the article's `ArticleScripts` entry. (4)
A line in `CURSIVE_WIDGETS` in `scripts/pre-render.js` with the article slug,
prefix and table name. (5) The article's `.cursive-letter-btn` count in
`ARTICLE_GUARDS`. Missing any of (1) to (4) fails the build. A second table that
repeats letters in the same coordinate system as `CURSIVE_STROKES` is two copies
that can drift; share the table instead unless the coordinates differ. A
generated table (the russian-cursive pattern, below) adds a stroke plan per
letter and a frame, and its build check also pins the widget's viewBox and
letter-group transform to the frame.

**Russian cursive page** (russian-cursive): the full 63-form chart, a ten-letter
widget and the worksheet downloads. The chart is a `<picture>`: the narrow image
(`images/russian-cursive-alphabet-chart-narrow-v2.png`, 720 x 2965) for 768 px
and below and the wide one (`images/russian-cursive-alphabet-chart-v2.png`,
1600 x 1368) otherwise, the `<source>` and the `<img>` each carrying its own
`width` and `height` so each variant reserves its own space. It is not
lazy-loaded, because it starts inside the first viewport at 1280 x 900 and
390 x 844. Chart images carry the layout version in their names, so a
regenerated chart ships under a new name and a cached copy is never stale. The
widget, `initCursiveWidget('cursive-ru', CURSIVE_STROKES_RUSSIAN, { initial:
'т', descenders: ['у', 'ц', 'щ'] })`, draws и й л м п т ц ч щ у, and its Replay
control reads "Watch again". Its table is never edited by hand:
`scripts/cursive/build-strokes.js` generates it from `shapes.json`,
`stroke-plans.json` and `stroke-frame.json` (viewBox 0 0 240 240, baseline 139,
x-height 100, letter group `translate(57.58, 0) skewX(-22.5)`, which restores
S1's own slant), and it is pasted in unchanged. `assertCursiveTableDerived()` in
`scripts/pre-render.js` fails the build unless the table is that output byte
for byte and the widget's viewBox and transform equal the frame's. The
practice-writing-cyrillic widget keeps its hand-drawn `CURSIVE_STROKES` until
its own migration batch.

**The stroke-path build check** (`assertCursiveStrokes()` in
`scripts/pre-render.js`, run on every build right after the articles are parsed,
before any page is emitted). It is driven by the `CURSIVE_WIDGETS` registry, one
entry per widget: article slug, id prefix and stroke-table name. It fails closed
if the number of cursive stage svgs (`class` containing `cursive-stage`) in
`js/articles.js` differs from the registry length; if any `<prefix>-stage` is
not exactly once in the file and inside its own article; if
`initCursiveWidget('<prefix>', <TABLE>,` is not called exactly once per entry,
or the total number of calls differs from the registry length; or if any stroke
table (a declaration named `CURSIVE_STROKES` or `CURSIVE_STROKES_<NAME>`) is not
in the registry. It reads each registered table as text, never evaluating it,
and fails closed on any line that is not a comment, an entry, a stroke (`{ d:
'...', optional: true|false, label: null|'...' }`) or a closing bracket. Per
widget, it takes the geometry the browser uses from the files that define it:
the viewBox and the letter group's transform from that widget's markup, the
stroke widths of `.cursive-stroke` and `.cursive-stroke--opt` and the round caps
and joins from `css/styles.css`, and buildGroup's class line, which ties
`optional` to the second class. Each widget prints its own pass line, and a
registry line follows.

The structural check: each stage svg may hold only `<line class="cursive-guide"
.../>` elements and exactly one empty `<g id="<prefix>-letter-group"
transform="..."></g>` whose only attributes are `id` and `transform`, in that
order, so a wrapper `<g>`, an inline `style` or a second group fails. In
`js/article-scripts.js`, the string `letter-group` may appear only in the
CURSIVE STROKE ORDER section, and that section (which runs to the end of the
file) may not contain `transform` (comments included), `.style.translate`,
`.style.rotate`, `.style.scale`, `.style =`, `cssText`, `setAttribute('style'`,
`.style[`, `setProperty(`, `setAttributeNS(` or `setAttribute('viewBox'`. This
is a text check: it stops direct writes in the widget code, but not indirection,
such as a helper defined above the section that the widget calls with the group,
or code elsewhere that reaches the group through a selector that never names
`letter-group`. Avoid both. Because the script check covers everything from the
CURSIVE STROKE ORDER header to the end of js/article-scripts.js, add new article
scripts above that section, not below it. The build also fails if any rule whose
selector names `cursive-stroke`, `cursive-stage` or `cursive-letter-group`, or a
widget's generated ids (`#<prefix>-path-N`, `#<prefix>-dot-...`), the two stroke
rules included, sets a property the check does not model: a stroke width, cap or
join beyond the ones read, `transform`, `translate`, `scale`, `rotate`,
`vector-effect` or `d`. It still does not see a rule that reaches the paths
through some other selector (`svg path`); avoid that, or extend the check. It
asserts, per widget: the `.cursive-letter-btn` letters inside that widget's
picker (`<div id="<prefix>-picker">` to its first `</div>`, which must hold no
other div) and the table's keys are the same set, with duplicates checked only
within the widget, so two widgets may both offer т, and every
`.cursive-letter-btn` in the file sits in some registered picker; every `d` uses
only absolute M, C, L and Z, starts with M, and gives each command exactly its
own count of plain numbers (2, 6, 2, 0; no implicit repeats), separated only by
SVG whitespace (space, tab, LF, FF, CR) or commas, since a browser rejects a
path or transform holding a no-break space; and every stroke stays inside the
viewBox once drawn. For the last, it maps every point through the group
transform (the rightmost function acts first, so skewX before translate), takes
each cubic's exact x and y range from its endpoints and the roots of its
derivative in (0, 1), and widens it by half the stroke width times the
transform's stretch (1.0154 for skewX(-10), so 3.554 for the 7-wide stroke and
2.539 for the 5-wide one). Round caps and joins add nothing beyond that. The
pass line prints the values read and the tightest clearance on each edge. It
checks geometry, not letterforms: a path that parses and fits can still be the
wrong letter. The pen-tip and start dots are circles, not strokes, and are not
checked.

**Localisation seam** (js/core.js): `window.QUIZ_PAGE`, read once into
`QUIZ_PAGE`, is the only per-page localisation input core.js accepts. It is
generated from a standalone page's `quizPage` and emitted in that page's head,
before the core scripts, and it is absent on every English document.
`quizString(key, values)` returns the page's string or the English default from
`QUIZ_STRINGS_EN` and fills `{placeholders}`; it covers the five quiz strings
and the two theme toggle labels. `setQuizText(el, key, values)` writes the
same string into an element with each filled value in its own
`translate="no"` span; the wrong-answer and skip feedback use it, and its
`textContent` must always equal `quizString(key, values)`. `displayRoman(ch)`
returns the page's display value or the `CYRILLIC_DATA` roman, and
`acceptedAnswers(ch)` the display value plus the page's extras plus the shared
`ANSWER_VARIANTS`, lowercased. `ANSWER_VARIANTS` (the curly quotes phones type:
“ ” for Ъ, ’ ‘ for Ь) is the one list of answers every page accepts; a
`quizPage` must not repeat it. `CYRILLIC_DATA` is never modified. With
`QUIZ_PAGE` absent, every string must render byte-identically to before and
every letter must accept exactly its one roman plus its `ANSWER_VARIANTS`; any
change to the seam has to prove both on the English homepage.

**Reduced motion.** `prefersReducedMotion()` in core.js is the one JS check of
`prefers-reduced-motion` for the quiz and the articles. `scrollBehavior()`
uses it, `createConfetti`
(correct answers), `burstConfetti` (the logo Л; it still returns true so the
link works) and article-scripts.js's `quizConfetti` return early when it is
true, and the cursive animation's local `prefersReduced()` calls it.
article-scripts.js loads after core.js (the script contract asserts the
order), so the helper is always defined there. Two other places read the
setting on purpose: the global `@media (prefers-reduced-motion: reduce)` block
in `css/styles.css`, and the `/teachers` demo clip, which keeps its own
`MediaQueryList` so it can react when the setting changes.

**Alphabet chart cards** (russian-alphabet-chart): the full card is the audio tap
target (`button` elements, `.letter-card` class, dark mode handled). No separate
Listen buttons. The 33 cards are in standard alphabetical order (А Б В ... Э Ю
Я): "Chart order passed" in `scripts/pre-render.js` asserts that the cards, in
document order, equal `RUSSIAN_LETTERS`, the same list the set check uses. The
filters only hide cards, so Vowels Only and Consonants Only keep that order
(Ъ and Ь show only under All Letters), and the print chart reads the same
cards in document order. Inside the keep-together wrapper the parts run
`#alphabet-controls`, `#alphabet-grid`, `#letter-legend`, `#print-controls`:
the print row sits after the legend, so the first cards come straight after
the filter row (ledger row 376).

## Cursive data (scripts/cursive/)

Three layers, kept apart on purpose:
1. **Shapes** (`shapes.json`): all 63 written forms (30 capitals, 33 lowercase;
   the 63-form school-handwriting reference omits written capitals of Ъ, Ы and
   Ь) in S1's own coordinates, shape only, with no stroke order or pen
   direction. S1 is `source/Russian_Cursive_Cyrillic.svg`, the Wikimedia Commons
   file kept exactly as downloaded (public domain; provenance in
   `source/source.txt`). `rules.json` is the per-letter table decided by hand:
   which S1 subpaths make each form, how their segments chain, each piece's
   role, what is dropped and why, and the ambiguities.
2. **Stroke evidence** (`evidence.json`): what S2 (the Middlebury guide, page 1)
   shows for each form, in our own words: stroke numbers, each segment as
   ARROWED, FORCED or OPEN, joining marks, the S1/S2 structure comparison and the
   classification (ANIMATE-READY, PARTIAL-INFERABLE, PARTIAL-STATIC). S2 is
   evidence only: nothing from it is traced, cropped, embedded or copied, and
   its terms carry no statement (`evidence-source.txt`).
3. **Animation data**: each widget's stroke table in `js/article-scripts.js`,
   in that widget's own coordinate system, derived from layers 1 and 2 by a
   reviewed batch.

Why separate: shapes are S1's facts and regenerate from the source; evidence
records what a reference shows and changes only when it is re-read; animation
is a decision that combines both. One source of truth applies to shapes: a new
table that repeated a shape in the same coordinates would be a second copy.

**Regenerating.** `node scripts/cursive/extract.js` rebuilds `shapes.json` from
the source file and `rules.json` with fixed thresholds (merge, snap, smoothing
and straight-piece rules, all listed in the file's meta and logged per form). It
is deterministic (two runs are byte-identical), checks the source's sha256, and
fails closed unless every S1 subpath is in exactly one form and every segment is
used once or dropped with a checked reason; `--check` confirms the committed
file is current. extract.js caps smoothing: a node keeps its corner if smoothing
it would move any piece more than 0.25 S1 units from its geometry after snaps,
measured cumulatively, and the run fails (writing nothing) if any piece ends
over the cap. A form's keepFree list in rules.json names free chain ends that
are never snapped, so S1's own gap there is kept exactly (used only for the
stem-2 tips of И and Й). `node scripts/cursive/build-chart.js` reads
`shapes.json` and `layout.json` (x-height, S1's 22.5 degree slant, cell size,
version) and writes the chart's HTML block, a page holding it and the chart PNG
(headless Chrome on 127.0.0.1, throwaway profile) into
`~/.cyrilica/harness/cursive/chart/`, or the folder given with `--out`, which
must be under `~/.cyrilica/harness/cursive/`. With a `narrow` entry in
`layout.json` it also renders the small-screen variant (layout version 2: device
scale 1, narrow page 720 px). It refuses any other destination, the repo
included, unless given `--allow-output-outside-harness`, and never overwrites:
raise `version` in `layout.json` for new names. Its output goes live only by
being copied into the site in a reviewed batch, never by the generator writing
there. The generators that use Chrome share `chrome.js` (127.0.0.1 only,
throwaway profile, no network, `--disable-gpu`, because GPU raster made the
same page come out as one of two PNGs). build-chart.js, build-strokes.js and
build-worksheets.js share `output.js`, the harness-only output rule; extract.js
does not use it, and by default writes `scripts/cursive/shapes.json` in the
repo.

**Stroke plans** (`stroke-plans.json`, read by `build-strokes.js`). For each
animated letter, its strokes as S1 pieces in drawing order, each with a reverse
flag. Every step names the evidence.json record it follows and copies its text
word for word. ARROWED and FORCED are copied from evidence.json; JOIN marks an
entry or exit piece (S1 inks the joins that S2 shows as dotted lines, and they
are kept, as for т); INFERRED marks a move evidence.json does not record, with
a reason. The climb up the first stem of и and й is INFERRED and stays labelled
so unless stronger stroke-order evidence appears. A plan may split a piece only
where another piece of the form starts or ends on it, and one step may cite
several consecutive segments when a single piece draws them all.
build-strokes.js fails closed unless every evidence segment is cited in order,
every piece is drawn, every second drawing sits in a step marked as a retrace,
consecutive pieces meet within 0.01 S1 units, the stroke count matches the
evidence, and every letter fits the frame's viewBox with integer, non-negative
coordinates. It is deterministic; `--check FILE` confirms a file holds the
table, and `--report` prints each letter's clearance.

**Worksheets** (`build-worksheets.js`, spec `worksheets.json`). Prints the
cursive worksheets as US Letter and A4 PDFs (headless Chrome, tagged PDF), one
document per set in the spec. Trace rows take any of the 63 forms, with numbered
start dots only for letters whose stroke plan validates: a letter with no entry
in `stroke-plans.json` gets no dots, and an entry that fails validation stops
the run. Word rows are printed type only, because shapes.json holds isolated
letterforms, not verified joined writing; a spec asking for a cursive word model
fails. Row height comes from the case (capital rows from the capital height),
the layout from the paper size, and a page that does not fit fails instead of
clipping. Output goes only to the harness; the PDFs reach `downloads/` by a
reviewed copy, under their versioned names.

**The build check.** `assertCursiveData()` in `scripts/pre-render.js` requires
both JSON files to parse, each to hold exactly the 63 forms (no duplicates, and
none of the capitals Ъ, Ы and Ь that the reference omits) and the two to agree
on the set. `assertCursiveTableDerived()` (see "Russian cursive page" above) also
requires the generated stroke table to be current.

## Dependency and tool supply-chain safety
- Prefer Node built-ins, browser APIs and tools already approved for this repo.
  Cyrilica has no package dependencies, and that is deliberate.
- No new package, global tool, Homebrew formula, pip package, npx or npm exec run,
  downloaded binary, remote script, browser extension or third-party GitHub Action
  without Malc's explicit approval BEFORE installation or execution, whether for
  the site, a build step or a local test harness.
- An AI suggestion (from CC, Claude or ChatGPT) is never evidence that a package is
  real or trustworthy.
- Before asking for approval: verify the exact name and version on the official
  registry; independently find the official source repository or website and
  confirm it links back to that package; check publisher and release history,
  version age (normally at least seven days), download history, typosquatting,
  install scripts, notable transitive dependencies and advisories; explain why
  built-ins are not enough.
- Never substitute a similarly named package when the intended one is unavailable.
- Read-only audits never install or execute unreviewed software.
- A read-only audit may download reference data and official documentation into
  its task folder under `~/.cyrilica/research/` (see "Work files" in "Release
  actions and work environment"), never executable content, and records each
  source. If a site's terms of use forbid saving its content, view it only and
  save nothing; delete any copies already made.
- The dependency guard, its list of approved imports, and the Netlify build
  settings (netlify.toml, NPM_FLAGS, the build command, the publish directory) must
  not be weakened or changed without Malc's explicit approval. Any change touching
  them is called out as the first item of the report that proposes it, with its
  diff, so it cannot pass unnoticed inside a larger change. A passing build cannot
  prove its own checks were not weakened in the same change.
- Applies to planning recommendations as well as to code.
- Automated requests (scripts, harness tools and one-off commands alike) identify
  themselves by the site's public name, for example "Cyrilica research script
  (cyrilica.com)", never by a personal address or other personal detail.

**The dependency guard** (`assertNoDependencies()`, the first thing `main()` in
`scripts/pre-render.js` runs, so it runs on every Deploy Preview and production
build). It is an accidental-dependency guard, not a malware scanner. It fails the
build if any `package.json`, `npm-shrinkwrap.json`, `package-lock.json`,
`yarn.lock`, `pnpm-lock.yaml`, `bun.lockb`, `bun.lock` or `node_modules` appears
anywhere in the repo (everything except `.git`). It reads every `.js`, `.mjs`,
`.cjs` and `.ts` file outside `.git` with a small lexer that skips comments,
strings, template text and regular expressions, and allows only three kinds of
module: Node built-ins (with or without `node:`), relative paths, and the one
type-only `import type ... from "@netlify/edge-functions"` in
`netlify/edge-functions/head-rewrite.ts`. It recognises `import ... from`
(including multiline and `import type`), side-effect `import "x"`,
`export ... from`, `export * from`, `require("x")` and `import("x")`. It fails
closed: `require(` or `import(` with anything but one string literal,
`createRequire`, `module.require`, `process.binding`, a URL specifier (`https:`,
`http:`, `npm:`, `jsr:`, `data:` or any other scheme but `node:`), and any
`import`, `export` or `require` token it cannot classify all fail the build. There
is no exceptions list; a new legitimate form means changing the guard, under the
rule above.

One directory is exempt besides `.git`: `.netlify` at the repo root, and only
there (a `.netlify` anywhere else is walked like any other folder). Netlify
restores its own build cache into it before the build command runs, including
its Deno edge-function tooling with a `node_modules` folder and `.js` files, and
the first Batch 69 Deploy Preview failed on exactly that. The skip covers both
the package-file check and the source scan. Two safeguards cover the
accidental-dependency bypasses the exemption would otherwise open: the build
fails if git tracks any file under `.netlify/` (`git ls-files -z -- .netlify`,
failing closed if git is unavailable or the command fails), and it fails any
relative specifier that resolves, from the importing file's folder, into the root
`.netlify/` or through a `node_modules` path segment. They protect against those
identified bypasses (a committed file hidden under `.netlify/`, a relative load
into `.netlify/` or `node_modules`); they are not a guarantee that nothing can
ever read or run files in that cache.

Its limits, which are why it is not a malware scanner:
- It reads source text for module loading and nothing else. It does not judge
  what an allowed module does: `child_process`, `https` plus `eval` or
  `new Function`, or a relative file that someone pasted in, all pass.
- It runs after Netlify's automatic install, so it cannot stop an install-time
  script that already ran. `NPM_FLAGS = "--ignore-scripts"` in `netlify.toml` is
  the backstop for that: it stops npm lifecycle scripts during an npm install; it
  does not stop packages being downloaded, does not stop their code running if a
  build script imports them, and does not apply if Netlify picks Yarn, pnpm or Bun.
- It cannot protect a local machine where something was already installed.
- The same change it would catch can remove it, hence the reporting rule above.

## Security and analytics
- Hash validation regex before querySelector, a `VALID_PAGES` whitelist, and a
  `safeGetNavLink()` helper.
- Google Analytics events: quiz_started, question_answered (result, character
  and streak on a correct answer; result and character on an incorrect one),
  question_skipped, quiz_reset, setting_changed, chart_printed,
  cursive_animation_played, worksheet_downloaded, letter_audio_played (letter,
  audio_source: chart or lookalike), letter_audio_failed (letter, audio_source,
  error: the error's name) and lookalike_used (letter, action: listen or copy).
  The Russian keyboard sends setting_changed (keyboard_layout,
  keyboard_russian_input, keyboard_sound; setting_source keyboard_page),
  keyboard_copied (method), keyboard_used (input_source, once per page load) and
  keyboard_audio_failed (error, once per page load), all through its allowlist
  (see "The Russian keyboard").
- **No free text to analytics.** Events carry what happened (a result, a
  letter, a setting), never what a visitor typed: the answer box takes anything,
  a name or an email address included. The incorrect-answer event used to send
  the typed answer as `user_answer`; ledger row 368 removed it. "Analytics free
  text passed" (`ANALYTICS_FREE_TEXT` in `scripts/pre-render.js`) fails the build
  if `user_answer` appears in `index.html`, `404.html`, any emitted page or any
  script in `js/` (every `.js` file there, read from the folder at build time,
  so a new script is scanned with no list to update). `typed_text`,
  `selected_text` and `clipboard_text` are banned the same way. A new event
  parameter that could carry typed text must not be added; add any such name to
  `ANALYTICS_FREE_TEXT`.
- **Consent Mode defaults (ledger row 386).** GA4's inline script in
  `index.html`, after `function gtag` and before `gtag('js')` and
  `gtag('config')`, sets two Consent Mode defaults and then pushes Journey's
  `default_consent` event. First, all four consent types (`ad_storage`,
  `ad_user_data`, `ad_personalization`, `analytics_storage`) are denied for
  the 32 regions in `CONSENT_REGIONS`: the EU 27, IS, LI, NO, GB and CH, the
  EEA, the UK and Switzerland that Google's EU user consent policy covers.
  Second, all four are granted with no region, which applies to every visitor
  outside that list. Each sets `wait_for_update: 500`. The order matters:
  Google applies a default only if it is set before any command that sends
  measurement data (`config` sends the first page_view), and gtag.js reads the
  dataLayer in the order commands are pushed. Google's documentation gives no
  required order between a regional and a global default; the regional one
  comes first, as in Google's own samples. Every emitted page inherits the
  script through the template. `404.html` is written by hand and carries the
  same script byte for byte. No consent platform runs on `404.html`, so a
  visitor's earlier Journey choice (an EU accept, a US opt-out) cannot be
  re-applied there; the page carries the defaults only, and visits to it from
  the 32 regions stay denied.
  - The region list is a compliance decision, not a measurement one. It is
    pinned in two places, the script in `index.html` (with its copy in
    `404.html`) and `CONSENT_REGIONS` in `scripts/pre-render.js`, so a change
    to it is a deliberate edit in both. It follows the scope of Google's EU
    user consent policy; Journey's documentation does not publish a full list
    of the regions where its consent banner shows.
  - The global granted default is a deliberate policy choice, not a
    reproduction of the state before row 386, when no consent value was set
    at all. Google distinguishes the two: its documentation describes the
    unset state as behaving as if consent were granted, with possible
    regional differences for the EEA, the UK and Switzerland that it does not
    explain, and one Google page groups unset with not granted. How Journey
    maps a US opt-out (Do Not Sell or Share, Global Privacy Control) to
    consent signals is undocumented.
  - `wait_for_update` is a bounded wait, not a guarantee. Google describes it
    as how long to wait before data is sent and documents nothing about the
    end of the wait, so an update that arrives later reaches the events after
    it; Google does not say whether earlier hits are re-sent. Denied consent
    does not stop all sending: gtag.js still loads for every visitor, and
    while consent is denied it sends cookieless pings (Google's advanced
    consent mode).
  - The defaults supply the initial state only. The updates (an EU visitor's
    choice, and any change Journey makes for other regions) come from
    Journey's consent platform, so the Journey dashboard's Consent Mode
    setting is a prerequisite (Journey Settings, Consent Management; enabled
    by the owner on 2026-11-10; with it off, an EU accept produced only a
    TCF-derived ad update and no analytics_storage update, confirmed in Tag
    Assistant that day). How Journey sends those updates is undocumented (no
    Journey page says so); the owner's Tag Assistant run on 2026-11-10
    observed Consent Update events after Journey's accept and reject actions
    and again on later page loads, without identifying which script issued
    them.
  - "Consent defaults passed" (`assertConsentDefaults` in
    `scripts/pre-render.js`) fails the build unless `CONSENT_REGIONS` holds 32
    sorted codes, each once; GA4's inline script in `index.html` holds exactly
    two consent defaults, the first denying all four types for exactly
    `CONSENT_REGIONS`, in that order, and the second granting all four with no
    region, each with `wait_for_update: 500` and nothing else; the two
    defaults, `default_consent`, `gtag('js')` and `gtag('config')` run in that
    order; and `index.html`, `404.html` and every emitted page carry that
    script exactly once in `<head>`, byte for byte, with no consent or GA4
    command anywhere outside it.
  - Testing status: Consent Mode effective states: verified by the owner in
    Tag Assistant on 2026-11-10 (US fresh default Granted; EU default Denied,
    accept Granted with update re-sent per page, decline Denied, no GA4
    cookie before consent); Journey's script also pushes its own all-denied
    default after Config and then a grant for non-consent regions, so a US
    visitor is briefly Denied between them; 1b and the 404 rows untested by
    hand.

## Display ads (Journey by Mediavine)

Display ads come from Journey by Mediavine. Journey is exclusive: no other
programmatic ad code may run on the site, and its onboarding rejects ad code
left over from a previous network. The onboarding wizard verifies each step
against the live site before it shows the next, so the install ships in two
releases.

**Release 1: the script.**
- **The tag.** `index.html` carries the Journey script byte for byte as the
  Journey dashboard gives it (Settings > Ad Setup), as the last element in
  `<head>`, after a one-line comment. Every document built from the template
  inherits it: the six shell routes, the 28 articles, `/articles`, `/teachers`,
  `/es` and `/russian-keyboard`. `404.html` never carries it: error and dead-end
  screens carry no ads. Do not move it, defer it, load it from another script,
  or add anything after it in `<head>`. It stays last with Consent Mode in
  place: the defaults (see "Consent Mode defaults" under "Security and
  analytics") sit in GA4's inline script, earlier in `<head>`, which runs
  before the parser reaches this tag, so they do not depend on its position.
- **Emitted pages.** `scripts/pre-render.js` holds the tag as `JOURNEY_TAG` and
  the comment, tag and `</head>` as `JOURNEY_BLOCK`. Its template needle
  `T.adTail` is that block, and the article schema blocks and `/es`'s
  `QUIZ_PAGE` script are inserted before it, so the tag stays last in `<head>`
  on every emitted document. A new tag from the dashboard (a new site id) means
  changing `index.html` and `JOURNEY_TAG` together, or the build fails.
- **The checks.** "Display ads passed": on `index.html` and the 32 emitted pages
  the tag appears exactly once, byte for byte, `scriptwrapper` appears exactly
  once, there is one `</head>`, and the tag sits directly before it; `404.html`
  never names `scriptwrapper`. "AdSense absent passed": none of the strings in
  `ADSENSE_NEEDLES` (the AdSense script's name and host, the client id prefix,
  the old account id) appears in `index.html`, `404.html`, any emitted page or
  any script in `js/` (`ADSENSE_SCRIPTS`, every `.js` file in the folder, read
  and sorted at build time, so a new script cannot escape the scan), and no
  `ads.txt` exists at the root (Release 2).
- **Privacy and terms.** The privacy policy names Journey by Mediavine and refers
  to "Mediavine's advertising privacy notice", which Journey's script injects
  into `/privacy`. Our own text must be accurate before that happens: never say
  where on the page the notice appears. The terms say advertising on the site is
  provided by Journey by Mediavine.

**Release 2: ads.txt and the content marker.**
- **ads.txt is Journey's hosted file.** There is no `ads.txt` in the repo.
  `_redirects` carries one forced rule, in lowercase, after the internal-file
  denies: `/ads.txt https://adstxt.journeymv.com/sites/0f4d724d-efc6-493d-9d37-0ec09bb2dbc1/ads.txt 301!`,
  the exact URL the Journey wizard gives, held in `scripts/pre-render.js` as
  `ADS_TXT_URL`. Journey keeps that file current, so the site never serves a
  copy: a local file would go stale, and would win silently if the rule were
  ever lost. "ads.txt passed": no `ads.txt` at the root in any letter case;
  exactly one `/ads.txt` rule, written `/ads.txt`, status `301!`, target
  `ADS_TXT_URL` (https, off this site); no earlier path rule matches `/ads.txt`;
  and the edge function keeps `/*.txt` in `excludedPath`. A new URL from Journey
  means changing the rule and `ADS_TXT_URL` together, or the build fails.
  Crawlers may follow same-site hops (http to https, www to the apex) and then
  exactly one hop off the site (the IAB ads.txt 1.1 rule), so Journey's URL must
  answer 200 without a further redirect; that is checked on every Deploy Preview
  and after the merge, not by the build.
- **journey-content.** The element `id="article-content"` carries the class
  `journey-content` (`JOURNEY_CONTENT_TAG` in `scripts/pre-render.js`, used for
  both the `T.contentBlock` needle and the emitted article container). It is the
  direct parent of the article content, which is where Journey wants the marker,
  and it is in `index.html` (the shell's article view), every emitted article
  and `articles.html` (whose hidden, empty article view is still emitted).
  "Content marker passed": the class appears exactly once, on that
  element, in `index.html`, `articles.html` and each of the 28 articles; never in
  `404.html` or any standalone page; and `journey-sidebar` appears nowhere,
  because the site has no sidebar. Nothing styles or scripts the class.

**Page controls: the Journey blocklist and keep-together wrappers (ledger rows 375 and 383).**
- **/teachers carries no Journey ads** (the owner's decision: the page
  encourages teachers to recommend Cyrilica to their students, ads could
  undermine that experience, and the expected revenue sacrifice is small
  relative to the educational benefit). Journey removes its units from any
  page whose content holds its blocklist div, and
  `data-blocklist-all="1"` removes every unit there, the adhesion banner and the
  video player included. The div is exactly
  `<div id="ad-management-config-settings" data-blocklist-all="1"></div>`, the
  first line of the teachers entry's `bodyHtml` in `scripts/standalone-pages.js`,
  so it sits inside `<main>`, in that page's own content. The Journey tag itself
  stays in `<head>` on `/teachers`, as on every page built from the template.
- **The approved list.** Only the pages in `AD_BLOCKLIST_PAGES` in
  `scripts/pre-render.js` carry the div, each with an exact attribute string:
  `/teachers` with `data-blocklist-all="1"`, and `/russian-keyboard` with
  `data-blocklist-universal-player-desktop="1"
  data-blocklist-universal-player-mobile="1"` (the owner's decision: the video
  player goes; the other units, the sticky footer included, stay). The attribute
  names come from a fixed vocabulary, `AD_BLOCKLIST_VOCABULARY`:
  `data-blocklist-all` (every unit), `data-blocklist-universal-player-desktop`
  and `data-blocklist-universal-player-mobile` (the video player on desktop and
  on mobile; other units, the sticky footer included, stay). Source for the
  names: Journey's blocklist article,
  https://journeymv.zendesk.com/hc/en-us/articles/25515886400539. Each value is
  `"1"`, `data-blocklist-all` is only ever used alone, and Journey reads one div
  per page, so a page that removes several units carries all its attributes on
  its one div. A new page in the list, or a new attribute in the vocabulary, is
  a reviewed change to `scripts/pre-render.js`; the build cannot tell an
  approved entry from an unapproved one.
- **Never move it into anything shared.** Journey reads only one blocklist div
  per page, and its documentation says never to put it in a site-wide header,
  sidebar or footer. In `index.html` (head, nav, footer), the standalone page
  wrapper in `scripts/pre-render.js` or a module-level string in
  `scripts/standalone-pages.js` it would reach other pages and remove their ads.
  Another page that should carry fewer ads gets its own div in its own content
  and its own entry in `AD_BLOCKLIST_PAGES`.
- **"Ad blocklist passed"** (`assertAdBlocklistPages`, `assertAdBlocklistSource`,
  `assertAdBlocklist`). Before anything is emitted: every entry is exactly
  `{ slug, attrs }`, slugs are unique and each is a standalone page, `attrs` is
  one or more `name="1"` pairs separated by single spaces, every name is in the
  vocabulary and listed once, and `data-blocklist-all` stands alone; and
  `ad-management-config-settings` appears in `scripts/standalone-pages.js`
  exactly once per approved entry. On each approved page:
  `id="ad-management-config-settings"` and the loose string each appear exactly
  once; the opening tag is byte for byte
  `<div id="ad-management-config-settings" ATTRS>` with the entry's attribute
  string (so no other attribute, `data-` or otherwise, rides along, and order
  and values are pinned) and is closed by `</div>`; `data-blocklist-` appears
  exactly as many times as the entry has attributes; the div sits between
  `<main>` and `</main>`; and it is the first child of `#<slug>-content` (so it
  cannot hide in a comment or a `<template>`, which never reach the DOM).
  Everywhere else (`index.html`, `404.html`, `articles.html`, the 28 articles,
  every other standalone page, every script in `js/` and `css/styles.css`)
  neither `ad-management-config-settings` nor `data-blocklist-` appears. The
  pass line names every approved page and its attributes.
- **Keep-together wrappers.** Journey places in-content ads between the direct
  children of `#article-content` and will not place one inside a single `<div>`.
  So every interactive tool built from several sibling parts is wrapped in one
  `<div class="keep-together">` in `js/articles.js`, opened just before its first
  part and closed just after its last, contents not re-indented: the alphabet
  chart (`#alphabet-controls`, `#alphabet-grid`, `#letter-legend`,
  `#print-controls`), both cursive widgets (picker, `.cursive-stage-wrap`,
  caption), and the whole copy-paste tool, from `#copy-text-builder` through
  `#prereform-container` (four wrappers in all). A tool whose parts work
  together, such as the copy-paste page where every grid feeds the text builder
  at the top, is wrapped as one unit from its first control to its last,
  including the headings and short instructions inside it. Prose before and
  after the tool stays unwrapped. Ordinary prose and headings outside a tool are
  never wrapped to keep ads out.
- **Why the copy-paste tool is one unit.** Row 375 first wrapped each copy-paste
  label with its grid (five wrappers). On production (2026-11-02) Journey then
  placed an ad and the video player between the copy-paste grids, which
  separated the tiles from the text builder they feed, so the five pair
  wrappers became one wrapper around the whole tool.
- **What a wrapper does not cover.** Keep-together prevents in-content units and
  the in-content video inside a tool, but does not affect the page-level
  adhesion (sticky footer) ad. Removing that from a page needs the blocklist,
  which is a separate decision.
- **The sticky (adhesion) unit and the footer.** Observed on production on
  2026-11-10 in the owner's Safari Web Inspector, not documented by Journey:
  when the sticky (adhesion) unit is present, Journey's script adds the body
  classes `mv-loaded`, `mv-device-desktop`, `adhesion` and
  `highImpact_adhesion` and injects
  `body.adhesion.highImpact_adhesion { padding-bottom: 150px !important }`
  (90px for plain adhesion), so the footer stays above the unit and the site
  reserves no space of its own. A harness with Journey blocked will always
  show the footer under a simulated band; that is not a defect. Journey also
  documents per-device adhesion blocklist attributes
  (`data-blocklist-adhesion-desktop`, `-tablet` and `-mobile`) that are not in
  `AD_BLOCKLIST_VOCABULARY`; they are unused.
- **Journey's reserved band, as observed.** Observed on production, desktop
  Chrome, November 2026 (row 393), not documented by Journey and subject to
  change: with the high-impact adhesion unit, Journey set body padding-bottom
  150px via its classes and an inline html padding-bottom of 250px on articles
  (150px on /russian-keyboard, where the player is blocked); the fixed bottom
  container was 400px tall; `#universalPlayer_wrapper` was the live container
  for Outstream video, which earned 15.6% of revenue between 11 and 27 November
  2026 with UVP+ off, so it is not to be blocklisted on that evidence.
- **The band rule.** The band rule (row 393): html carries the footer's colour
  and body paints the page colour on its content box plus a 100px top layer, so
  whatever bottom padding Journey sets shows the footer's colour; the 100px
  layer assumes body's top padding stays at or below 100px; without `:has()` the
  dark-mode band is two-toned; print is unaffected; no selector names a Journey
  element; if Journey stops reserving space as padding, the rule becomes inert.
- The class has no CSS and no script reads it. A wrapper changes what a
  structural selector (`:first-of-type`, `:first-child`, `>`) matches inside it:
  `.copy-section-label:first-of-type`, which matched no label before the row 375
  wrappers but would have matched labels inside them, was removed. The build
  check cannot see CSS, so compare rendered layout before and after any new or
  changed wrapper.
- **"Keep-together passed"** (`assertKeepTogether`, groups in `KEEP_TOGETHER`):
  in each listed built article, every part of a group is a child of one
  `<div class="keep-together">` that is a direct child of `#article-content`,
  the wrapper holds exactly those parts in order and nothing else, each group
  has its own wrapper, and `keep-together` appears once per group there and in
  no other emitted page, `index.html`, `404.html`, `css/styles.css`, `js/core.js`
  or `js/article-scripts.js`. A new multi-part tool gets its wrapper and its
  `KEEP_TOGETHER` entry in the same change. The check's tag scanner is strict
  inside `#article-content` of a listed article: a stray, mismatched or omitted
  closing tag fails the build, and so does `<div ... />` (browsers ignore the
  `/` on HTML elements, so it would stay open; `/>` is honoured only inside
  SVG or MathML).
- Both are invisible markup: adding or moving them is no content change, so no
  `modified` or `lastmod` bump and no IndexNow submission.

**Dashboard settings: what the owner observed in the Journey dashboard.**
- Content Selector: shows `#article-content` (observed 2026-11-01). It was
  blank at setup; Journey appears to have filled it in. It matches our content
  container. Leave it. If placements ever fail, `.journey-content` (the class
  on `#article-content`) is the alternative selector to try.
- Mobile Header Offset: shows 79 (observed 2026-11-01). Journey appears to have
  set it. Leave it unless an ad is seen overlapping the fixed header on mobile.
  Our own measurement of the fixed nav was 74 px at 1280 and 390 wide; start
  from that if an offset needs changing.
- Sidebar Selector and the other sidebar settings: show Journey's defaults
  (observed 2026-11-01). The site has no sidebar, so they do nothing.
- Ad Density: lowered one step, from Optimal to Medium, by the owner on
  2026-11-01 (ledger row 374), to protect the reader experience. Journey says
  density below Optimal will likely lower revenue and RPM. Compare RPM and
  article engagement either side of that date before changing it again.
- Video player: no control to turn it off or to mute it on play was visible in
  the owner's Journey dashboard as of 2026-11-02. Questions about muting,
  placement and publisher-supplied video are with Journey support. The
  blocklist div (see "Page controls" above) is the only per-page removal method
  we know of.
- Google Analytics: the GA4 property is connected to Journey, with its
  reporting time zone set to America/New_York on 2026-11-01, as Journey
  requires.
- Journey's custom page-load listeners: not used. Articles reached through
  in-app links load as full pages instead (ledger row 372, see "Article links
  load full pages"), so Journey places its units on every article load without
  a listener.
- Event-driven ads: stay off. Unverified against the current dashboard.

**How the SPA meets the script.** Journey puts no content ads on the homepage,
and its documentation places in-content ads between the direct children of the
content container (wrapping elements in one `<div>` keeps an ad from landing
between them). Journey placed no in-article units on an article swapped in place,
so articles reached through in-app links load as full pages (ledger row 372; see
"Article links load full pages"). The moves that stay in place (the shell
routes, the in-app listing, article to listing, and Back and Forward between
those) change the URL with `pushState` and no page load, on pages where Journey
places no in-content units. A directly loaded article re-renders
`#article-content` at DOMContentLoaded, so ads the async script placed before
that would be lost: check with `?test=placeholders` once Journey serves
placeholders.

**Testing.** No harness run may load the script or make an ad request; see
"Browser tests against production" above.

## Monetization status
AdSense was rejected roughly four times, all before the site's pages were
meaningfully indexed (the GitHub Pages 404 problem above). The site was later
approved for Journey by Mediavine, which is exclusive for display ads, so the
AdSense tag was removed in Journey Release 1 (November 2026). See "Display ads
(Journey by Mediavine)".

## Current state and open threads
Recently completed: migration to Netlify (fixing indexing), AMOLED dark mode,
homepage quick-start strip redesign, desktop compaction on
home and static pages, privacy policy cleanup (AdSense and consent copy removed;
ads.txt kept), audio fixes for Й (wiring) and Ь (playback rate), new article on
Cyrillic letters not in Russian, noindexing contact/privacy/about, removal of dead
GitHub-era artifacts, re-recorded letter А audio, alphabet chart card redesign
(whole-card audio tap target, no Listen buttons), quiz-CTA scroll fix (land at top),
home/logo mid-quiz fix (newSession restores character selection), canonical
direct-load fix (handleInitialURL bypasses showPage), meta description truncation
(155 chars at word boundary), dead-slug 301s and graceful not-found state, printable
chart generator, cursive stroke-order section (six letters, rAF engine), edge
function for per-route canonical and robots in raw HTML, /reference page retired
with a 301 to russian-alphabet-chart and homepage link re-pointed to the chart.

Display ads: Journey Release 1 removed the AdSense tag and installed the Journey
by Mediavine script on every page except 404.html; the privacy policy and terms
name Journey by Mediavine. The certified EEA, UK and Switzerland consent message
that the AdSense tag delivered went with it; Journey's own consent platform
replaces it once Journey serves. Release 2 sent /ads.txt to Journey's hosted
file with a forced 301 (the root file deleted) and marked `#article-content`
with `journey-content`. Dashboard settings: see "Display ads" for what the owner
observed in the Journey dashboard.
Possible cursive phase B (more
letters or a tracing mode) if engagement data justifies it. Audio for non-Russian
letters is deferred and viable. Explicitly ruled out (do not re-propose): a faux
Cyrillic decoder (brand risk, alienates the educator audience, entrenched
competition) and travel-signage or vocabulary content (crosses from teaching the
script into teaching the language, outside the site's lane). The /articles page has
one remaining benign duplicate-canonical entry in Search Console, intentionally left
alone.

2026-10-11: compare backwards-r-myth click-through rate against ledger row 284's
baseline. Row 284 records the query "backwards r" at 5,093 impressions, 0 clicks,
position ~8 for the three months to 2026-09-19; the page total over the same window
was 18,573 impressions, 14 clicks, position 8.2. Compare like with like: query
against query, page against page.

## Starting a session
Confirm the current task, read the relevant files before proposing anything, and
propose a scoped plan with a diff preview. Do not apply or commit until Malc approves.
