#!/usr/bin/env node
//
// Deploy-time pre-rendering of article pages (Option B).
//
// Reads index.html as the template and, for each article in js/articles.js,
// emits articles/SLUG.html (flat files, not SLUG/index.html: Netlify serves
// the extensionless /articles/SLUG from SLUG.html directly, while a directory
// index triggers a 301 to the trailing-slash form, which would put a redirect
// hop on every indexed article URL) with the per-article head, the article body
// already in the DOM, prev/next navigation, the related-articles grid, and
// Article plus BreadcrumbList JSON-LD. Netlify serves these real files at their
// extensionless paths, so non-rendering crawlers see full article content in
// raw HTML. (This used to depend on them winning against a non-forced /*
// catch-all; that catch-all was removed in Batch 50.)
//
// STANDALONE PAGES: scripts/standalone-pages.js lists indexable pages that are
// not articles (currently /teachers, emitted to teachers.html at the repo root).
// They reuse this template and the head substitutions below, and nothing else:
// they are absent from ARTICLES, ARTICLE_ORDER, ARTICLE_META, article-heads.ts,
// VALID_PAGES and the edge function, and every link on them is a plain href.
//
// SELF-CONTAINED DOCUMENTS: every other route's section (home, the articles
// listing, about, settings, contact, privacy, terms) is stripped from each
// emitted file, the article is wrapped in a <main> landmark, and its title is
// the document's only <h1>. Each URL then returns a document that represents
// that URL alone; without this, all 28 files shared a byte-identical block
// that was 60% of their text, under a heading structure that identified the
// homepage as the page. Cross-route navigation from these documents is a real
// page load: core.js showPage / showArticleIndex fall back to
// window.location.assign when a route's section is absent.
//
// THE /articles LISTING: emitted the same way to articles.html at the repo
// root, with only the listing (and the empty, hidden article view the router
// needs) inside <main> and the listing heading as the one <h1>. _redirects
// rewrites /articles to it. /articles stays in VALID_PAGES, so the shell still
// shows the listing in-app.
//
// PARITY RULES (all fail-loud):
// - Head title and description come from netlify/lib/article-heads.ts, the
//   same artifact the edge function imports, so the static file, the edge
//   function, and the JS render can never disagree. The description is also
//   re-derived here with the injectArticleSchema algorithm and asserted equal
//   to the artifact value.
// - netlify/lib/page-heads.ts, the edge function's head map for the six
//   non-home SPA routes, is asserted equal to PAGE_META in js/core.js (read as
//   text by scripts/page-meta.js), and PAGE_META's keys equal to VALID_PAGES.
// - #article-content is article.content verbatim: showArticle assigns
//   article.content to innerHTML with no transformation, so emitting the same
//   string byte-for-byte gives the same DOM.
// - The russian-alphabet-chart cards live in article.content as static HTML, so
//   the rule above puts all 33 letters in the served document and in the in-app
//   render, with no second render and no JS-built grid. Asserted below.
// - The cyrillic-copy-paste tiles work the same way, per container. Asserted
//   below against CYRILLIC_DATA and the COPY_* lists kept in this file.
// - The backwards-r-myth lookalike cards work the same way, with their
//   explainer text asserted against LOOKALIKES below.
// - Schema scripts are emitted with id="article-schema" and
//   id="breadcrumb-schema" so injectArticleSchema REPLACES them on hydration
//   instead of duplicating them.
//
// EVERY template replacement asserts exactly one match and exits nonzero on
// mismatch. A failed build keeps the last good deploy live, which is the
// correct failure mode: never ship a partially wrong pre-render.
//
// COUPLING: the exact-match needles below are tied to index.html markup and
// to the parsing of js/articles.js and js/core.js. If the shell or those
// structures change, this script fails the build loudly and must be updated.
// The title, description, og and twitter needles are byte-for-byte match
// targets for index.html's tags, the same strings as head-rewrite.ts's STATIC_*
// constants, so a homepage title or description change edits both files.
//
// Run from anywhere: node scripts/pre-render.js

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://cyrilica.com';
const OUT_ROOT = path.join(ROOT, 'articles');
// The /articles listing document. _redirects rewrites /articles to it.
const LISTING_OUT = path.join(ROOT, 'articles.html');
// Build-time only, never served: _redirects answers /scripts/* with a 404.
const STANDALONE_PAGES = require('./standalone-pages.js');
const { parsePageMeta } = require('./page-meta.js');

// The end of the .container and .main-content wrappers, immediately before the
// footer. Both emitters close their <main> here, so it is declared once.
const FOOTER_TAIL = '\n            </div>\n        </div>\n\n    <!-- Footer -->';

function fail(msg) {
    console.error('PRE-RENDER FAILED: ' + msg);
    process.exit(1);
}

function countOccurrences(haystack, needle) {
    return haystack.split(needle).length - 1;
}

function replaceOnce(haystack, needle, replacement, label) {
    const n = countOccurrences(haystack, needle);
    if (n !== 1) {
        fail(label + ': expected exactly 1 occurrence of needle, found ' + n +
             '. Needle starts: ' + JSON.stringify(needle.slice(0, 80)));
    }
    return haystack.replace(needle, replacement);
}

// ---- share handlers and onclick attributes ----
//
// The no-backslash rule below prevents the escape mismatch found on 2026-10-10:
// pre-render.js copies the content template literal as written, while core.js
// assigns the evaluated string through innerHTML, so a backslash escape inside an
// onclick means the attribute differs between the static page and the hydrated
// DOM. With no backslash in any onclick, those attribute values are the same in
// both states. It does not make static and hydrated HTML equivalent in general;
// that is shown separately by comparing the two.
const SHARE_FNS = ['copyArticleLink', 'shareToBluesky', 'shareToReddit', 'nativeShare'];

// ---- the core script loading contract ----
//
// core.js, articles.js and article-scripts.js must stay present, in this order,
// exactly once each, as parser-blocking classic scripts. The order is load
// bearing: core.js defines the router, articles.js defines ARTICLES and
// article-scripts.js defines ArticleScripts, and showArticle needs all three.
//
// async would let them execute in any order, and possibly after
// DOMContentLoaded, so showArticle could run with ARTICLES missing and no
// listener left to replay it.
//
// defer is worse rather than better. Deferred scripts run after parsing but
// before DOMContentLoaded, with document.readyState already 'interactive', so
// showArticle's guard would not engage at all. Order is preserved, so core.js
// would still run first and read ARTICLES before articles.js had defined it:
// the race would become a certainty instead of a probability.
//
// type="module" defers by definition, so it carries the same problem, and
// module scope would also stop the three files sharing globals at all.
const CORE_SCRIPTS = ['/js/core.js', '/js/articles.js', '/js/article-scripts.js'];

// Double-quoted, single-quoted and unquoted attribute values all count. A
// single-quoted src must not hide a tag from this check, and type='module' or
// a bare type=module must not slip past the type rule.
const ATTR_SRC  = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;
const ATTR_TYPE = /\stype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;

function assertScriptContract(html, label) {
    const tags = [];
    const re = /<script\b([^>]*)>/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
        const attrs = m[1];
        const src = ATTR_SRC.exec(attrs);
        if (!src) continue;
        const srcVal = (src[1] !== undefined ? src[1] : src[2] !== undefined ? src[2] : src[3]).trim();
        if (CORE_SCRIPTS.indexOf(srcVal) === -1) continue;
        tags.push({ src: srcVal, attrs: attrs });
    }
    const order = tags.map(function (t) { return t.src; });
    CORE_SCRIPTS.forEach(function (want) {
        const n = order.filter(function (s) { return s === want; }).length;
        if (n !== 1) {
            fail(label + ': expected exactly one <script src="' + want + '">, found ' + n +
                 '. Script tags seen: ' + JSON.stringify(order));
        }
    });
    if (order.join(',') !== CORE_SCRIPTS.join(',')) {
        fail(label + ': the core scripts are in the wrong order. Expected ' +
             JSON.stringify(CORE_SCRIPTS) + ', found ' + JSON.stringify(order));
    }
    tags.forEach(function (t) {
        if (/\basync\b/i.test(t.attrs)) {
            fail(label + ': ' + t.src + ' carries async. The core scripts must execute in ' +
                 'document order; async may run them in any order and possibly after ' +
                 'DOMContentLoaded, when no listener is left to replay the article.');
        }
        if (/\bdefer\b/i.test(t.attrs)) {
            fail(label + ': ' + t.src + ' carries defer. Deferred scripts run before ' +
                 'DOMContentLoaded with readyState already "interactive", so the guard in ' +
                 'showArticle would never engage, and core.js would still run before ARTICLES exists.');
        }
        const type = ATTR_TYPE.exec(t.attrs);
        if (type) {
            const typeVal = (type[1] !== undefined ? type[1] : type[2] !== undefined ? type[2] : type[3]).trim();
            if (typeVal.toLowerCase() !== 'text/javascript') {
                fail(label + ': ' + t.src + ' has type=' + JSON.stringify(typeVal) + '. The core scripts must be ' +
                     'classic scripts sharing globals; only an absent type or text/javascript is allowed.');
            }
        }
    });
    return tags.length;
}

// ---- standalone pages: their own scripts (pageScripts) ----
//
// A standalone page may load scripts of its own, listed in its entry's
// pageScripts. Each is a file directly in js/, so the dependency guard and the
// ad and free-text scans read it, and it belongs to one page. It is emitted as
// a plain classic tag (no async, no defer, no type) directly after
// article-scripts.js on that page only, so it runs after the three core
// scripts, in document order. assertScriptContract ignores it.
const PAGE_SCRIPT_AFTER = '<script src="/js/article-scripts.js"></script>';
const PAGE_SCRIPT_PATH = /^\/js\/[a-z0-9][a-z0-9-]*\.js$/;

function pageScriptTag(src) {
    return '<script src="' + src + '"></script>';
}

// The exact run of tags a page with pageScripts carries, starting at
// article-scripts.js, with the template's indentation.
function pageScriptRun(sp) {
    return PAGE_SCRIPT_AFTER + sp.pageScripts.map(function (src) { return '\n    ' + pageScriptTag(src); }).join('');
}

// Run before anything is emitted. pages: STANDALONE_PAGES.
function assertPageScriptsField(pages) {
    const owner = {};
    pages.forEach(function (sp) {
        if (sp.pageScripts === undefined) return;
        if (!Array.isArray(sp.pageScripts) || sp.pageScripts.length === 0) {
            fail(sp.slug + ': pageScripts must be a non-empty array of script paths, or left out');
        }
        sp.pageScripts.forEach(function (src) {
            if (typeof src !== 'string' || !PAGE_SCRIPT_PATH.test(src)) {
                fail(sp.slug + ': pageScripts lists ' + JSON.stringify(src) + '; each entry is a root-relative path to a file ' +
                     'directly in js/, such as /js/name.js, so every scan of js/ reads it');
            }
            if (CORE_SCRIPTS.indexOf(src) !== -1) fail(sp.slug + ': pageScripts lists ' + src + ', a core script every page already loads');
            if (owner[src]) {
                fail(sp.slug + ': pageScripts lists ' + src + ', which ' + (owner[src] === sp.slug ? 'this page already lists' :
                     '/' + owner[src] + ' already lists') + '. A page script is loaded once, by one page.');
            }
            owner[src] = sp.slug;
            if (!fs.existsSync(path.join(ROOT, src.slice(1)))) fail(sp.slug + ': pageScripts lists ' + src + ', which does not exist');
        });
    });
}

// docs: [label, html, slug] for index.html, 404.html and every emitted page,
// slug null where the document is not a standalone page. Each listed script
// appears on its own page once, as its own tag in the run after
// article-scripts.js, and its path appears in no other document. Returns the
// number of listed scripts.
function assertPageScripts(pages, docs) {
    let listed = 0;
    pages.filter(function (sp) { return sp.pageScripts; }).forEach(function (sp) {
        const own = docs.filter(function (d) { return d[2] === sp.slug; });
        if (own.length !== 1) fail(sp.slug + ': expected one emitted page to carry its pageScripts, found ' + own.length);
        if (countOccurrences(own[0][1], pageScriptRun(sp)) !== 1) {
            fail(sp.slug + ': its pageScripts must follow /js/article-scripts.js directly, in order, each a plain classic tag: ' +
                 JSON.stringify(pageScriptRun(sp)));
        }
        sp.pageScripts.forEach(function (src) {
            docs.forEach(function (d) {
                const want = d[2] === sp.slug ? 1 : 0;
                const n = countOccurrences(d[1], src);
                if (n !== want) {
                    fail(d[0] + ': "' + src + '" appears ' + n + ' time(s), expected ' + want + '. It is a page script of /' + sp.slug +
                         (want ? ', loaded there exactly once.' : ', and no other document loads or names it.'));
                }
            });
            listed += 1;
        });
    });
    return listed;
}

// Run before anything is emitted: the optional standalone fields that the
// emitter and the checks below read, and the blocklist list and its source.
function assertStandaloneOptions() {
    assertAdBlocklistPages(STANDALONE_PAGES.map(function (sp) { return sp.slug; }));
    assertAdBlocklistSource(fs.readFileSync(path.join(ROOT, 'scripts', 'standalone-pages.js'), 'utf8'));
    assertPageScriptsField(STANDALONE_PAGES);
    STANDALONE_PAGES.forEach(function (sp) {
        if (sp.guardedLetterTools !== undefined && sp.guardedLetterTools !== true) {
            fail(sp.slug + ': guardedLetterTools is true or left out, found ' + JSON.stringify(sp.guardedLetterTools));
        }
    });
}

// ---- display ads: no AdSense ----
//
// Journey by Mediavine is exclusive for display ads, and its onboarding searches
// page source for ad code left over from a previous network. So no document the
// site serves, and no script in js/, may carry any of these strings: the
// AdSense script's name and host, an AdSense client id, and this site's old
// AdSense account. ads.txt, which carried the old account's line, is no longer
// a file at all (see ADS_TXT_URL below), and must stay that way.
const ADSENSE_NEEDLES = ['adsbygoogle', 'pagead2', 'googlesyndication.com', 'ca-pub-', 'pub-5821564771189825'];
// Every .js file in js/, read from the folder and sorted, so a new script
// cannot escape this scan or the free-text scan below.
const ADSENSE_SCRIPTS = fs.readdirSync(path.join(ROOT, 'js')).filter(function (n) { return /\.js$/.test(n); }).sort()
    .map(function (n) { return 'js/' + n; });

// docs: [label, html] pairs for index.html, 404.html and every emitted page.
// Returns the number of files checked.
function assertAdsenseAbsent(docs) {
    const strayAdsTxt = rootAdsTxtFiles();
    if (strayAdsTxt.length) {
        fail(strayAdsTxt.join(', ') + ' exists at the site root; ads.txt is Journey\'s hosted file, ' +
             'reached through the /ads.txt rule in _redirects, and a local copy is where the old AdSense line lived.');
    }
    const files = docs.concat(ADSENSE_SCRIPTS.map(function (f) {
        return [f, fs.readFileSync(path.join(ROOT, f), 'utf8')];
    }));
    files.forEach(function (d) {
        ADSENSE_NEEDLES.forEach(function (needle) {
            const n = countOccurrences(d[1], needle);
            if (n !== 0) {
                fail(d[0] + ': carries "' + needle + '" ' + n + ' time(s). AdSense is removed: Journey by Mediavine ' +
                     'is exclusive for display ads, and its onboarding rejects leftover ad code.');
            }
        });
    });
    return files.length;
}

// ---- display ads: ads.txt ----
//
// ads.txt is Journey by Mediavine's hosted file, which Journey keeps current.
// _redirects sends /ads.txt there with a forced 301 and the site serves no copy
// of its own: a stale local file would win silently if the rule were ever lost.
// This is the exact URL the Journey onboarding wizard gives.
const ADS_TXT_URL = 'https://adstxt.journeymv.com/sites/0f4d724d-efc6-493d-9d37-0ec09bb2dbc1/ads.txt';

// Netlify serves a static file whatever the case of the request, so any
// spelling of ads.txt at the root counts.
function rootAdsTxtFiles() {
    return fs.readdirSync(ROOT).filter(function (n) { return n.toLowerCase() === 'ads.txt'; });
}

function assertAdsTxt(redirectRules, edgeSrc) {
    const files = rootAdsTxtFiles();
    if (files.length) {
        fail(files.join(', ') + ' exists at the site root. /ads.txt is a forced 301 to Journey\'s hosted file ' +
             '(ADS_TXT_URL); a copy here would go stale, and would be served if the rule were lost.');
    }
    const at = [];
    redirectRules.forEach(function (r, i) {
        if (r.source.toLowerCase().replace(/\/$/, '') === '/ads.txt') at.push(i);
    });
    if (at.length !== 1) fail('_redirects: expected exactly one /ads.txt rule, found ' + at.length);
    const rule = redirectRules[at[0]];
    if (rule.source !== '/ads.txt') {
        fail('_redirects: the ads.txt rule must be written "/ads.txt", in lowercase, found "' + rule.source + '"');
    }
    if (rule.target !== ADS_TXT_URL) {
        fail('_redirects: /ads.txt must point at ADS_TXT_URL (' + ADS_TXT_URL + '), found "' + rule.target + '"');
    }
    if (rule.status !== '301' || !rule.forced) {
        fail('_redirects: the /ads.txt rule must be "301!" (forced), found "' + rule.status + (rule.forced ? '!' : '') + '"');
    }
    let url = null;
    try { url = new URL(ADS_TXT_URL); } catch (e) { fail('ADS_TXT_URL is not a URL: ' + e.message); }
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || host === 'cyrilica.com' || /\.cyrilica\.com$/.test(host) || /\.netlify\.app$/.test(host)) {
        fail('ADS_TXT_URL must be an https URL off this site: ' + ADS_TXT_URL);
    }
    // Netlify takes the first match. A source that is a full URL (the Netlify
    // subdomain rule) applies to that host only, so it is not a path match.
    redirectRules.slice(0, at[0]).forEach(function (r) {
        if (r.source.charAt(0) !== '/') return;
        const s = r.source.toLowerCase();
        const hit = s.slice(-2) === '/*' ? '/ads.txt'.indexOf(s.slice(0, -1)) === 0 : s.replace(/\/$/, '') === '/ads.txt';
        if (hit) fail('_redirects: "' + r.source + '" comes before the /ads.txt rule and also matches /ads.txt');
    });
    if (parseExcludedPath(edgeSrc).indexOf('/*.txt') === -1) {
        fail('netlify/edge-functions/head-rewrite.ts: "/*.txt" must stay in excludedPath, so the edge function ' +
             'never handles ads.txt or the IndexNow key file.');
    }
}

// ---- display ads: the Journey by Mediavine script ----
//
// The ad script, byte for byte as the Journey dashboard gives it (Settings > Ad
// Setup). Journey's onboarding asks for it "just before the closing </head>
// tag", so index.html carries it as the last element in <head>, inside
// JOURNEY_BLOCK, and every page emitted from the template inherits it. The
// schema blocks and /es's QUIZ_PAGE script are inserted before the block
// (T.adTail), never after it, so the tag stays last there too. 404.html is
// written by hand and never carries it: error and dead-end screens carry no ads.
const JOURNEY_TAG = '<script type="text/javascript" async="async" data-noptimize="1" data-cfasync="false" ' +
    'src="//scripts.scriptwrapper.com/tags/0f4d724d-efc6-493d-9d37-0ec09bb2dbc1.js"></script>';
const JOURNEY_BLOCK = '    <!-- Journey by Mediavine: display ads. Keep this the last element in <head>; see CLAUDE.md. -->\n' +
    '    ' + JOURNEY_TAG + '\n</head>';
// Counted anywhere in a document, so a second copy or a variant of the tag
// (another site id, another protocol, a commented-out copy) fails too.
const JOURNEY_HOST = 'scriptwrapper';

// docs: [label, html] pairs for index.html and every emitted page. Returns the
// number of documents checked.
function assertDisplayAds(docs, notFound) {
    docs.forEach(function (d) {
        const label = d[0], html = d[1];
        const tags = countOccurrences(html, JOURNEY_TAG);
        if (tags !== 1) {
            fail(label + ': expected the Journey ad script exactly once, byte for byte as JOURNEY_TAG, found ' + tags);
        }
        const hosts = countOccurrences(html, JOURNEY_HOST);
        if (hosts !== 1) {
            fail(label + ': "' + JOURNEY_HOST + '" appears ' + hosts + ' times; only the one Journey tag may name it');
        }
        const heads = countOccurrences(html, '</head>');
        if (heads !== 1) fail(label + ': expected exactly one </head>, found ' + heads);
        if (countOccurrences(html, JOURNEY_TAG + '\n</head>') !== 1) {
            fail(label + ': the Journey ad script must be the last element in <head>, directly before </head>');
        }
    });
    const in404 = countOccurrences(notFound, JOURNEY_HOST);
    if (in404 !== 0) {
        fail('404.html: carries "' + JOURNEY_HOST + '" ' + in404 + ' time(s); error and dead-end screens carry no ads');
    }
    return docs.length;
}

// ---- display ads: the content marker ----
//
// Journey places in-content ads inside the container whose direct children are
// the content itself (paragraphs, headings, widgets), and prefers to find it by a
// journey-content class. That container is #article-content: the shell's article
// view, every emitted article, and the hidden, empty view articles.html keeps
// for in-app opening. The class must be unique per document, so it appears
// exactly once, on that element. 404.html and the standalone pages have no
// article view and carry none. The site has no sidebar, so journey-sidebar
// appears nowhere.
const JOURNEY_CONTENT_TAG = '<div class="article-content content-text journey-content" id="article-content">';

// withView and without: [label, html] pairs. others: more [label, text] pairs
// that must not name journey-sidebar. Returns the number of marked documents.
function assertJourneyContent(withView, without, others) {
    withView.forEach(function (d) {
        const n = countOccurrences(d[1], 'journey-content');
        if (n !== 1) fail(d[0] + ': expected the journey-content class exactly once, found ' + n);
        if (countOccurrences(d[1], JOURNEY_CONTENT_TAG) !== 1) {
            fail(d[0] + ': journey-content must sit on the #article-content element: ' + JOURNEY_CONTENT_TAG);
        }
    });
    without.forEach(function (d) {
        const n = countOccurrences(d[1], 'journey-content');
        if (n !== 0) fail(d[0] + ': carries journey-content ' + n + ' time(s); only a document with an article view may');
    });
    withView.concat(without, others).forEach(function (d) {
        if (countOccurrences(d[1], 'journey-sidebar') !== 0) fail(d[0] + ': names journey-sidebar, but the site has no sidebar');
    });
    return withView.length;
}

// ---- display ads: the Journey blocklist ----
//
// Journey removes its units from any page whose content holds its blocklist
// div, and reads only one per page. Each attribute on the div removes a unit:
// data-blocklist-all="1" removes every unit, and the two universal-player
// attributes remove the video player on desktop and on mobile, leaving the
// rest. The attribute names are Journey's (CLAUDE.md records the source).
// Only the pages in AD_BLOCKLIST_PAGES carry the div, each with exactly its
// listed attributes, in that order. The div is the first line of the page's
// bodyHtml in scripts/standalone-pages.js, so it sits inside <main>, in that
// page's own content. In the shared template (the head, nav or footer of
// index.html) it would remove the ads from every page.
const AD_BLOCKLIST_ID = 'ad-management-config-settings';
const AD_BLOCKLIST_VOCABULARY = ['data-blocklist-all', 'data-blocklist-universal-player-desktop', 'data-blocklist-universal-player-mobile'];
const AD_BLOCKLIST_PAGES = [
    { slug: 'teachers', attrs: 'data-blocklist-all="1"' },
    { slug: 'russian-keyboard', attrs: 'data-blocklist-universal-player-desktop="1" data-blocklist-universal-player-mobile="1"' },
];

// The exact opening tag for an approved entry. Matching the whole tag means no
// other attribute, data- or otherwise, can ride along, and the order and the
// values are pinned.
function adBlocklistTag(entry) {
    return '<div id="' + AD_BLOCKLIST_ID + '" ' + entry.attrs + '>';
}

// The attribute names in an entry's attrs string, in order.
function adBlocklistNames(entry) {
    return entry.attrs.split(' ').map(function (a) { return a.slice(0, a.indexOf('=')); });
}

// Run before anything is emitted. slugs: every STANDALONE_PAGES slug.
function assertAdBlocklistPages(slugs) {
    const seen = [];
    AD_BLOCKLIST_PAGES.forEach(function (entry) {
        const where = 'AD_BLOCKLIST_PAGES entry ' + JSON.stringify(entry);
        if (Object.keys(entry).sort().join() !== 'attrs,slug' || typeof entry.slug !== 'string' || typeof entry.attrs !== 'string') {
            fail(where + ': an entry is exactly { slug, attrs }, both strings');
        }
        if (seen.indexOf(entry.slug) !== -1) fail(where + ': /' + entry.slug + ' is listed twice; Journey reads only one div per page');
        seen.push(entry.slug);
        if (slugs.indexOf(entry.slug) === -1) {
            fail(where + ': "' + entry.slug + '" is not a standalone page in scripts/standalone-pages.js. Only a standalone page ' +
                 'carries the blocklist; an article or a shared document would take it to other pages.');
        }
        if (!/^[a-z-]+="1"(?: [a-z-]+="1")*$/.test(entry.attrs)) {
            fail(where + ': attrs must be one or more name="1" pairs separated by single spaces, found ' + JSON.stringify(entry.attrs));
        }
        const names = adBlocklistNames(entry);
        names.forEach(function (n, i) {
            if (AD_BLOCKLIST_VOCABULARY.indexOf(n) === -1) {
                fail(where + ': "' + n + '" is not a Journey blocklist attribute. Allowed: ' + AD_BLOCKLIST_VOCABULARY.join(', '));
            }
            if (names.indexOf(n) !== i) fail(where + ': "' + n + '" is listed twice');
        });
        if (names.indexOf('data-blocklist-all') !== -1 && names.length !== 1) {
            fail(where + ': data-blocklist-all already removes every unit, so it is only ever used alone');
        }
    });
}

// blocked: [label, html, entry] for each approved page. others: [label, text]
// pairs for every other document, the scripts in js/ and the CSS. Returns the
// number of other files checked.
function assertAdBlocklist(blocked, others) {
    blocked.forEach(function (b) {
        const label = b[0], html = b[1], entry = b[2];
        const tag = adBlocklistTag(entry);
        const strict = countOccurrences(html, 'id="' + AD_BLOCKLIST_ID + '"');
        const loose = countOccurrences(html, AD_BLOCKLIST_ID);
        if (strict !== 1 || loose !== 1) {
            fail(label + ': expected the Journey blocklist div exactly once, found id="' + AD_BLOCKLIST_ID + '" ' + strict +
                 ' time(s) and "' + AD_BLOCKLIST_ID + '" ' + loose + ' time(s). Journey reads only one per page.');
        }
        const found = openingTagWithId(html, AD_BLOCKLIST_ID, label);
        if (found !== tag || countOccurrences(html, tag + '</div>') !== 1) {
            fail(label + ': the blocklist div must be exactly ' + tag + '</div>, found ' + found);
        }
        const names = adBlocklistNames(entry);
        const attrCount = countOccurrences(html, 'data-blocklist-');
        if (attrCount !== names.length) {
            fail(label + ': "data-blocklist-" appears ' + attrCount + ' time(s), expected ' + names.length +
                 ', the attributes on its one blocklist div and nowhere else');
        }
        const at = html.indexOf(tag);
        if (countOccurrences(html, '<main>') !== 1 || countOccurrences(html, '</main>') !== 1 ||
            !(html.indexOf('<main>') < at && at < html.indexOf('</main>'))) {
            fail(label + ': the blocklist div must sit between <main> and </main>, in the page\'s own content. In the ' +
                 'shared head, nav or footer it would remove the ads from every page.');
        }
        // The string checks above would also pass a div inside a comment or a
        // <template>, which never reaches the DOM. Requiring it to be the first
        // thing in the page's own container rules both out.
        const container = '<div id="' + entry.slug + '-content" class="page-content active">';
        const afterContainer = html.slice(html.indexOf(container) + container.length).replace(/^\s*/, '');
        if (countOccurrences(html, container) !== 1 || afterContainer.indexOf(tag + '</div>') !== 0) {
            fail(label + ': the blocklist div must be the first child of ' + container + ', as the first line of the ' +
                 'page\'s bodyHtml, not inside a comment, a <template> or another element');
        }
    });
    const approved = AD_BLOCKLIST_PAGES.map(function (e) { return '/' + e.slug; }).join(', ');
    others.forEach(function (d) {
        [AD_BLOCKLIST_ID, 'data-blocklist-'].forEach(function (needle) {
            const n = countOccurrences(d[1], needle);
            if (n !== 0) {
                fail(d[0] + ': carries "' + needle + '" ' + n + ' time(s). Only the pages in AD_BLOCKLIST_PAGES (' + approved +
                     ') carry the Journey blocklist; anywhere shared it would remove ads from every page.');
            }
        });
    });
    return others.length;
}

// The div lives in each approved entry's bodyHtml and nowhere else in
// scripts/standalone-pages.js, so no shared string can carry it into a second
// page. src: that file's text.
function assertAdBlocklistSource(src) {
    const n = countOccurrences(src, AD_BLOCKLIST_ID);
    if (n !== AD_BLOCKLIST_PAGES.length) {
        fail('scripts/standalone-pages.js: "' + AD_BLOCKLIST_ID + '" appears ' + n + ' time(s), expected ' +
             AD_BLOCKLIST_PAGES.length + ', once in the bodyHtml of each page in AD_BLOCKLIST_PAGES');
    }
}

// ---- display ads: keep-together wrappers ----
//
// Journey will not place an in-content ad inside a single div among the direct
// children of #article-content. A tool built from several sibling elements
// (controls, a grid, a caption) could otherwise be split by an ad, so each one
// is wrapped in one <div class="keep-together">. The class has no CSS and no
// script reads it. Each group lists its parts, in order, by a string found once
// in the article. The parts must be the wrapper's only children, the wrapper
// must be a direct child of #article-content, and each group has its own. A
// tool whose parts work together is one unit from its first control to its
// last, headings and short instructions inside it included; prose before and
// after it stays outside. No other document carries the class, so no prose or
// heading outside a tool is wrapped to keep ads out.
const KEEP_TOGETHER_TAG = '<div class="keep-together">';
const KEEP_TOGETHER = [
    { article: 'russian-alphabet-chart', groups: [
        ['<div id="alphabet-controls"', '<div id="alphabet-grid"', '<div id="letter-legend"', '<div id="print-controls"'],
    ] },
    { article: 'practice-writing-cyrillic', groups: [
        ['<div id="cursive-picker"', '<div class="cursive-stage-wrap"', '<p id="cursive-caption"'],
    ] },
    { article: 'russian-cursive', groups: [
        ['<div id="cursive-ru-picker"', '<div class="cursive-stage-wrap"', '<p id="cursive-ru-caption"'],
    ] },
    // Every grid feeds the text builder at the top, so the whole tool is one
    // unit, its headings and short instructions included.
    { article: 'cyrillic-copy-paste', groups: [
        ['<div id="copy-text-builder"',
         '<h2>Standard Russian Alphabet</h2>',
         '<p class="copy-section-label">Uppercase</p>', '<div id="uppercase-container"',
         '<p class="copy-section-label">Lowercase</p>', '<div id="lowercase-container"',
         '<p class="copy-section-label">Special Characters', '<div id="special-container"',
         '<h2>Accented Letters (Stress Marks)</h2>', '<p>Russian dictionaries and textbooks use acute accents',
         '<p class="copy-section-label">Uppercase Accented</p>', '<div id="accented-upper-container"',
         '<p class="copy-section-label">Lowercase Accented</p>', '<div id="accented-lower-container"',
         '<h2>Pre-Reform Letters (Pre-1918)</h2>', '<p>These letters dropped out of Russian with the 1918 spelling reform.',
         '<div id="prereform-container"'],
    ] },
];

// The direct children of #article-content in an emitted article: each one's
// opening tag, its [start, end) offsets in `html`, and the start offsets of its
// own children. The same small scanner as cyrillicTextRuns, but strict: every
// close must match the element open above it, so a stray or missing tag fails
// the build instead of moving a boundary.
function articleContentChildren(html, label) {
    const VOID = ['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'];
    const tagRe = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
    if (countOccurrences(html, JOURNEY_CONTENT_TAG) !== 1) fail(label + ': expected one ' + JOURNEY_CONTENT_TAG);
    tagRe.lastIndex = html.indexOf(JOURNEY_CONTENT_TAG) + JOURNEY_CONTENT_TAG.length;
    const stack = [];
    const children = [];
    let m;
    while ((m = tagRe.exec(html)) !== null) {
        if (m[0].indexOf('<!--') === 0) continue;
        const name = m[2].toLowerCase();
        if (m[1]) {
            if (stack.length === 0) {
                if (name !== 'div') fail(label + ': #article-content closes with </' + name + '>');
                return children;
            }
            const open = stack.pop();
            if (open !== name) fail(label + ': </' + name + '> closes <' + open + '> inside #article-content');
            if (stack.length === 0) children[children.length - 1].end = tagRe.lastIndex;
            continue;
        }
        // A browser ignores "/>" on an HTML element (only void elements never
        // open) and honours it only on SVG and MathML, so a <div ... /> stays
        // open and would swallow what follows. It fails rather than being
        // read as closed.
        const selfClosing = /\/\s*$/.test(m[3]);
        const foreign = name === 'svg' || name === 'math' || stack.indexOf('svg') !== -1 || stack.indexOf('math') !== -1;
        if (selfClosing && !foreign && VOID.indexOf(name) === -1) {
            fail(label + ': <' + name + ' ... /> inside #article-content does not close in HTML; write <' + name + '></' + name + '>');
        }
        const isVoid = VOID.indexOf(name) !== -1 || selfClosing;
        if (stack.length === 0) children.push({ tag: m[0], start: m.index, end: isVoid ? tagRe.lastIndex : -1, kids: [] });
        else if (stack.length === 1) children[children.length - 1].kids.push(m.index);
        if (isVoid) continue;
        stack.push(name);
        if (name === 'script' || name === 'style') {
            const end = html.indexOf('</' + name, tagRe.lastIndex);
            if (end === -1) fail(label + ': <' + name + '> never closes inside #article-content');
            tagRe.lastIndex = end;
        }
    }
    fail(label + ': #article-content never closes');
}

// pages: [label, html] pairs for every emitted page (the articles are found by
// their body marker). others: [label, text] pairs that must not carry the class.
// Returns the number of wrappers checked.
function assertKeepTogether(pages, others) {
    let wrappers = 0;
    const wrapped = [];
    KEEP_TOGETHER.forEach(function (entry) {
        const marker = '<body data-prerendered="' + entry.article + '">';
        const found = pages.filter(function (d) { return countOccurrences(d[1], marker) === 1; });
        if (found.length !== 1) fail('keep-together: expected one emitted page for ' + entry.article + ', found ' + found.length);
        const label = found[0][0], html = found[0][1];
        wrapped.push(label);
        const children = articleContentChildren(html, label);
        const used = [];
        entry.groups.forEach(function (parts) {
            const starts = parts.map(function (needle) {
                const n = countOccurrences(html, needle);
                if (n !== 1) fail(label + ': expected ' + needle + ' once, found ' + n);
                return html.indexOf(needle);
            });
            const wrapper = children.filter(function (c) { return c.start < starts[0] && starts[0] < c.end; })[0];
            if (!wrapper || wrapper.tag !== KEEP_TOGETHER_TAG) {
                fail(label + ': ' + parts[0] + ' must sit in a ' + KEEP_TOGETHER_TAG + ' that is a direct child of ' +
                     '#article-content, so an ad cannot split its tool');
            }
            if (wrapper.kids.join() !== starts.join()) {
                fail(label + ': the ' + KEEP_TOGETHER_TAG + ' around ' + parts[0] + ' must hold exactly, in order: ' +
                     parts.join(', ') + '. Every part of the tool goes inside it, and nothing else does.');
            }
            if (used.indexOf(wrapper) !== -1) fail(label + ': two groups share one ' + KEEP_TOGETHER_TAG + '; each has its own');
            used.push(wrapper);
            wrappers++;
        });
        const n = countOccurrences(html, 'keep-together');
        if (n !== entry.groups.length) {
            fail(label + ': "keep-together" appears ' + n + ' time(s), expected one per group in KEEP_TOGETHER (' +
                 entry.groups.length + '). A new wrapper is listed there; prose and headings are never wrapped.');
        }
    });
    pages.filter(function (d) { return wrapped.indexOf(d[0]) === -1; }).concat(others).forEach(function (d) {
        const n = countOccurrences(d[1], 'keep-together');
        if (n !== 0) fail(d[0] + ': carries "keep-together" ' + n + ' time(s); only the tools listed in KEEP_TOGETHER are wrapped');
    });
    return wrappers;
}

// ---- analytics: no free text ----
//
// Google Analytics receives what happened (a result, a letter), never what a
// visitor typed. The quiz's incorrect-answer event used to send the typed answer
// as user_answer, so whatever went into the answer box, a name or an email
// address included, went to Google with it (ledger row 368). No served document
// or script may name that parameter again. The scripts are every one in js/,
// the same ADSENSE_SCRIPTS list. The Russian keyboard's text box takes anything
// at all, so the names an event would use to carry its text, a selection or the
// clipboard are banned as well (ledger row 383).
const ANALYTICS_FREE_TEXT = ['user_answer', 'typed_text', 'selected_text', 'clipboard_text'];

// docs: [label, html] pairs for index.html, 404.html and every emitted page.
// Returns the number of files checked.
function assertNoFreeTextAnalytics(docs) {
    const files = docs.concat(ADSENSE_SCRIPTS.map(function (f) {
        return [f, fs.readFileSync(path.join(ROOT, f), 'utf8')];
    }));
    files.forEach(function (d) {
        ANALYTICS_FREE_TEXT.forEach(function (name) {
            const n = countOccurrences(d[1], name);
            if (n !== 0) {
                fail(d[0] + ': carries "' + name + '" ' + n + ' time(s). Free-text answers must never be sent to ' +
                     'analytics: send the result and the letter, never what the visitor typed.');
            }
        });
    });
    return files.length;
}

// ---- analytics: Consent Mode defaults (ledger row 386) ----
//
// Google applies a consent default only if it is set before any command that
// sends measurement data (config or event), and gtag.js reads the dataLayer in
// the order commands are pushed. Journey by Mediavine's script stays last in
// <head>, so anything it pushes, a consent update included, comes after GA4's
// commands; the defaults therefore sit in GA4's own inline block, before
// gtag('js') and gtag('config'): every consent type denied for CONSENT_REGIONS
// (the EEA, the UK and Switzerland, the regions of Google's EU user consent
// policy), every type granted for everyone else, each with wait_for_update
// 500, then Journey's default_consent event. index.html holds the block, every
// emitted page inherits it through the template, and 404.html, written by
// hand, carries the same block byte for byte. The region list is a compliance
// decision, written here and in index.html so that changing it is a deliberate
// edit in both.
const CONSENT_REGIONS = ['AT', 'BE', 'BG', 'CH', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GB', 'GR', 'HR', 'HU',
    'IE', 'IS', 'IT', 'LI', 'LT', 'LU', 'LV', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'];
const CONSENT_TYPES = ['ad_storage', 'ad_user_data', 'ad_personalization', 'analytics_storage'];
const CONSENT_DEFAULT = "gtag('consent', 'default', {";
const CONSENT_EVENT = "dataLayer.push({\n            'event': 'default_consent'\n        });";
const GA4_JS = "gtag('js', new Date());";
const GA4_CONFIG = "gtag('config', 'G-WZ9MYG6HGE');";

// One consent default command in the GA4 block, from its opening to its "});".
function consentCommand(block, from) {
    const start = block.indexOf(CONSENT_DEFAULT, from);
    const end = start === -1 ? -1 : block.indexOf('});', start);
    if (end === -1) fail('index.html: could not read a consent default in the GA4 inline block');
    return { at: start, end: end + 3, text: block.slice(start, end + 3) };
}

// docs: [label, html] pairs for 404.html and every emitted page. Returns the
// number of documents checked, index.html included.
function assertConsentDefaults(template, docs) {
    if (CONSENT_REGIONS.length !== 32 || CONSENT_REGIONS.slice().sort().join() !== CONSENT_REGIONS.join() ||
        new Set(CONSENT_REGIONS).size !== CONSENT_REGIONS.length) {
        fail('CONSENT_REGIONS must be the 32 codes of the EU 27, IS, LI, NO, GB and CH, sorted, each once');
    }
    const configAt = template.indexOf(GA4_CONFIG);
    const start = configAt === -1 ? -1 : template.lastIndexOf('<script>', configAt);
    const end = configAt === -1 ? -1 : template.indexOf('</script>', configAt);
    if (start === -1 || end === -1) fail('index.html: could not find the GA4 inline block around ' + GA4_CONFIG);
    const block = template.slice(start, end + '</script>'.length);
    if (countOccurrences(block, CONSENT_DEFAULT) !== 2) {
        fail('index.html: the GA4 inline block must hold exactly two consent defaults, found ' + countOccurrences(block, CONSENT_DEFAULT));
    }
    const regional = consentCommand(block, 0);
    const global = consentCommand(block, regional.end);
    const region = /'region': \[([^\]]*)\]/.exec(regional.text);
    const listed = region ? region[1].split(',').map(function (s) { return s.trim().replace(/^'|'$/g, ''); }) : [];
    if (listed.join() !== CONSENT_REGIONS.join()) {
        fail('index.html: the first consent default must name exactly CONSENT_REGIONS, in order (' + CONSENT_REGIONS.join(', ') +
             '), found ' + (listed.join(', ') || 'none'));
    }
    if (countOccurrences(global.text, 'region') !== 0) fail('index.html: the second consent default must apply to every region, with no region list');
    [[regional, 'denied', 'first (regional)'], [global, 'granted', 'second (global)']].forEach(function (c) {
        CONSENT_TYPES.forEach(function (t) {
            if (countOccurrences(c[0].text, "'" + t + "'") !== 1 || countOccurrences(c[0].text, "'" + t + "': '" + c[1] + "'") !== 1) {
                fail('index.html: the ' + c[2] + ' consent default must set ' + t + " to '" + c[1] + "', once");
            }
        });
        if (countOccurrences(c[0].text, "'wait_for_update': 500") !== 1 || countOccurrences(c[0].text, "': '") !== CONSENT_TYPES.length) {
            fail('index.html: the ' + c[2] + ' consent default must hold the four consent types and wait_for_update 500, nothing else');
        }
    });
    const order = [regional.at, global.at, block.indexOf(CONSENT_EVENT), block.indexOf(GA4_JS), block.indexOf(GA4_CONFIG)];
    if (order.some(function (n, i) { return n === -1 || (i > 0 && n <= order[i - 1]); })) {
        fail("index.html: the GA4 inline block must run the regional default, the global default, the default_consent event, " +
             "gtag('js') and gtag('config'), in that order");
    }
    [['index.html', template]].concat(docs).forEach(function (d) {
        const at = d[1].indexOf(block);
        if (countOccurrences(d[1], block) !== 1 || at > d[1].indexOf('</head>')) {
            fail(d[0] + ": expected GA4's inline block, with its consent defaults, exactly once in <head>, byte for byte as in index.html");
        }
        ["gtag('consent'", "'consent'", 'default_consent', 'wait_for_update', "gtag('js'", "gtag('config'"].forEach(function (s) {
            if (countOccurrences(d[1], s) !== countOccurrences(block, s)) {
                fail(d[0] + ': "' + s + "\" appears outside GA4's inline block; consent and GA4 commands live only there");
            }
        });
    });
    return docs.length + 1;
}

// ---- the Russian keyboard script (ledger row 383) ----
//
// js/keyboard.js holds the one layout table and the engine for /russian-keyboard.
// Its two table literals and its analytics allowlist are written as strict JSON
// so they are parsed here as text, the way the cursive tables are read, never
// run. The table must carry the 33 letters of RUSSIAN_LETTERS in both cases
// exactly once per layout, and the script must never be able to write markup,
// run strings as code, read the clipboard, write the URL, the title, cookies or
// session storage, log anything, or send an analytics event outside kbTrack and
// its allowlist.
const KEYBOARD_SCRIPT = 'js/keyboard.js';
// The punctuation decisions the table must keep (Phase 1, rows 383): phonetic
// follows TypeIt, which moves ; and : to Shift+comma and Shift+period because the
// semicolon key types ь; standard Russian is the Windows KBDRU number row.
const KEYBOARD_PHONETIC_PUNCT = { Comma: [',', ';'], Period: ['.', ':'], Slash: ['/', '?'], Minus: ['-', '_'] };
const KEYBOARD_JCUKEN_NUMBER_ROW = ['1234567890-=', '!"№;%:?*()_+'];
// Every position of both layouts, for the 48 KB_KEYS positions in order, the
// unshifted then the shifted output. Transcribed from the Phase 1 maps (the agreed
// phonetic layout, AATSEEL letters with TypeIt punctuation, and Windows KBDRU for
// jcuken), never copied from js/keyboard.js; a change to a layout is a product
// decision and is made in both places.
const KEYBOARD_EXPECTED = { phonetic: 'ёЁ1!2@3#4$5%6^7&8*9(0)-_ъЪяЯшШеЕрРтТыЫуУиИоОпПюЮщЩэЭаАсСдДфФгГчЧйЙкКлЛьЬжЖзЗхХцЦвВбБнНмМ,;.:/?\\|', jcuken: 'ёЁ1!2"3№4;5%6:7?8*9(0)-_=+йЙцЦуУкКеЕнНгГшШщЩзЗхХъЪ\\/фФыЫвВаАпПрРоОлЛдДжЖэЭяЯчЧсСмМиИтТьЬбБюЮ.,\\/' };
// The only window properties the script may touch: storage for its three
// settings, the analytics function inside kbTrack, scrolling for the probe, and
// the audio paths in CYRILLIC_DATA (js/core.js). Nothing else from the core scripts.
const KEYBOARD_WINDOW_PROPS = ['CYRILLIC_DATA', 'gtag', 'localStorage', 'matchMedia', 'scrollTo', 'scrollX', 'scrollY'];
// The only attributes the script may write: the probe textarea's five, the mode
// marker, each key's letter, the Shift and Caps Lock pressed state, and the lang,
// translate and class of each key's name span (lang ru and the translation guard
// for a letter, kb-name for a digit or symbol).
const KEYBOARD_ATTRS = ['aria-hidden', 'tabindex', 'inputmode', 'autocomplete', 'spellcheck', 'data-kb-mode', 'data-letter', 'aria-pressed',
    'lang', 'translate', 'class'];
// Strings the script may never contain: markup writers; the title, cookies,
// session storage and document.domain; logging; history and location writes and
// navigation (href, assign, replace, reload, window.open, form submission);
// clipboard readers; anything that loads or sends (sendBeacon, fetch,
// XMLHttpRequest, WebSocket, EventSource, workers, importScripts, dynamic import,
// Image, src); cross-frame messages; and \\u escapes.
const KEYBOARD_BANNED = ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'document.title',
    'document.cookie', 'sessionStorage', 'console.', 'pushState', 'replaceState', 'readText', 'clipboard.read',
    'clipboardData', 'getData(', 'sendBeacon', 'XMLHttpRequest', 'fetch(', 'WebSocket', 'postMessage', '\\u',
    '.src', '.href', 'Image(', 'insertBefore(', 'location.assign(', 'location.replace(', 'location.reload(', 'open(',
    'import(', 'Worker(', 'EventSource', 'importScripts', 'document.domain', '.submit(', 'requestSubmit'];
// The one hostname the script may name: the Deploy Preview pattern behind the
// preview-only ?kbmode=fallback test switch. Production never matches it.
const KEYBOARD_PREVIEW_HOST = '/^deploy-preview-\\d+--dapper-axolotl-1f65df\\.netlify\\.app$/';
const KEYBOARD_HOSTNAME = /https?:\/\/|[a-z0-9-]+(?:\\?\.[a-z0-9-]+)*\\?\.(?:app|com|net|org|io|dev|co|ru|info|site|xyz)\b/gi;

// One literal block of src, from `open` to the first `close` after it, both on
// their own lines at four spaces' indent. Exactly one such block must exist.
function keyboardBlock(src, open, close, what) {
    if (countOccurrences(src, '\n    ' + open) !== 1) fail(KEYBOARD_SCRIPT + ': expected exactly one "' + open + '" for ' + what);
    const at = src.indexOf('\n    ' + open) + 5 + open.length - 1;
    const end = src.indexOf('\n    ' + close + '\n', at);
    if (end === -1) fail(KEYBOARD_SCRIPT + ': ' + what + ' does not close with "' + close + '" at four spaces\' indent');
    try {
        return JSON.parse(src.slice(at, end + 5 + close.length - 1));
    } catch (e) {
        fail(KEYBOARD_SCRIPT + ': ' + what + ' is not strict JSON (' + e.message + '); it is parsed as text, never run');
    }
}

// Returns a summary for the pass line, and the parsed table for the page check.
function assertKeyboardScript(russianLetters) {
    const src = fs.readFileSync(path.join(ROOT, KEYBOARD_SCRIPT), 'utf8');
    const keys = keyboardBlock(src, 'var KB_KEYS = [', '];', 'KB_KEYS');
    const layouts = keyboardBlock(src, 'var KB_LAYOUTS = {', '};', 'KB_LAYOUTS');
    const events = keyboardBlock(src, 'var KB_EVENTS = {', '};', 'KB_EVENTS');
    const names = keyboardBlock(src, 'var KB_KEY_NAMES = {', '};', 'KB_KEY_NAMES');
    // KB_KEYS: [code, US unshifted, US shifted, on-screen row or null].
    if (!Array.isArray(keys) || keys.length !== 48) fail(KEYBOARD_SCRIPT + ': KB_KEYS must list 48 key positions, found ' + (keys && keys.length));
    const codes = keys.map(function (k) { return k[0]; });
    keys.forEach(function (k) {
        if (k.length !== 4 || typeof k[0] !== 'string' || typeof k[1] !== 'string' || typeof k[2] !== 'string' ||
            k[1].length !== 1 || k[2].length !== 1 || !(k[3] === null || [0, 1, 2, 3].indexOf(k[3]) !== -1)) {
            fail(KEYBOARD_SCRIPT + ': KB_KEYS row ' + JSON.stringify(k) + ' is not [code, one character, one character, row 0 to 3 or null]');
        }
    });
    if (new Set(codes).size !== 48) fail(KEYBOARD_SCRIPT + ': KB_KEYS lists a key position twice');
    const offScreen = keys.filter(function (k) { return k[3] === null; }).map(function (k) { return k[0]; });
    if (JSON.stringify(offScreen) !== '["IntlBackslash"]') fail(KEYBOARD_SCRIPT + ': only IntlBackslash has no on-screen key, found ' + JSON.stringify(offScreen));
    if (JSON.stringify(Object.keys(layouts)) !== '["phonetic","jcuken"]') fail(KEYBOARD_SCRIPT + ': KB_LAYOUTS must be exactly phonetic then jcuken');
    const upper = russianLetters, lower = russianLetters.map(function (c) { return c.toLowerCase(); });
    const cyr = function (ch) { const c = ch.charCodeAt(0); return ch.length === 1 && c >= 0x0400 && c <= 0x04FF; };
    Object.keys(layouts).forEach(function (name) {
        const t = layouts[name];
        if (JSON.stringify(Object.keys(t)) !== JSON.stringify(codes)) fail(KEYBOARD_SCRIPT + ': KB_LAYOUTS.' + name + ' must list the KB_KEYS positions in the same order');
        const outs = [];
        codes.forEach(function (code) {
            const p = t[code];
            if (!Array.isArray(p) || p.length !== 2 || typeof p[0] !== 'string' || typeof p[1] !== 'string' || p[0].length !== 1 || p[1].length !== 1) {
                fail(KEYBOARD_SCRIPT + ': KB_LAYOUTS.' + name + '.' + code + ' must be [one character, one character]');
            }
            p.forEach(function (ch) {
                if (/\p{L}/u.test(ch) && !cyr(ch)) fail(KEYBOARD_SCRIPT + ': KB_LAYOUTS.' + name + '.' + code + ' types ' + JSON.stringify(ch) + ', a letter outside Cyrillic (a Latin look-alike?)');
            });
            if (upper.indexOf(p[0]) !== -1) fail(KEYBOARD_SCRIPT + ': KB_LAYOUTS.' + name + '.' + code + ' has the capital ' + p[0] + ' unshifted; the unshifted slot holds the lowercase letter');
            if (lower.indexOf(p[0]) !== -1 && p[1] !== upper[lower.indexOf(p[0])]) {
                fail(KEYBOARD_SCRIPT + ': KB_LAYOUTS.' + name + '.' + code + ' pairs ' + p[0] + ' with ' + p[1] + ', not its capital');
            }
            outs.push(p[0], p[1]);
        });
        upper.concat(lower).forEach(function (ch) {
            const n = outs.filter(function (o) { return o === ch; }).length;
            if (n !== 1) fail(KEYBOARD_SCRIPT + ': KB_LAYOUTS.' + name + ' types ' + ch + ' ' + n + ' time(s); each of the 33 letters appears once in each case');
        });
        if (KEYBOARD_EXPECTED[name].length !== 96) fail('KEYBOARD_EXPECTED.' + name + ' must be 96 characters, found ' + KEYBOARD_EXPECTED[name].length);
        const got = codes.map(function (code) { return t[code][0] + t[code][1]; }).join('');
        if (got !== KEYBOARD_EXPECTED[name]) {
            const wrong = codes.filter(function (code, i) { return got.slice(i * 2, i * 2 + 2) !== KEYBOARD_EXPECTED[name].slice(i * 2, i * 2 + 2); });
            fail(KEYBOARD_SCRIPT + ': KB_LAYOUTS.' + name + ' differs from KEYBOARD_EXPECTED at ' + wrong.join(', ') + '; a layout change is made in both places');
        }
    });
    Object.keys(KEYBOARD_PHONETIC_PUNCT).forEach(function (code) {
        if (JSON.stringify(layouts.phonetic[code]) !== JSON.stringify(KEYBOARD_PHONETIC_PUNCT[code])) {
            fail(KEYBOARD_SCRIPT + ': phonetic ' + code + ' must be ' + JSON.stringify(KEYBOARD_PHONETIC_PUNCT[code]) + ', found ' + JSON.stringify(layouts.phonetic[code]));
        }
    });
    codes.slice(1, 13).forEach(function (code, i) {
        const want = [KEYBOARD_JCUKEN_NUMBER_ROW[0][i], KEYBOARD_JCUKEN_NUMBER_ROW[1][i]];
        if (JSON.stringify(layouts.jcuken[code]) !== JSON.stringify(want)) fail(KEYBOARD_SCRIPT + ': jcuken ' + code + ' must be ' + JSON.stringify(want) + ', found ' + JSON.stringify(layouts.jcuken[code]));
    });
    // Spoken names: exactly the symbols (not letters, not digits) the table puts on
    // an on-screen key in either layout, unshifted or shifted, each a plain English name.
    const symbols = [];
    keys.filter(function (k) { return k[3] !== null; }).forEach(function (k) {
        Object.keys(layouts).forEach(function (name) {
            layouts[name][k[0]].forEach(function (ch) {
                if (!cyr(ch) && !/^[0-9]$/.test(ch) && symbols.indexOf(ch) === -1) symbols.push(ch);
            });
        });
    });
    if (names === null || typeof names !== 'object' || Array.isArray(names) ||
        JSON.stringify(Object.keys(names).slice().sort()) !== JSON.stringify(symbols.slice().sort())) {
        fail(KEYBOARD_SCRIPT + ': KB_KEY_NAMES must name exactly the ' + symbols.length + ' symbols on the on-screen keys (' + symbols.slice().sort().join(' ') +
             '), found ' + JSON.stringify(Object.keys(names || {})));
    }
    Object.keys(names).forEach(function (ch) {
        if (typeof names[ch] !== 'string' || !/^[a-z]+( [a-z]+)*$/.test(names[ch])) fail(KEYBOARD_SCRIPT + ': KB_KEY_NAMES[' + JSON.stringify(ch) + '] must be lowercase words, found ' + JSON.stringify(names[ch]));
    });
    // What the script may never do.
    KEYBOARD_BANNED.forEach(function (needle) {
        if (countOccurrences(src, needle) !== 0) fail(KEYBOARD_SCRIPT + ': carries "' + needle + '"; the keyboard never writes markup, runs strings, reads the clipboard, writes the URL, title, cookies or session storage, logs, or sends anything itself');
    });
    // The three sinks still in use, pinned.
    if (countOccurrences(src, 'createElement(') !== 1 || countOccurrences(src, "doc.createElement('textarea')") !== 1 || countOccurrences(src, 'appendChild(') !== 1) {
        fail(KEYBOARD_SCRIPT + ': the keyboard builds one element, the probe\'s off-screen textarea (one doc.createElement(\'textarea\') and one appendChild(); found ' +
             countOccurrences(src, 'createElement(') + ' createElement( and ' + countOccurrences(src, 'appendChild(') + ' appendChild()');
    }
    const attrNames = [];
    const attrRe = /setAttribute\(\s*'([^']+)'/g;
    let attrMatch;
    while ((attrMatch = attrRe.exec(src)) !== null) attrNames.push(attrMatch[1]);
    if (attrNames.length !== countOccurrences(src, 'setAttribute(')) {
        fail(KEYBOARD_SCRIPT + ': the keyboard writes only these attributes, never src, href or an event handler: ' + KEYBOARD_ATTRS.join(', ') +
             '; a setAttribute( call names its attribute other than as a quoted literal');
    }
    attrNames.forEach(function (n) {
        if (KEYBOARD_ATTRS.indexOf(n) === -1) fail(KEYBOARD_SCRIPT + ': the keyboard writes only these attributes, never src, href or an event handler: ' + KEYBOARD_ATTRS.join(', ') + '; found ' + n);
    });
    if (/\beval\s*\(|\bFunction\s*\(/.test(src)) fail(KEYBOARD_SCRIPT + ': runs a string as code (eval or Function)');
    if (/\bset(?:Timeout|Interval)\s*\(\s*['"`]/.test(src)) fail(KEYBOARD_SCRIPT + ': passes a string to setTimeout or setInterval');
    if (/(?:\.value|location(?:\.\w+)?)\s*(?:[-+*\/%&|^]|\|\||&&|\?\?|\*\*|<<|>>>?)?=[^=]/.test(src)) fail(KEYBOARD_SCRIPT + ': assigns a value or a location; edits go through execCommand or setRangeText');
    if (countOccurrences(src, KEYBOARD_PREVIEW_HOST) !== 1) fail(KEYBOARD_SCRIPT + ': the preview host pattern ' + KEYBOARD_PREVIEW_HOST + ' must appear exactly once, found ' + countOccurrences(src, KEYBOARD_PREVIEW_HOST));
    const otherHosts = src.split(KEYBOARD_PREVIEW_HOST).join('').match(KEYBOARD_HOSTNAME) || [];
    if (otherHosts.length) fail(KEYBOARD_SCRIPT + ': names a hostname or URL other than the preview host pattern: ' + otherHosts.join(', '));
    (src.match(/window\.(\w+)/g) || []).forEach(function (w) {
        if (KEYBOARD_WINDOW_PROPS.indexOf(w.slice(7)) === -1) fail(KEYBOARD_SCRIPT + ': reads ' + w + '; it may touch only ' + KEYBOARD_WINDOW_PROPS.join(', '));
    });
    ['localStorage.getItem(', 'localStorage.setItem(', 'clipboard.writeText(', "querySelector('#kb-copy-note')"].forEach(function (needle) {
        if (countOccurrences(src, needle) !== 1) fail(KEYBOARD_SCRIPT + ': expected "' + needle + '" exactly once, found ' + countOccurrences(src, needle));
    });
    // Analytics: one call, inside kbTrack, against the allowlist.
    if (countOccurrences(src, 'gtag(') !== 1) fail(KEYBOARD_SCRIPT + ': expected exactly one "gtag(", inside kbTrack, found ' + countOccurrences(src, 'gtag('));
    const fnAt = src.indexOf('\n    function kbTrack(name, params) {');
    const fnEnd = src.indexOf('\n    }\n', fnAt);
    if (fnAt === -1 || fnEnd === -1 || src.indexOf('gtag(') < fnAt || src.indexOf('gtag(') > fnEnd) fail(KEYBOARD_SCRIPT + ': the one "gtag(" must sit inside function kbTrack(name, params)');
    let eventCount = 0;
    Object.keys(events).forEach(function (name) {
        if (!/^[a-z]+(?:_[a-z]+)*$/.test(name)) fail(KEYBOARD_SCRIPT + ': KB_EVENTS name "' + name + '" is not snake_case');
        Object.keys(events[name]).forEach(function (param) {
            if (ANALYTICS_FREE_TEXT.indexOf(param) !== -1 || !/^[a-z]+(?:_[a-z]+)*$/.test(param)) fail(KEYBOARD_SCRIPT + ': KB_EVENTS.' + name + ' has the parameter "' + param + '"');
            const vals = events[name][param];
            if (!Array.isArray(vals) || !vals.length || vals.some(function (v) { return typeof v !== 'boolean' && !(typeof v === 'string' && /^[A-Za-z_]+$/.test(v)); })) {
                fail(KEYBOARD_SCRIPT + ': KB_EVENTS.' + name + '.' + param + ' must list fixed values (words or booleans)');
            }
        });
        eventCount += 1;
    });
    const calls = src.match(/kbTrack\([^)]*\)/g) || [];
    calls.filter(function (c) { return c !== 'kbTrack(name, params)'; }).forEach(function (c) {
        const m = /^kbTrack\('([a-z_]+)', \{([^}]*)\}\)$/.exec(c);
        if (!m || !events[m[1]]) fail(KEYBOARD_SCRIPT + ': ' + c + ' must name an event in KB_EVENTS with an object literal of its parameters');
        const names = (m[2].match(/(\w+):/g) || []).map(function (s) { return s.slice(0, -1); });
        if (names.sort().join() !== Object.keys(events[m[1]]).sort().join()) fail(KEYBOARD_SCRIPT + ': ' + c + ' must pass exactly the parameters KB_EVENTS lists for ' + m[1]);
    });
    // Letter sounds: every path comes from CYRILLIC_DATA, and the soft sign plays at the rate js/core.js uses.
    if (/mp3|audio\//.test(src)) fail(KEYBOARD_SCRIPT + ': names an audio file; the clips come only from CYRILLIC_DATA in js/core.js');
    const coreRates = fs.readFileSync(path.join(ROOT, 'js', 'core.js'), 'utf8').match(/playbackRate = (\d+(?:\.\d+)?);/g) || [];
    const kbRate = /\n    var KB_SOFT_SIGN_RATE = (\d+(?:\.\d+)?);\n/.exec(src);
    if (coreRates.length !== 1 || !kbRate || coreRates[0] !== 'playbackRate = ' + kbRate[1] + ';') {
        fail(KEYBOARD_SCRIPT + ': KB_SOFT_SIGN_RATE must equal the one playbackRate in js/core.js (' + coreRates.join(', ') + ')');
    }
    return {
        table: { keys: keys, layouts: layouts, names: names },
        summary: 'soft sign at ' + kbRate[1] + ' as in js/core.js, no audio path of its own; 48 key positions, 47 on screen, 2 layouts each with the 33 letters in both cases exactly once and no ' +
            'letter outside Cyrillic, the agreed punctuation and number row, every position matching the reference strings; ' + symbols.length + ' symbols on the on-screen keys, each with a spoken name in ' +
            'KB_KEY_NAMES and none other named; ' + KEYBOARD_BANNED.length + ' banned strings, eval, ' +
            'Function and string timers absent; one created element, attributes only from the fixed list; one hostname, the preview-only test pattern; window touched only for ' + KEYBOARD_WINDOW_PROPS.join(', ') + '; one gtag( inside ' +
            'kbTrack, ' + eventCount + ' events in KB_EVENTS, ' + (calls.length - 1) + ' kbTrack call(s), each on the allowlist',
    };
}

// A page that loads js/keyboard.js (through pageScripts) carries the keyboard's
// markup, and only such a page does. Every key button is exactly the markup the
// table gives for the phonetic layout, unshifted, in on-screen order, so the
// static page and the script can never disagree; the text box carries its
// attributes and sits in no form; the controls the script reads are each there
// once. Returns the number of key buttons checked.
const KEYBOARD_PAGE_SCRIPT = '/' + KEYBOARD_SCRIPT;
const KEYBOARD_CONTROLS = ['backspace', 'delete', 'caps', 'enter', 'shift', 'space', 'copy', 'selectall', 'undo', 'redo', 'clear'];
function keyboardEscape(s) {
    return s.replace(/[&<>"\\`]/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\\': '&#92;', '`': '&#96;' }[c];
    });
}
// The inner span of an on-screen key's sr-only name, for the character ch (raw,
// not escaped) the key types: a Cyrillic letter in a lang ru span guarded from
// translation, with the space before it inside (F2); a digit or symbol by its
// spoken name from KB_KEY_NAMES (a digit as itself) in a kb-name span, which a
// translator may translate. The one rule for the static markup and the label check.
function keyboardNameSpan(ch, names) {
    const c = ch.charCodeAt(0);
    if (ch.length === 1 && c >= 0x0400 && c <= 0x04FF) return '<span lang="ru" translate="no" class="notranslate"> ' + keyboardEscape(ch) + '</span>';
    return '<span class="kb-name"> ' + keyboardEscape(Object.prototype.hasOwnProperty.call(names, ch) ? names[ch] : ch) + '</span>';
}
function assertKeyboardPage(page, sp, table, answerInputAttrs) {
    const label = sp.slug + ' (standalone page)';
    const main = page.slice(page.indexOf('<main>'), page.indexOf('</main>'));
    if (sp.guardedLetterTools !== true) fail(label + ': a page that loads ' + KEYBOARD_PAGE_SCRIPT + ' must set guardedLetterTools: true');
    if (countOccurrences(main, '<div id="russian-keyboard-app" class="kb-app">') !== 1) fail(label + ': expected one <div id="russian-keyboard-app" class="kb-app"> in <main>');
    // Key buttons, in table order.
    let at = -1, checked = 0, named = 0;
    table.keys.filter(function (k) { return k[3] !== null; }).forEach(function (k) {
        const code = k[0], raw = table.layouts.phonetic[code][0], ch = keyboardEscape(raw);
        const hint = keyboardEscape(code.indexOf('Key') === 0 ? k[2] : k[1]);
        const nameSpan = keyboardNameSpan(raw, table.names);
        if (nameSpan.indexOf('kb-name') !== -1) named += 1;
        const want = '<button type="button" class="kb-key" data-code="' + code + '" data-letter="' + ch + '" aria-labelledby="kb-l-' + code + '"> ' +
            '<span class="kb-glyph notranslate" translate="no" lang="ru">' + ch + '</span> ' +
            '<span class="kb-hint" aria-hidden="true">' + hint + '</span> ' +
            '<span id="kb-l-' + code + '" class="sr-only" aria-hidden="true">Type' + nameSpan + '</span> </button>';
        if (countOccurrences(main, want) !== 1) fail(label + ': the ' + code + ' key must be exactly ' + want);
        const here = main.indexOf(want);
        if (here < at) fail(label + ': the ' + code + ' key is out of on-screen order');
        at = here;
        checked += 1;
    });
    if (countOccurrences(main, 'class="kb-key"') !== checked) fail(label + ': expected ' + checked + ' key buttons, found ' + countOccurrences(main, 'class="kb-key"'));
    if (countOccurrences(main, 'class="kb-name"') !== named) fail(label + ': expected ' + named + ' kb-name spans (the digit and symbol keys), found ' + countOccurrences(main, 'class="kb-name"'));
    sp.__keyboardNamed = named;
    // The text box.
    if (countOccurrences(main, '<textarea') !== 1) fail(label + ': expected exactly one <textarea> in <main>');
    const box = openingTagWithId(page, 'kb-text', label);
    ['lang="ru"', 'inputmode="none"'].concat(answerInputAttrs).forEach(function (a) {
        if (countOccurrences(box, ' ' + a) !== 1) fail(label + ': the text box must carry ' + a + ', found ' + box);
    });
    if (countOccurrences(main, '<label for="kb-text"') !== 1) fail(label + ': the text box needs one <label for="kb-text">');
    if (countOccurrences(page, '<form') !== 0) fail(label + ': carries a <form>; the text box sits in no form, so nothing typed can be submitted');
    // The controls the script reads, each once.
    KEYBOARD_CONTROLS.forEach(function (c) {
        if (countOccurrences(main, 'data-kb="' + c + '"') !== 1) fail(label + ': expected one data-kb="' + c + '" control');
    });
    ['shift', 'caps'].forEach(function (c) {
        if (countOccurrences(main, 'data-kb="' + c + '" aria-pressed="false"') !== 1) fail(label + ': the ' + c + ' button starts with aria-pressed="false"');
    });
    ['kb-input', 'kb-sound', 'kb-phone'].forEach(function (id) {
        const tag = openingTagWithId(page, id, label);
        const named = /\saria-labelledby="([^"]+)"/.exec(tag);
        if (!/\stype="checkbox"/.test(tag) || !named || countOccurrences(main, 'id="' + named[1] + '"') !== 1) {
            fail(label + ': #' + id + ' must be a checkbox named by aria-labelledby, found ' + tag);
        }
    });
    if (countOccurrences(main, 'name="kb-layout"') !== 2 || countOccurrences(main, 'name="kb-layout" value="phonetic" checked>') !== 1 ||
        countOccurrences(main, 'name="kb-layout" value="jcuken">') !== 1) {
        fail(label + ': expected two layout radios, phonetic (checked) and jcuken');
    }
    if (countOccurrences(main, '<p id="kb-phone-hint" class="kb-phone-hint" hidden>Tap the text box to type.</p>') !== 1 ||
        countOccurrences(main, 'kb-phone-hint') !== 2) {
        fail(label + ': expected the phone-keyboard hint exactly once, hidden: <p id="kb-phone-hint" class="kb-phone-hint" hidden>Tap the text box to type.</p>');
    }
    if (countOccurrences(main, 'role="status"') !== 1 || countOccurrences(main, '<div id="kb-status" class="sr-only" role="status"></div>') !== 1) {
        fail(label + ': expected exactly one status region, <div id="kb-status" class="sr-only" role="status"></div>');
    }
    // The note under the action row: static, empty, hidden and aria-hidden, once, directly after the Copy
    // button. The script fills it and shows it for a moment; #kb-status stays the one announcement.
    const COPY_NOTE = '<span id="kb-copy-note" class="kb-copy-note" aria-hidden="true" hidden></span>';
    if (countOccurrences(main, COPY_NOTE) !== 1 || countOccurrences(page, 'kb-copy-note') !== 2 ||
        (main.match(/<button type="button" class="kb-action" data-kb="copy">Copy<\/button>\s*<span id="kb-copy-note" class="kb-copy-note" aria-hidden="true" hidden><\/span>/g) || []).length !== 1) {
        fail(label + ': expected the copy note exactly once, empty and hidden, directly after the Copy button: ' + COPY_NOTE);
    }
    // The prose card below the tool: kb-prose is the only hook for its measure and
    // spacing in css/styles.css, so it is there once and on nothing else.
    if (countOccurrences(main, '<div class="card kb-prose">') !== 1 || countOccurrences(page, 'kb-prose') !== 1) {
        fail(label + ': expected the prose card <div class="card kb-prose"> exactly once in <main>, and kb-prose nowhere else on the page');
    }
    return checked;
}

// Every onclick="..." attribute in `html`, as raw attribute text plus its offset.
// This is the strict matcher the two rules below read. It only recognises the one
// spelling the codebase uses, which is why onclickOccurrences() exists to prove
// that no other spelling slipped in.
function onclickAttrs(html) {
    const out = [];
    const re = /onclick="([^"]*)"/g;
    let m;
    while ((m = re.exec(html)) !== null) out.push({ attr: m[1], index: m.index });
    return out;
}

// Permissive count of onclick attribute occurrences: any case, optional
// whitespace around the equals sign, any quote style or unquoted. Restricted to
// positions inside a tag, so the word appearing in prose or a comment is not
// counted. On the current tree both counts agree exactly (174 in article content,
// 66 in index.html, 27 in an emitted page) and there are no incidental
// occurrences at all, so the restriction changes nothing today; it is there so a
// future article that merely writes the word cannot fail the build.
function onclickOccurrences(html) {
    const out = [];
    const re = /onclick\s*=/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
        const lt = html.lastIndexOf('<', m.index);
        const gt = html.lastIndexOf('>', m.index);
        if (lt > gt) out.push(m.index);
    }
    return out;
}

// Every onchange="..." attribute in `html`, strict, and the permissive count of
// any spelling inside a tag: the same pair as onclickAttrs and
// onclickOccurrences, for the one page that allows onchange in <main>.
function onchangeAttrs(html) {
    const out = [];
    const re = /onchange="([^"]*)"/g;
    let m;
    while ((m = re.exec(html)) !== null) out.push({ attr: m[1], index: m.index });
    return out;
}

function onchangeOccurrences(html) {
    const out = [];
    const re = /onchange\s*=/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
        const lt = html.lastIndexOf('<', m.index);
        const gt = html.lastIndexOf('>', m.index);
        if (lt > gt) out.push(m.index);
    }
    return out;
}

// Fails unless the strict matcher saw every occurrence the permissive counter
// found. Without this, an attribute written in any other spelling would be
// skipped by both rules below and the build would still pass.
function assertOnclickCoverage(html, label) {
    const strict = onclickAttrs(html);
    const loose = onclickOccurrences(html);
    if (strict.length === loose.length) return strict.length;
    const seen = {};
    strict.forEach(function (a) { seen[a.index] = true; });
    const missed = loose.filter(function (i) { return !seen[i]; });
    const at = missed.length ? missed[0] : loose[0];
    const around = html.slice(Math.max(0, at - 80), at + 80).replace(/\n/g, ' ');
    fail(label + ': onclick coverage mismatch. The permissive count found ' + loose.length +
         ' attribute occurrences but the strict matcher returned ' + strict.length +
         '. First unmatched occurrence at offset ' + at + ', around: ' + around);
}

// ---- internal links: every target must resolve ----
//
// Nothing else in this script looks at an href, so a mistyped slug ships as a
// 404 that only a crawler or a reader finds. The reference sets are read from
// source rather than restated here: article ids from js/articles.js, SPA routes
// from VALID_PAGES in js/core.js, rule sources from _redirects, and files from
// disk. A retired path such as /articles/cyrillic-handwriting is therefore
// accepted, because _redirects 301s it to a live article.
//
// A path that _redirects answers with 404 is denied before any accepting class
// is tried, because such a path is deliberately unreachable whether or not a
// file sits behind it: /CLAUDE.md is a real file on disk and still a dead link.
//
// href="#" is allowed. The Bluesky and Reddit share buttons are controls with no
// destination, which is the carve-out recorded in CLAUDE.md.
//
// This is a structural check against source, not a crawl of the live site.
// The file-on-disk class assumes a committed file is published; it does not
// prove Netlify serves it. Live reachability is checked separately, on the
// Deploy Preview and in production.
const ARTICLE_PATH = '/articles/';
// Both hostnames the site answers on. An absolute link to either is resolved
// like a root-relative path, so it cannot escape the checks below.
const SAME_ORIGIN_HOSTS = ['cyrilica.com', 'www.cyrilica.com'];
const ATTR_HREF    = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;
const ATTR_ONCLICK = /\sonclick\s*=\s*"([^"]*)"/i;
const ATTR_ID      = /\sid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;

function attrValue(m) {
    return (m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]).trim();
}

// Strict matcher plus a permissive counter, the same pairing as the onclick
// rules above: if any anchor escapes the matcher the two counts disagree and the
// build fails rather than skipping that link in silence.
function anchorTags(html) {
    const out = [];
    const re = /<a\b([^>]*)>/gi;
    let m;
    while ((m = re.exec(html)) !== null) out.push({ attrs: m[1], index: m.index });
    return out;
}

function anchorOccurrences(html) {
    const out = [];
    const re = /<a\b/gi;
    let m;
    while ((m = re.exec(html)) !== null) out.push(m.index);
    return out;
}

function idsIn(html) {
    const out = Object.create(null);
    ATTR_ID.lastIndex = 0;
    let m;
    while ((m = ATTR_ID.exec(html)) !== null) out[attrValue(m)] = true;
    return out;
}

// A root-relative path naming a real committed file. This is the last class
// tried. It refuses anything resolving outside the repo, and anything this
// script writes: articles/SLUG.html and teachers.html exist only after a build,
// so without that exclusion the same link would pass on a built tree and fail on
// a clean one. `outputs` is derived from the write paths themselves, never
// restated, so a new output is excluded the moment it is added.
function isFileOnDisk(p, outputs) {
    let decoded;
    try { decoded = decodeURIComponent(p); } catch (e) { return false; }
    const abs = path.resolve(ROOT, '.' + decoded);
    if (abs !== ROOT && abs.indexOf(ROOT + path.sep) !== 0) return false;
    for (let i = 0; i < outputs.length; i++) {
        if (abs === outputs[i] || abs.indexOf(outputs[i] + path.sep) === 0) return false;
    }
    try { return fs.statSync(abs).isFile(); } catch (e) { return false; }
}

// Cross-page fragments cannot be checked while a page is being built, because
// the id lives in another document that may not be emitted yet. They are
// recorded during the per-page pass and resolved once every document exists,
// against ids collected from the documents themselves rather than a list.
function resolveCrossPageFragments(pending, idsByPath) {
    pending.forEach(function (f) {
        const ids = idsByPath[f.target];
        if (!ids) {
            fail(f.from + ': <a href="' + f.href + '"> points at a fragment on ' + f.target +
                 ', but no document was collected for that path, so the id cannot be checked.');
        }
        if (!ids[f.frag]) {
            fail(f.from + ': <a href="' + f.href + '"> points at #' + f.frag + ' on ' + f.target +
                 ', but that document has no element with id="' + f.frag + '".');
        }
    });
    return pending.length;
}

function assertInternalLinks(html, label, refs) {
    const strict = anchorTags(html);
    const loose = anchorOccurrences(html);
    if (strict.length !== loose.length) {
        fail(label + ': anchor coverage mismatch. The permissive count found ' + loose.length +
             ' <a tags but the strict matcher returned ' + strict.length +
             '. An anchor whose opening tag contains ">" would be skipped by the checks below.');
    }
    const ids = idsIn(html);
    let checked = 0;
    strict.forEach(function (a) {
        const hrefMatch = ATTR_HREF.exec(a.attrs);
        // The shell's prev/next controls carry no href until pre-render adds one.
        if (!hrefMatch) return;
        const href = attrValue(hrefMatch);
        checked += 1;
        const onclickMatch = ATTR_ONCLICK.exec(a.attrs);
        const onclick = onclickMatch ? onclickMatch[1] : '';
        const where = label + ': <a href="' + href + '">';

        // 1. The href and the router call must agree. A link whose onclick opens
        //    something other than its href behaves one way on a left-click and
        //    another on a middle-click, and only one of the two can be right.
        const navArticle = /\bnavTo\(\s*event\s*,\s*null\s*,\s*'([^']*)'\s*\)/.exec(onclick) ||
                           /\bnavToArticle\(\s*event\s*,\s*'([^']*)'\s*\)/.exec(onclick);
        if (navArticle && href !== ARTICLE_PATH + navArticle[1]) {
            fail(where + ' opens article ' + JSON.stringify(navArticle[1]) +
                 ' but its href is not ' + ARTICLE_PATH + navArticle[1] + '.');
        }
        const navPage = /\bnavTo\(\s*event\s*,\s*'([^']*)'\s*,\s*null\s*\)/.exec(onclick);
        if (navPage) {
            const want = navPage[1] === 'home' ? '/' : '/' + navPage[1];
            if (href !== want) {
                fail(where + ' opens page ' + JSON.stringify(navPage[1]) +
                     ' but its href is not ' + want + '.');
            }
        }

        // 2. Resolve the target.
        if (href === '#') return;
        if (href.charAt(0) === '#') {
            const frag = href.slice(1);
            if (!ids[frag]) {
                fail(where + ' is a same-page fragment but no element in this document has id="' + frag + '".');
            }
            return;
        }
        if (/^(?:mailto:|tel:)/i.test(href)) return;

        let target = href;
        if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
            if (!/^https?:/i.test(href)) {
                fail(where + ' uses a scheme that is neither http, https, mailto nor tel.');
            }
            let u = null;
            try {
                u = new URL(href);
            } catch (e) {
                fail(where + ' is not a parsable URL: ' + e.message);
            }
            if (SAME_ORIGIN_HOSTS.indexOf(u.hostname.toLowerCase()) === -1) return;
            // Same-origin absolute: resolved exactly like a root-relative path,
            // so an absolute link to a page the site does not have cannot pass.
            target = u.pathname + u.hash;
        } else if (href.charAt(0) !== '/') {
            fail(where + ' is relative. Article URLs live one directory deep, so a ' +
                 'relative href resolves differently on /articles/SLUG than on the shell.');
        }

        const hashAt = target.indexOf('#');
        const frag = hashAt === -1 ? '' : target.slice(hashAt + 1);
        if (hashAt !== -1) target = target.slice(0, hashAt);
        const queryAt = target.indexOf('?');
        if (queryAt !== -1) target = target.slice(0, queryAt);

        // No normalization: a trailing slash is a different URL from the canonical
        // one, and canonical URLs on this site have none. There are zero such hrefs
        // today.
        if (target.length > 1 && target.slice(-1) === '/') {
            fail(where + ' has a trailing slash. Canonical URLs on this site have none.');
        }
        const clean = target;

        // Denied before anything can accept it.
        const deniedBy = refs.denied.filter(function (d) {
            return d.exact !== undefined ? clean === d.exact : clean.indexOf(d.prefix) === 0;
        })[0];
        if (deniedBy) {
            fail(where + ' is covered by the _redirects rule "' + deniedBy.rule +
                 '", which answers 404. That path is deliberately unreachable, so the link is ' +
                 'dead even though a file sits behind it.');
        }

        // Record the fragment only for the three classes whose documents this
        // build produces. A _redirects source resolves to somewhere else and a
        // file on disk is an asset, so neither has ids to check here.
        const accept = function () {
            if (frag) refs.pendingFragments.push({ from: label, target: clean, frag: frag, href: href });
        };
        if (refs.routes[clean]) return accept();
        if (refs.standalone[clean]) return accept();
        if (clean.indexOf(ARTICLE_PATH) === 0 && refs.articles[clean.slice(ARTICLE_PATH.length)]) return accept();
        if (refs.redirectSources[clean]) return;
        if (isFileOnDisk(clean, refs.outputs)) return;
        fail(where + ' does not resolve to anything the site has. Tried: an article slug in ' +
             'ARTICLE_ORDER, an SPA route in VALID_PAGES, a standalone page in ' +
             'scripts/standalone-pages.js, a _redirects source, and a file on disk.');
    });
    return checked;
}

// ---- media embedded by a standalone page ----
//
// A standalone page may embed video. Four things can go wrong quietly. The file
// is not committed, so the page ships a broken element. The file grows, so a
// page that was cheap becomes expensive and nobody notices until it is slow.
// The element gains an autoplay attribute, which starts the download before any
// script can decide and which prefers-reduced-motion cannot stop. Or preload
// creeps back up from "none", which costs every visitor the clip whether or not
// they ever look at it.
//
// All of it is read off the emitted bytes, and the limits are exact byte counts
// rather than "about a megabyte". Script bodies are stripped first: the page's
// own behaviour script talks about these elements in its comments, and a
// sentence is not a tag.
const MEDIA_PREFIX = '/media/';
const MEDIA_VIDEO_MAX_BYTES = 1536 * 1024;   // 1.5 MB
const MEDIA_POSTER_MAX_BYTES = 50 * 1024;    // 50 KB
const ATTR_POSTER  = /\sposter\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;
const ATTR_WIDTH   = /\swidth\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;
const ATTR_HEIGHT  = /\sheight\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;
const ATTR_PRELOAD = /\spreload\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;

// A boolean attribute: present, not the tail of a longer attribute name, and
// whether or not it carries a value.
function hasBooleanAttr(attrs, name) {
    return new RegExp('\\s' + name + '(?=[\\s=>]|$)', 'i').test(attrs + ' ');
}

function videoTagAttrs(html) {
    const out = [];
    const re = /<video\b([^>]*)>/gi;
    let m;
    const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    while ((m = re.exec(markup)) !== null) out.push(m[1]);
    return out;
}

function assertStandaloneMedia(html, label) {
    const refs = [];
    videoTagAttrs(html).forEach(function (attrs) {
        ['muted', 'loop', 'playsinline'].forEach(function (flag) {
            if (!hasBooleanAttr(attrs, flag)) {
                fail(label + ': a video element has no ' + flag + ' attribute. Attributes seen: ' + attrs.trim());
            }
        });
        if (hasBooleanAttr(attrs, 'autoplay')) {
            fail(label + ': a video element carries autoplay. Autoplay in the markup begins the download ' +
                 'before any script can decide, and prefers-reduced-motion cannot stop it. Playback is ' +
                 'started from the page script instead. Attributes seen: ' + attrs.trim());
        }
        const preload = ATTR_PRELOAD.exec(attrs);
        if (!preload || attrValue(preload) !== 'none') {
            fail(label + ': a video element must carry preload="none", found ' +
                 (preload ? JSON.stringify(attrValue(preload)) : 'no preload attribute') +
                 '. Anything else fetches the clip for every visitor, including one who asked for ' +
                 'reduced motion and will never see it play. Attributes seen: ' + attrs.trim());
        }
        const w = ATTR_WIDTH.exec(attrs);
        const h = ATTR_HEIGHT.exec(attrs);
        if (!w || !h || !/^[0-9]+$/.test(attrValue(w)) || !/^[0-9]+$/.test(attrValue(h))) {
            fail(label + ': a video element must carry numeric width and height attributes, so the box is ' +
                 'reserved at its real aspect ratio before any bytes arrive. Attributes seen: ' + attrs.trim());
        }
        const src = ATTR_SRC.exec(attrs);
        const poster = ATTR_POSTER.exec(attrs);
        if (!src) fail(label + ': a video element has no src. Attributes seen: ' + attrs.trim());
        if (!poster) {
            fail(label + ': a video element has no poster. With preload="none" the poster is the only thing ' +
                 'a visitor sees before pressing play. Attributes seen: ' + attrs.trim());
        }
        refs.push({ kind: 'video src', url: attrValue(src), limit: MEDIA_VIDEO_MAX_BYTES });
        refs.push({ kind: 'poster', url: attrValue(poster), limit: MEDIA_POSTER_MAX_BYTES });
    });
    refs.forEach(function (r) {
        if (r.url.indexOf(MEDIA_PREFIX) !== 0) {
            fail(label + ': ' + r.kind + ' "' + r.url + '" must be a root-relative path under ' + MEDIA_PREFIX +
                 ', which is where committed page media lives and the only prefix the caching and edge rules cover.');
        }
        const file = path.join(ROOT, r.url.slice(1));
        if (!fs.existsSync(file)) {
            fail(label + ': ' + r.kind + ' "' + r.url + '" is not on disk at ' + r.url.slice(1) +
                 '. Media under ' + MEDIA_PREFIX + ' is a committed input, not build output, so a missing ' +
                 'file here is a broken element in production.');
        }
        const bytes = fs.statSync(file).size;
        if (bytes > r.limit) {
            fail(label + ': ' + r.kind + ' "' + r.url + '" is ' + bytes + ' bytes, over the ' + r.limit +
                 ' byte limit. Re-encode it or raise the limit deliberately.');
        }
    });
    return refs;
}

// The excludedPath array in head-rewrite.ts, parsed into exact strings. A
// substring search was enough while the only standalone slug was "teachers";
// a two-letter slug like "es" is a substring of half the file. Line comments
// are stripped first so a quoted word in a comment can never count as an entry.
function parseExcludedPath(src) {
    const m = /excludedPath:\s*\[([\s\S]*?)\]/.exec(src);
    if (!m) fail('netlify/edge-functions/head-rewrite.ts: could not find the excludedPath array');
    const body = m[1].replace(/\/\/[^\n]*/g, '');
    return (body.match(/"[^"]*"/g) || []).map(function (q) { return q.slice(1, -1); });
}

// The guard a page translator honours, on one opening tag: translate="no" for
// Chrome's translator and the notranslate class for Google's translate proxy.
function hasTranslateGuard(tag) {
    const cls = /\sclass="([^"]*)"/.exec(tag);
    return /\stranslate="no"/.test(tag) && !!cls && cls[1].split(/\s+/).indexOf('notranslate') !== -1;
}

// The opening tag of the one element with id="<id>" in `html`. Fails unless
// there is exactly one.
function openingTagWithId(html, id, label) {
    const attrs = '(?:[^>"\']|"[^"]*"|\'[^\']*\')*';
    const tags = html.match(new RegExp('<[a-zA-Z][a-zA-Z0-9-]*' + attrs + '\\sid="' + id + '"' + attrs + '>', 'g')) || [];
    if (tags.length !== 1) fail(label + ': expected one element with id="' + id + '", found ' + tags.length);
    return tags[0];
}

// Every run of text in `html` that contains a Cyrillic letter, with what is open
// around it: a translation guard, a lang="ru" element, or one of the quiz's own
// letter elements (a study grid, #current-char, #current-char-lower). A small tag
// scanner, enough for hand-written markup: comments are skipped, void elements
// never open, and script and style bodies are not text.
function cyrillicTextRuns(html) {
    const VOID = ['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'];
    const tagRe = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
    const stack = [];
    const runs = [];
    let last = 0;
    let m;
    const take = function (text) {
        if (!/[\u0400-\u04FF]/.test(text)) return;
        runs.push({
            text: text.trim(),
            guarded: stack.some(function (e) { return e.guard; }),
            russian: stack.some(function (e) { return e.ru; }),
            quiz: stack.some(function (e) { return e.quiz; }),
        });
    };
    while ((m = tagRe.exec(html)) !== null) {
        take(html.slice(last, m.index));
        last = tagRe.lastIndex;
        if (m[0].indexOf('<!--') === 0) continue;
        const name = m[2].toLowerCase();
        if (m[1]) {
            for (let i = stack.length - 1; i >= 0; i--) {
                if (stack[i].name === name) { stack.length = i; break; }
            }
            continue;
        }
        if (VOID.indexOf(name) !== -1 || /\/\s*$/.test(m[3])) continue;
        if (name === 'script' || name === 'style') {
            const end = html.indexOf('</' + name, last);
            if (end === -1) break;
            tagRe.lastIndex = last = end;
            continue;
        }
        stack.push({
            name: name,
            guard: hasTranslateGuard(m[0]),
            ru: /\slang="ru"/.test(m[3]),
            quiz: /\sid="current-char(?:-lower)?"/.test(m[3]) || /\sclass="[^"]*\breference-grid\b/.test(m[3]),
        });
    }
    take(html.slice(last));
    return runs;
}

// Translation guards on a standalone page's <main> (mainHtml runs from <main>
// to </main>): every Cyrillic letter sits inside an element with translate="no"
// and class notranslate, and outside the quiz's own grids and letter that
// element is also lang="ru", which is what ru() in standalone-pages.js emits.
// Runs on every page with quizPage and every page with guardedLetterTools, and
// records its counts on sp for the pass line.
function assertMainCyrillicGuards(mainHtml, sp) {
    const runs = cyrillicTextRuns(mainHtml);
    runs.forEach(function (r) {
        if (!r.guarded) {
            fail(sp.slug + ': Cyrillic text "' + r.text.slice(0, 60) + '" in <main> is not inside an element with translate="no" and class notranslate');
        }
        if (!r.quiz && !r.russian) {
            fail(sp.slug + ': Cyrillic text "' + r.text.slice(0, 60) + '" in the <main> prose is not inside a lang="ru" element; wrap it with ru() in scripts/standalone-pages.js');
        }
    });
    sp.__cyrillicRuns = runs.length;
    sp.__proseRuns = runs.filter(function (r) { return !r.quiz; }).length;
    // Spacing under translation: a translator drops a space, or a closing
    // bracket or comma, that sits just outside a guarded span, and keeps what is
    // inside it. So every ru()/rom() span in <main> takes the space before it
    // and the punctuation and space after it.
    const guardRe = /<span (?:lang="ru" )?translate="no" class="notranslate">[^<]*<\/span>/g;
    let g;
    let guardSpans = 0;
    while ((g = guardRe.exec(mainHtml)) !== null) {
        guardSpans += 1;
        const before = mainHtml.charAt(g.index - 1);
        const after = mainHtml.charAt(g.index + g[0].length);
        if (/\s/.test(before) || /[\s,.;:!?)\]]/.test(after)) {
            const ctx = mainHtml.slice(Math.max(0, g.index - 20), g.index + g[0].length + 20).replace(/\s+/g, ' ');
            fail(sp.slug + ': a guarded span has ' + (/\s/.test(before) ? 'a space just before it' : 'a space or punctuation just after it') +
                 '; move it inside the span (ru(\' X \') / rom(\' x, \')), or a translator drops it: ...' + ctx + '...');
        }
    }
    sp.__guardSpans = guardSpans;
}

// Every share handler call in `content`, with the function name and the first
// argument. The first-argument pattern tolerates escapes so that malformed input
// is reported by the checks below rather than skipped by the matcher.
function shareHandlersIn(content) {
    const out = [];
    SHARE_FNS.forEach(function (fn) {
        const re = new RegExp(fn + "\\('((?:[^'\\\\]|\\\\.)*)'", 'g');
        let m;
        while ((m = re.exec(content)) !== null) {
            out.push({ fn: fn, id: m[1].replace(/\\(.)/g, '$1') });
        }
    });
    return out;
}

// An onclick attribute is the body of an event handler function, so `return` at
// the top level is legal there. Compiling it as a function body is what the
// browser does, and is why this uses Function rather than vm.Script.
function onclickParses(attr) {
    try {
        new Function(attr);
        return null;
    } catch (e) {
        return e.message;
    }
}

// ---- JSON-LD inspection, for the breadcrumb assertions below ----
//
// The breadcrumb invariant is about JSON-LD objects, not about how the JSON
// happens to be serialised, so these parse the blocks rather than grepping for
// a spelling. A future reformat of index.html or of the emitted schema cannot
// defeat them.
//
// Attribute order and quote style both vary in practice: the shell writes
// <script type="application/ld+json"> while the emitted article schema writes
// <script id="article-schema" type="application/ld+json">. Our generated JSON-LD
// does not contain a literal </script>, so a lazy match to the closing tag is
// safe for these controlled build inputs.
const LD_SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;

function ldAttr(attrs, name) {
    const m = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i').exec(attrs);
    if (!m) return null;
    return m[1] !== undefined ? m[1] : m[2];
}

// Every application/ld+json block in `html`, parsed. A block that does not
// parse fails the build rather than being skipped: a block that cannot be
// parsed cannot be counted, and skipping it would let a broken page satisfy
// the count.
function ldBlocks(html, label) {
    const out = [];
    let m;
    LD_SCRIPT.lastIndex = 0;
    while ((m = LD_SCRIPT.exec(html)) !== null) {
        const type = ldAttr(m[1], 'type');
        if (!type || type.trim().toLowerCase() !== 'application/ld+json') continue;
        let data;
        try {
            data = JSON.parse(m[2]);
        } catch (e) {
            fail(label + ': the application/ld+json block at character offset ' +
                 m.index + ' does not parse as JSON: ' + e.message);
        }
        out.push({ offset: m.index, id: ldAttr(m[1], 'id'), data: data });
    }
    return out;
}

function isBreadcrumb(node) {
    if (!node || typeof node !== 'object') return false;
    const t = node['@type'];
    return Array.isArray(t) ? t.indexOf('BreadcrumbList') !== -1 : t === 'BreadcrumbList';
}

// BreadcrumbList objects inside one parsed payload: a bare object, each object
// of a top-level array, and each object of a top-level "@graph" array. Those
// are the shapes this check covers. A BreadcrumbList nested as a property of
// another object (for example WebPage.breadcrumb) is not counted.
function breadcrumbNodes(payload) {
    const found = [];
    const roots = Array.isArray(payload) ? payload : [payload];
    roots.forEach(function (root) {
        if (isBreadcrumb(root)) found.push(root);
        if (root && typeof root === 'object' && Array.isArray(root['@graph'])) {
            root['@graph'].forEach(function (n) { if (isBreadcrumb(n)) found.push(n); });
        }
    });
    return found;
}

// Remove everything from startMarker (inclusive) to endMarker (exclusive).
// Both markers must occur exactly once and in order, else the build fails.
function cutBetween(haystack, startMarker, endMarker, label) {
    const ns = countOccurrences(haystack, startMarker);
    const ne = countOccurrences(haystack, endMarker);
    if (ns !== 1) fail(label + ': start marker expected once, found ' + ns);
    if (ne !== 1) fail(label + ': end marker expected once, found ' + ne);
    const s = haystack.indexOf(startMarker);
    const e = haystack.indexOf(endMarker);
    if (e <= s) fail(label + ': markers out of order');
    return haystack.slice(0, s) + haystack.slice(e);
}

// textContent semantics for emitted text nodes and attribute values.
function escapeHtml(s) {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// Reverse of the heads generator's escapeForHtml (only these four are applied).
function decodeHeads(s) {
    return s
        .replace(/&quot;/g, '"')
        .replace(/&gt;/g, '>')
        .replace(/&lt;/g, '<')
        .replace(/&amp;/g, '&');
}

// Browser textContent equivalent for article content: verified to contain no
// HTML entities and no script/style blocks, so a tag strip is exact. Fail if
// that verification ever stops holding.
function textContentOf(html) {
    if (/&[a-zA-Z#][a-zA-Z0-9]*;/.test(html)) {
        fail('article content now contains an HTML entity; textContent parity in pre-render.js needs an entity decoder');
    }
    if (/<script|<style/i.test(html)) {
        fail('article content now contains a script or style block; textContent parity in pre-render.js is no longer a plain tag strip');
    }
    return html.replace(/<[^>]+>/g, '');
}

// Identical to injectArticleSchema in core.js.
function deriveDescription(content) {
    const m = content.match(/<p\b[^>]*>([\s\S]*?)<\/p>/);
    if (!m) return '';
    const firstParaText = textContentOf(m[1]).trim();
    let desc = firstParaText.substring(0, 155);
    if (firstParaText.length > 155) {
        desc = desc.substring(0, desc.lastIndexOf(' ')) + '...';
    }
    return desc;
}

// Identical to injectArticleSchema in core.js.
function deriveWordCount(content) {
    return textContentOf(content).replace(/\s+/g, ' ').trim().split(' ').length;
}

// Identical to the related-card preview in showArticle (core.js).
function derivePreview(content) {
    const m = content.match(/<p\b[^>]*>([\s\S]*?)<\/p>/);
    const text = m ? textContentOf(m[1]) : '';
    return text.substring(0, 120).trim() + '...';
}

// ---- the /articles listing: one hand-written copy, checked against the data ----
//
// The listing in index.html is the only copy of the blurbs and the category
// descriptions, so it stays hand-written. Everything it shares with the data is
// asserted instead of restated: the order is ARTICLE_ORDER, the categories are
// ARTICLE_META sections, and each label is the article's title. Two labels are
// deliberately shorter than their titles; they are listed here, and an entry
// that is not in use or that equals the title fails the build, so the list
// cannot go stale.
const LISTING_LABELS = {
    'history-of-cyrillic': 'The History of the Cyrillic Alphabet',
    'how-to-type-cyrillic': 'How to Type Cyrillic on Any Device',
};
const LISTING_START = '<div class="articles-list">';
const LISTING_END = '<!-- Individual Article View';

// The listing region of a document: from the list's opening tag to the
// article-view comment. Both markers must occur exactly once, in order.
function listingRegion(html, label) {
    if (countOccurrences(html, LISTING_START) !== 1 || countOccurrences(html, LISTING_END) !== 1) {
        fail(label + ': expected exactly one ' + LISTING_START + ' and one ' + LISTING_END + ' around the articles listing');
    }
    const s = html.indexOf(LISTING_START);
    const e = html.indexOf(LISTING_END);
    if (e <= s) fail(label + ': the articles listing markers are out of order');
    return html.slice(s, e);
}

function assertArticleListing(template, order, meta, byId) {
    const list = listingRegion(template, 'index.html');
    // Strict matchers plus permissive counts, so markup the matcher cannot read
    // (a tag inside a blurb, a reordered attribute) fails instead of being skipped.
    const catRe = /<div class="article-category">\s*<div class="article-category-header">\s*<span>([^<]*)<\/span>\s*<\/div>\s*<div class="article-category-desc">([^<]*)<\/div>/g;
    const itemRe = /<a class="article-item" href="\/articles\/([a-z0-9-]+)" onclick="navTo\(event, null, '([a-z0-9-]+)'\)">\s*<div class="article-item-content">\s*<h3>([^<]*)<\/h3>\s*<p>([^<]*)<\/p>\s*<\/div>\s*<\/a>/g;
    const cats = [];
    let m;
    while ((m = catRe.exec(list)) !== null) cats.push({ name: decodeHeads(m[1]), desc: m[2].trim(), at: m.index });
    const catTags = countOccurrences(list, '<div class="article-category">');
    if (cats.length !== catTags) {
        fail('index.html listing: ' + catTags + ' <div class="article-category"> but only ' + cats.length +
             ' match the expected header and description markup');
    }
    const items = [];
    while ((m = itemRe.exec(list)) !== null) {
        const cat = cats.filter(function (c) { return c.at < m.index; }).pop();
        items.push({ slug: m[1], onclickSlug: m[2], label: decodeHeads(m[3]), blurb: m[4].trim(), category: cat ? cat.name : null });
    }
    const itemTags = countOccurrences(list, 'class="article-item"');
    if (items.length !== itemTags) {
        fail('index.html listing: ' + itemTags + ' article-item links but only ' + items.length +
             ' match the expected markup (href, navTo onclick, then an h3 and a plain-text p, with no tags inside either)');
    }

    if (items.length !== order.length) {
        fail('index.html listing: ' + items.length + ' articles listed but ARTICLE_ORDER has ' + order.length);
    }
    items.forEach(function (it, i) {
        if (it.slug !== order[i]) {
            fail('index.html listing: position ' + (i + 1) + ' is "' + it.slug + '" but ARTICLE_ORDER has "' + order[i] +
                 '" there. The listing and ARTICLE_ORDER must list the articles in the same order.');
        }
        if (it.onclickSlug !== it.slug) {
            fail('index.html listing: the link to /articles/' + it.slug + ' opens "' + it.onclickSlug + '" in its onclick');
        }
        if (!it.category) fail('index.html listing: "' + it.slug + '" comes before any category header');
        if (it.category !== meta[it.slug].section) {
            fail('index.html listing: "' + it.slug + '" is listed under "' + it.category + '" but its ARTICLE_META section is "' +
                 meta[it.slug].section + '"');
        }
        const title = byId[it.slug].title;
        if (Object.prototype.hasOwnProperty.call(LISTING_LABELS, it.slug)) {
            if (LISTING_LABELS[it.slug] === title) {
                fail('LISTING_LABELS: the entry for "' + it.slug + '" equals the article title, so it is not an exception. Remove it.');
            }
            if (it.label !== LISTING_LABELS[it.slug]) {
                fail('index.html listing: "' + it.slug + '" is labelled "' + it.label + '" but LISTING_LABELS says "' +
                     LISTING_LABELS[it.slug] + '"');
            }
        } else if (it.label !== title) {
            fail('index.html listing: "' + it.slug + '" is labelled "' + it.label + '" but its title in js/articles.js is "' +
                 title + '". Use the title, or list the label in LISTING_LABELS in scripts/pre-render.js.');
        }
        if (!it.blurb) fail('index.html listing: "' + it.slug + '" has an empty blurb');
    });
    Object.keys(LISTING_LABELS).forEach(function (slug) {
        if (order.indexOf(slug) === -1) fail('LISTING_LABELS: "' + slug + '" is not in ARTICLE_ORDER. Remove the stale entry.');
    });

    // The categories are the ARTICLE_META sections, in the order ARTICLE_ORDER
    // first reaches each, with every section contiguous.
    const sections = [];
    order.forEach(function (slug) {
        const s = meta[slug].section;
        if (sections[sections.length - 1] !== s) {
            if (sections.indexOf(s) !== -1) fail('ARTICLE_ORDER: the "' + s + '" articles are not contiguous, so the listing cannot group them');
            sections.push(s);
        }
    });
    const catNames = cats.map(function (c) { return c.name; });
    if (catNames.join(' | ') !== sections.join(' | ')) {
        fail('index.html listing: the categories are "' + catNames.join(' | ') + '" but the ARTICLE_META sections in ARTICLE_ORDER are "' +
             sections.join(' | ') + '"');
    }
    cats.forEach(function (c) {
        if (!c.desc) fail('index.html listing: the "' + c.name + '" category has an empty description');
    });
    return 'Articles listing passed: ' + items.length + ' articles in ARTICLE_ORDER order under ' + cats.length +
           ' categories matching their ARTICLE_META sections, every href equal to its navTo slug, ' +
           (items.length - Object.keys(LISTING_LABELS).length) + ' labels equal to the article title and ' +
           Object.keys(LISTING_LABELS).length + ' listed exceptions (' + Object.keys(LISTING_LABELS).join(', ') +
           '), every blurb and category description non-empty plain text.';
}

// ---- accidental-dependency guard ----
// Cyrilica has no package dependencies, and that is deliberate (CLAUDE.md,
// "Dependency and tool supply-chain safety"). This guard fails the build if a
// package file or node_modules appears anywhere in the repo, or if any script
// loads a module that is not a Node built-in, a relative file, or the one
// approved type-only import ("@netlify/edge-functions" in
// netlify/edge-functions/head-rewrite.ts). It is an ACCIDENTAL-DEPENDENCY
// GUARD, NOT A MALWARE SCANNER: it reads source text for module loading. It
// runs after Netlify's own install step, it cannot protect a machine where
// something was already installed, and the change that would weaken it could
// remove it, which is why CLAUDE.md requires any change to it to be the first
// item of the report that proposes it. It fails closed: a require or import
// it cannot classify fails the build.
//
// One directory is exempt besides .git: .netlify at the repo root, and only
// there. Netlify restores its own build cache into it before the build command
// runs (its Deno edge-function tooling, which carries a node_modules folder and
// .js files), so walking it would fail every Netlify build. Two safeguards
// cover the accidental-dependency bypasses that exemption would otherwise
// open: git must track no file under .netlify/ (checked with git ls-files,
// failing closed if git cannot answer), and no relative specifier may resolve
// into .netlify/ or through a node_modules path segment. They are protections
// against those identified bypasses, not a guarantee that nothing can ever
// read or run files in that cache.
const { builtinModules } = require('module');
const { execFileSync } = require('child_process');

const DEP_PACKAGE_FILES = ['package.json', 'npm-shrinkwrap.json', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'bun.lock'];
const DEP_SCAN_EXT = /\.(?:js|mjs|cjs|ts)$/;
const DEP_APPROVED_TYPE_IMPORT = { file: 'netlify/edge-functions/head-rewrite.ts', spec: '@netlify/edge-functions' };
// Netlify's build cache, restored before the build command. Root only.
const DEP_EXEMPT_ROOT_DIR = '.netlify';
// After these keywords a "/" starts a regular expression, not a division.
const DEP_REGEX_AFTER_ID = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
const DEP_EXPORT_DECLARATIONS = ['const', 'let', 'var', 'function', 'class', 'default', 'async', 'type', 'interface', 'enum', 'declare', 'abstract'];

function depWalk(dir, rel, out) {
    fs.readdirSync(dir, { withFileTypes: true }).forEach(function (e) {
        if (e.name === '.git') return;
        const r = rel ? rel + '/' + e.name : e.name;
        if (r === DEP_EXEMPT_ROOT_DIR && e.isDirectory()) return;
        if (e.isDirectory()) {
            if (e.name === 'node_modules') out.packageHits.push(r + '/');
            depWalk(path.join(dir, e.name), r, out);
        } else {
            if (DEP_PACKAGE_FILES.indexOf(e.name) !== -1) out.packageHits.push(r);
            if (DEP_SCAN_EXT.test(e.name)) out.files.push(r);
        }
    });
    return out;
}

// A small JavaScript/TypeScript lexer, enough to skip comments, strings,
// template text and regular expressions so that only code is classified. It
// throws on anything it cannot read (an unterminated string, comment, regex or
// template), and the guard turns that into a build failure.
function depLex(src) {
    const toks = [];
    let i = 0;
    let line = 1;
    const err = function (msg) { throw new Error('line ' + line + ': ' + msg); };
    function regexAllowed() {
        const p = toks.length ? toks[toks.length - 1] : null;
        if (!p) return true;
        if (p.t === 'punct') return p.v !== ')' && p.v !== ']';
        if (p.t === 'id') return DEP_REGEX_AFTER_ID.has(p.v);
        return false;
    }
    function code(stopAtBrace) {
        let depth = 0;
        while (i < src.length) {
            const c = src[i];
            if (c === '\n') { line++; i++; continue; }
            if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v' || c === '\u00a0' || c === '\ufeff') { i++; continue; }
            if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
            if (c === '/' && src[i + 1] === '*') {
                const end = src.indexOf('*/', i + 2);
                if (end === -1) err('unterminated block comment');
                line += (src.slice(i, end).match(/\n/g) || []).length;
                i = end + 2;
                continue;
            }
            if (c === '"' || c === "'") {
                const start = line;
                let j = i + 1;
                let v = '';
                while (j < src.length && src[j] !== c) {
                    if (src[j] === '\n') err('unterminated string');
                    if (src[j] === '\\') { v += src[j] + src[j + 1]; if (src[j + 1] === '\n') line++; j += 2; continue; }
                    v += src[j];
                    j++;
                }
                if (j >= src.length) err('unterminated string');
                toks.push({ t: 'str', v: v, line: start });
                i = j + 1;
                continue;
            }
            if (c === '`') { i++; template(); continue; }
            if (c === '/' && regexAllowed()) {
                let j = i + 1;
                let inClass = false;
                while (j < src.length) {
                    const d = src[j];
                    if (d === '\n') err('unterminated regular expression');
                    if (d === '\\') { j += 2; continue; }
                    if (d === '[') inClass = true;
                    else if (d === ']') inClass = false;
                    else if (d === '/' && !inClass) break;
                    j++;
                }
                if (j >= src.length) err('unterminated regular expression');
                j++;
                while (j < src.length && /[a-z]/i.test(src[j])) j++;
                toks.push({ t: 'regex', line: line });
                i = j;
                continue;
            }
            if (/[A-Za-z_$]/.test(c)) {
                let j = i + 1;
                while (j < src.length && /[\w$]/.test(src[j])) j++;
                toks.push({ t: 'id', v: src.slice(i, j), line: line });
                i = j;
                continue;
            }
            if (/[0-9]/.test(c)) {
                let j = i + 1;
                while (j < src.length && /[\w.]/.test(src[j])) j++;
                toks.push({ t: 'num', line: line });
                i = j;
                continue;
            }
            if (c === '=' && src[i + 1] === '>') { toks.push({ t: 'punct', v: '=>', line: line }); i += 2; continue; }
            if (c === '.' && src[i + 1] === '.' && src[i + 2] === '.') { toks.push({ t: 'punct', v: '...', line: line }); i += 3; continue; }
            if (c === '?' && src[i + 1] === '.' && !/[0-9]/.test(src[i + 2] || '')) { toks.push({ t: 'punct', v: '?.', line: line }); i += 2; continue; }
            if (stopAtBrace) {
                if (c === '{') depth++;
                else if (c === '}') { if (depth === 0) { i++; return; } depth--; }
            }
            if (c.charCodeAt(0) > 127) err('unexpected character outside a string or comment');
            toks.push({ t: 'punct', v: c, line: line });
            i++;
        }
        if (stopAtBrace) err('unterminated template expression');
    }
    function template() {
        while (i < src.length) {
            const c = src[i];
            if (c === '\\') { if (src[i + 1] === '\n') line++; i += 2; continue; }
            if (c === '\n') { line++; i++; continue; }
            if (c === '`') { i++; toks.push({ t: 'tpl', line: line }); return; }
            if (c === '$' && src[i + 1] === '{') { i += 2; code(true); continue; }
            i++;
        }
        err('unterminated template literal');
    }
    code(false);
    return toks;
}

function depIsBuiltin(s) {
    const bare = s.replace(/^node:/, '');
    return builtinModules.indexOf(s) !== -1 || builtinModules.indexOf(bare) !== -1 || builtinModules.indexOf('node:' + bare) !== -1;
}

// Every module load in one file, and every token the guard cannot classify.
function depClassify(file, src) {
    const loads = [];
    const problems = [];
    let toks;
    try { toks = depLex(src); } catch (e) { problems.push(file + ': cannot read the file as code (' + e.message + ')'); return { loads: loads, problems: problems }; }
    const at = function (k) { return toks[k] || {}; };
    const isP = function (k, v) { return at(k).t === 'punct' && at(k).v === v; };
    const isId = function (k, v) { return at(k).t === 'id' && (v === undefined || at(k).v === v); };
    const flag = function (k, msg) { problems.push(file + ':' + at(k).line + ': ' + msg); };
    const take = function (k, kind, typeOnly) { loads.push({ file: file, line: at(k).line, kind: kind, spec: at(k).v, typeOnly: !!typeOnly }); };
    for (let k = 0; k < toks.length; k++) {
        const tk = toks[k];
        if (tk.t !== 'id') continue;
        const afterDot = isP(k - 1, '.') || isP(k - 1, '?.');
        if (tk.v === 'createRequire') { flag(k, 'createRequire is not allowed'); continue; }
        if (tk.v === 'process' && isP(k + 1, '.') && isId(k + 2, 'binding')) { flag(k, 'process.binding is not allowed'); continue; }
        if (tk.v === 'require') {
            if (afterDot) { flag(k, isId(k - 2, 'module') ? 'module.require is not allowed' : 'a .require property access cannot be classified'); continue; }
            if (isP(k + 1, '(')) {
                if (at(k + 2).t === 'str' && isP(k + 3, ')')) take(k + 2, 'require');
                else flag(k, 'require( whose argument is not a single string literal');
                continue;
            }
            // require.main names the entry module; reading it loads nothing.
            if (isP(k + 1, '.') && isId(k + 2, 'main')) continue;
            flag(k, 'a require token that cannot be classified');
            continue;
        }
        if (tk.v === 'import') {
            if (afterDot) { flag(k, 'an .import property access cannot be classified'); continue; }
            if (isP(k + 1, '(')) {
                if (at(k + 2).t === 'str' && isP(k + 3, ')')) take(k + 2, 'import()');
                else flag(k, 'import( whose argument is not a single string literal');
                continue;
            }
            if (isP(k + 1, '.') && isId(k + 2, 'meta')) continue;   // import.meta loads nothing
            if (at(k + 1).t === 'str') { take(k + 1, 'import (side effect)'); continue; }
            const typeOnly = isId(k + 1, 'type');
            let j = k + 1;
            let found = false;
            while (j < toks.length) {
                const t = at(j);
                if (t.t === 'id' && t.v === 'from' && at(j + 1).t === 'str') { take(j + 1, typeOnly ? 'import type' : 'import', typeOnly); found = true; break; }
                if (t.t === 'id' || (t.t === 'punct' && ['*', '{', '}', ','].indexOf(t.v) !== -1)) { j++; continue; }
                break;
            }
            if (!found) flag(k, 'an import statement that cannot be classified');
            continue;
        }
        if (tk.v === 'export') {
            if (afterDot) { flag(k, 'an .export property access cannot be classified'); continue; }
            let j = k + 1;
            if (isId(j, 'type') && isP(j + 1, '{')) j++;
            if (isP(j, '*')) {
                j++;
                if (isId(j, 'as')) j += 2;
                if (isId(j, 'from') && at(j + 1).t === 'str') take(j + 1, 'export * from');
                else flag(k, 'an export * that cannot be classified');
                continue;
            }
            if (isP(j, '{')) {
                let ok = true;
                while (j < toks.length && !isP(j, '}')) {
                    if (!(at(j).t === 'id' || isP(j, '{') || isP(j, ','))) { ok = false; break; }
                    j++;
                }
                if (!ok || j >= toks.length) { flag(k, 'an export list that cannot be classified'); continue; }
                if (isId(j + 1, 'from')) {
                    if (at(j + 2).t === 'str') take(j + 2, 'export from');
                    else flag(k, 'an export from that cannot be classified');
                }
                continue;
            }
            if (isId(j) && DEP_EXPORT_DECLARATIONS.indexOf(at(j).v) !== -1) continue;
            flag(k, 'an export statement that cannot be classified');
            continue;
        }
    }
    loads.forEach(function (l) {
        const s = l.spec;
        if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^node:/.test(s)) problems.push(l.file + ':' + l.line + ': "' + s + '" is a URL specifier');
        else if (/^\.\.?\//.test(s)) {
            // A relative load must not reach into the exempt cache or into any
            // node_modules folder, which would bypass the checks above.
            const target = path.posix.normalize(path.posix.join(path.posix.dirname(l.file), s));
            if (target === DEP_EXEMPT_ROOT_DIR || target.indexOf(DEP_EXEMPT_ROOT_DIR + '/') === 0) {
                problems.push(l.file + ':' + l.line + ': "' + s + '" resolves into ' + DEP_EXEMPT_ROOT_DIR + '/, Netlify\'s build cache');
            } else if (target.split('/').indexOf('node_modules') !== -1) {
                problems.push(l.file + ':' + l.line + ': "' + s + '" resolves through a node_modules folder');
            }
        }
        else if (depIsBuiltin(s)) return;
        else if (s === DEP_APPROVED_TYPE_IMPORT.spec && l.file === DEP_APPROVED_TYPE_IMPORT.file && l.typeOnly) return;
        else problems.push(l.file + ':' + l.line + ': "' + s + '" is not a Node built-in, a relative file or the approved type-only import');
    });
    return { loads: loads, problems: problems };
}

function assertNoDependencies() {
    const guardNote = ' (accidental-dependency guard, not a malware scanner; see "Dependency and tool supply-chain safety" in CLAUDE.md)';
    // The walk skips the root .netlify directory, so nothing committed may hide there.
    let tracked;
    try {
        tracked = execFileSync('git', ['ls-files', '-z', '--', DEP_EXEMPT_ROOT_DIR], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
        fail('could not run git ls-files to confirm nothing under ' + DEP_EXEMPT_ROOT_DIR + '/ is tracked, so the guard fails closed (' +
             String(e.message).split('\n')[0] + ')' + guardNote);
    }
    const trackedFiles = tracked.split('\0').filter(Boolean);
    if (trackedFiles.length) {
        fail('git tracks files under ' + DEP_EXEMPT_ROOT_DIR + '/, which the guard skips as Netlify\'s build cache: ' + trackedFiles.join(', ') + guardNote);
    }
    const found = depWalk(ROOT, '', { files: [], packageHits: [] });
    if (found.packageHits.length) {
        fail('package files or node_modules found: ' + found.packageHits.join(', ') + '. Cyrilica has no package dependencies by design' + guardNote);
    }
    let loads = [];
    let problems = [];
    found.files.sort().forEach(function (f) {
        const r = depClassify(f, fs.readFileSync(path.join(ROOT, f), 'utf8'));
        loads = loads.concat(r.loads);
        problems = problems.concat(r.problems);
    });
    if (problems.length) fail('module loading the guard does not allow: ' + problems.join(' | ') + guardNote);
    console.log('Dependency guard passed: no package files or node_modules; ' + found.files.length + ' scripts scanned, ' + loads.length +
                ' module loads, all Node built-ins, relative files or the approved type-only import (an accidental-dependency guard, not a malware scanner).');
}

// ---- repository: local-only files are never committed ----
//
// Claude Code keeps each user's local settings in .claude/ and personal notes
// in CLAUDE.local.md, .mcp.json would add MCP servers to every session in the
// project, and .env and .env.* files hold one machine's environment values.
// None of them may be committed: the GitHub repository is public, and with
// publish = "." a committed file is deployed too. An ignore rule does not
// protect a file added with -f or tracked before the rule, so the build asks
// git which tracked paths match and fails on any. It reads git's index only
// and never opens a matched file, so an untracked local file in a working copy
// never fails a local build. Like the .netlify check in the dependency guard,
// it fails closed if git cannot answer. The pre-push gate in CLAUDE.md uses
// these same pathspecs: change both together.
const LOCAL_ONLY_PATHSPECS = [
    ':(glob)**/.claude/**',
    ':(glob)**/CLAUDE.local.md',
    ':(glob)**/.mcp.json',
    ':(glob)**/.env',
    ':(glob)**/.env.*'
];

function assertNoLocalOnlyFiles() {
    let tracked;
    try {
        tracked = execFileSync('git', ['ls-files', '-z', '--'].concat(LOCAL_ONLY_PATHSPECS), { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
        fail('could not run git ls-files to confirm no local-only file is tracked, so the check fails closed (' +
             String(e.message).split('\n')[0] + ')');
    }
    const files = tracked.split('\0').filter(Boolean);
    if (files.length) {
        fail('git tracks local-only files, which must never be committed (the repository is public and every committed file is deployed): ' +
             files.join(', ') + '. Remove each from the index with git rm --cached; .gitignore keeps them out after that.');
    }
    console.log('Local-only files passed: git tracks no file under .claude/ and no CLAUDE.local.md, .mcp.json, .env or .env.*, at any depth (' +
                LOCAL_ONLY_PATHSPECS.length + ' pathspecs, read from git\'s index; untracked local files are allowed and never opened).');
}

// ---- serving: security headers on every path ----
//
// _headers must carry a /* rule with exactly these three headers, and the
// /media/* caching rule must stay exactly as it is. Netlify applies every rule
// a path matches, so the two combine on /media/ files.
const SECURITY_HEADERS = [
    'X-Content-Type-Options: nosniff',
    'Referrer-Policy: strict-origin-when-cross-origin',
    'Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()'
];
const MEDIA_HEADERS = ['Cache-Control: public, max-age=31536000, immutable'];

// _headers as rules: { path, headers: [lines] }, in file order.
function readHeaderRules() {
    const headersPath = path.join(ROOT, '_headers');
    if (!fs.existsSync(headersPath)) fail('_headers does not exist; it must carry the /* security headers rule.');
    const rules = [];
    fs.readFileSync(headersPath, 'utf8').split(/\r?\n/).forEach(function (raw, n) {
        if (!raw.trim() || raw.trim().charAt(0) === '#') return;
        if (/^\S/.test(raw)) { rules.push({ path: raw.trim(), headers: [] }); return; }
        if (!rules.length) fail('_headers line ' + (n + 1) + ': an indented header line before any path.');
        rules[rules.length - 1].headers.push(raw.trim());
    });
    return rules;
}

function assertSecurityHeaders() {
    const rules = readHeaderRules();
    [['/*', SECURITY_HEADERS], ['/media/*', MEDIA_HEADERS]].forEach(function (want) {
        const found = rules.filter(function (r) { return r.path === want[0]; });
        if (found.length !== 1) fail('_headers: expected exactly one "' + want[0] + '" rule, found ' + found.length + '.');
        if (found[0].headers.join('\n') !== want[1].join('\n')) {
            fail('_headers: the "' + want[0] + '" rule must be exactly ' + JSON.stringify(want[1]) +
                 ', found ' + JSON.stringify(found[0].headers) + '.');
        }
    });
    console.log('Security headers passed: /* carries the ' + SECURITY_HEADERS.length + ' expected headers, /media/* unchanged.');
}

// ---- edge function: replacement values are inserted literally ----
//
// A string passed as the second argument of String.replace is a pattern, not
// text: $&, $1, $$, $` and $' in it are expanded, so an article title holding
// one would be garbled in the raw HTML. What a function returns is inserted
// as it is. So every .replace( and .replaceAll( call in the edge function must
// take a function as its second argument, () => value, and any use of either
// name this check cannot classify fails the build. It reads the file with the
// dependency guard's lexer, so comments and strings are never mistaken for code.
const EDGE_FUNCTION_FILE = 'netlify/edge-functions/head-rewrite.ts';

function assertReplaceCallbacks() {
    const file = EDGE_FUNCTION_FILE;
    let toks;
    try { toks = depLex(fs.readFileSync(path.join(ROOT, file), 'utf8')); } catch (e) { fail(file + ': cannot read the file as code (' + e.message + ')'); }
    const isP = function (k, v) { return !!toks[k] && toks[k].t === 'punct' && toks[k].v === v; };
    const isId = function (k, v) { return !!toks[k] && toks[k].t === 'id' && (v === undefined || toks[k].v === v); };
    // function ..., x => ..., (...) => ..., each optionally async.
    function startsFunction(k) {
        if (isId(k, 'async')) k++;
        if (isId(k, 'function')) return true;
        if (isId(k) && isP(k + 1, '=>')) return true;
        if (!isP(k, '(')) return false;
        let depth = 0;
        for (let j = k; j < toks.length; j++) {
            if (isP(j, '(')) depth++;
            else if (isP(j, ')') && --depth === 0) return isP(j + 1, '=>');
        }
        return false;
    }
    let calls = 0;
    for (let k = 0; k < toks.length; k++) {
        if (!isId(k, 'replace') && !isId(k, 'replaceAll')) continue;
        const where = file + ':' + toks[k].line + ': .' + toks[k].v;
        if (!(isP(k - 1, '.') || isP(k - 1, '?.')) || !isP(k + 1, '(')) fail(where + ' is not a method call this check can classify.');
        // Skip the first argument, up to the comma at this call's own depth.
        let j = k + 2;
        let depth = 0;
        for (; j < toks.length; j++) {
            if (toks[j].t !== 'punct') continue;
            const v = toks[j].v;
            if (v === '(' || v === '[' || v === '{') depth++;
            else if (v === ')' || v === ']' || v === '}') { if (depth === 0) break; depth--; }
            else if (v === ',' && depth === 0) break;
        }
        if (!isP(j, ',')) fail(where + ' has no second argument this check can find.');
        if (!startsFunction(j + 1)) {
            fail(where + ' takes a string or other value as its second argument. It must be a function, () => value, ' +
                 'so that $ patterns in the value are inserted literally instead of expanded.');
        }
        calls++;
    }
    if (!calls) fail(file + ': no .replace( calls found. The function rewrites the head with them, so the scan did not run as expected.');
    console.log('Edge function replace checks passed: ' + calls + ' .replace/.replaceAll calls in ' + file + ', every one with a function as its second argument.');
}

// ---- cursive: a generated stroke table is the generator's output ----
//
// CURSIVE_STROKES_RUSSIAN is never written by hand: scripts/cursive/build-strokes.js
// derives it from shapes.json, stroke-plans.json and stroke-frame.json, and
// validates every plan against evidence.json on the way. The table in
// js/article-scripts.js must be that output byte for byte, and the widget that
// draws it must carry the frame's viewBox and letter-group transform, so the
// geometry the generator checked is the geometry the browser draws.
function assertCursiveTableDerived(articlesSrc) {
    const strokeTable = require('./cursive/build-strokes.js');
    const scriptsSrc = fs.readFileSync(path.join(ROOT, 'js', 'article-scripts.js'), 'utf8');
    let inputs, check;
    try {
        inputs = strokeTable.loadInputs();
        check = strokeTable.checkTable(scriptsSrc, inputs);
    } catch (e) {
        if (e instanceof strokeTable.PlanError) fail('scripts/cursive/build-strokes.js: ' + e.message);
        throw e;
    }
    const name = inputs.frame.table;
    if (!check.ok) {
        fail('js/article-scripts.js: ' + name + ' is not the output of scripts/cursive/build-strokes.js ' +
             (check.found === null ? '(no single "var ' + name + ' = {" block)' : '(it differs; regenerate it with node scripts/cursive/build-strokes.js and paste it unchanged)'));
    }
    const widgets = CURSIVE_WIDGETS.filter(function (w) { return w.table === name; });
    if (widgets.length !== 1) fail('scripts/pre-render.js: CURSIVE_WIDGETS must list exactly one widget drawing ' + name + ', found ' + widgets.length);
    const w = widgets[0];
    const want = strokeTable.groupMarkup(inputs.frame);
    const svg = new RegExp('<svg\\b[^>]*\\sid="' + w.prefix + '-stage"[^>]*>').exec(articlesSrc);
    const vb = svg && /\sviewBox="([^"]*)"/.exec(svg[0]);
    if (!vb || vb[1] !== want.viewBox) {
        fail('js/articles.js: the ' + w.prefix + '-stage viewBox must be "' + want.viewBox + '" (scripts/cursive/stroke-frame.json), found ' + JSON.stringify(vb && vb[1]));
    }
    const g = new RegExp('<g id="' + w.prefix + '-letter-group" transform="([^"]*)"></g>').exec(articlesSrc);
    if (!g || g[1] !== want.transform) {
        fail('js/articles.js: the ' + w.prefix + '-letter-group transform must be "' + want.transform + '" (scripts/cursive/stroke-frame.json), found ' + JSON.stringify(g && g[1]));
    }
    console.log('Cursive table passed: ' + name + ' in js/article-scripts.js is the output of scripts/cursive/build-strokes.js byte for byte (' +
                Buffer.byteLength(check.expected) + ' bytes), and the ' + w.prefix + ' widget carries the frame\'s viewBox ' + want.viewBox + ' and transform ' + want.transform + '.');
}

// ---- downloads: the printable worksheets under /downloads/ ----
//
// downloads/ is a SITE folder of committed, versioned PDFs (the cursive
// worksheets, made by scripts/cursive/build-worksheets.js and copied in by a
// reviewed batch). Asserted while the folder exists: every file is a PDF with
// a -v<N> name and under the size cap; _headers caches /downloads/* immutably
// and keeps it out of search with X-Robots-Tag: noindex; the edge function
// never sees it (a PDF viewer asks for byte ranges, which a body-rewriting
// function cannot pass through); no _redirects rule answers first; and every
// link to a download in article content names a file that is there, by its
// versioned name, with the download attribute.
const DOWNLOADS_DIR = 'downloads';
const DOWNLOAD_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*-v[1-9][0-9]*\.pdf$/;
const DOWNLOAD_MAX_BYTES = 512 * 1024;
const DOWNLOAD_HEADERS = ['Cache-Control: public, max-age=31536000, immutable', 'X-Robots-Tag: noindex'];

function assertDownloads(articlesSrc, edgeSrc, redirectRules) {
    const dir = path.join(ROOT, DOWNLOADS_DIR);
    const links = [];
    const linkRe = /<a\b[^>]*\shref="(\/downloads\/[^"]*)"[^>]*>/g;
    let m;
    while ((m = linkRe.exec(articlesSrc)) !== null) links.push({ href: m[1], tag: m[0] });
    if (!fs.existsSync(dir)) {
        if (links.length) fail('js/articles.js links to ' + links[0].href + ' but there is no downloads/ folder');
        return;
    }
    const files = fs.readdirSync(dir).sort();
    if (!files.length) fail('downloads/ exists but is empty');
    let largest = 0;
    files.forEach(function (f) {
        const full = path.join(dir, f);
        const st = fs.statSync(full);
        if (!st.isFile()) fail('downloads/' + f + ' is not a file; downloads/ holds only versioned PDFs');
        if (!DOWNLOAD_NAME.test(f)) fail('downloads/' + f + ': expected a lowercase hyphenated name ending -v<N>.pdf, so a changed file ships under a new name');
        if (st.size > DOWNLOAD_MAX_BYTES) fail('downloads/' + f + ' is ' + st.size + ' bytes, over the ' + DOWNLOAD_MAX_BYTES + '-byte cap');
        const fd = fs.openSync(full, 'r');
        const head = Buffer.alloc(5);
        fs.readSync(fd, head, 0, 5, 0);
        fs.closeSync(fd);
        if (head.toString('latin1') !== '%PDF-') fail('downloads/' + f + ' does not start with %PDF-');
        largest = Math.max(largest, st.size);
    });
    const rule = readHeaderRules().filter(function (r) { return r.path === '/' + DOWNLOADS_DIR + '/*'; });
    if (rule.length !== 1) fail('_headers: expected exactly one "/' + DOWNLOADS_DIR + '/*" rule while downloads/ exists, found ' + rule.length);
    if (rule[0].headers.join('\n') !== DOWNLOAD_HEADERS.join('\n')) {
        fail('_headers: the "/' + DOWNLOADS_DIR + '/*" rule must be exactly ' + JSON.stringify(DOWNLOAD_HEADERS) + ', found ' + JSON.stringify(rule[0].headers));
    }
    if (parseExcludedPath(edgeSrc).indexOf('/' + DOWNLOADS_DIR + '/*') === -1) {
        fail('netlify/edge-functions/head-rewrite.ts: "/' + DOWNLOADS_DIR + '/*" must be in excludedPath; a PDF is fetched with byte ranges');
    }
    const clashing = redirectRules.filter(function (r) { return r.source === '/*' || r.source.indexOf('/' + DOWNLOADS_DIR + '/') === 0; });
    if (clashing.length) fail('_redirects: ' + clashing.map(function (r) { return r.source; }).join(', ') + ' would answer before a download');
    const linked = new Set();
    links.forEach(function (l) {
        const name = l.href.slice(DOWNLOADS_DIR.length + 2);
        if (!DOWNLOAD_NAME.test(name)) fail('js/articles.js: ' + l.href + ' is not a versioned PDF name');
        if (files.indexOf(name) === -1) fail('js/articles.js links to ' + l.href + ', which is not in downloads/');
        if (!/\sdownload(?=[\s>])/.test(l.tag)) fail('js/articles.js: the link to ' + l.href + ' must carry the download attribute');
        linked.add(name);
    });
    console.log('Downloads passed: ' + files.length + ' versioned PDFs in downloads/ (largest ' + largest + ' bytes, cap ' + DOWNLOAD_MAX_BYTES +
                '), ' + links.length + ' links in article content to ' + linked.size + ' of them, each present and carrying download; /' + DOWNLOADS_DIR +
                '/* is cached immutably with X-Robots-Tag noindex, excluded from the edge function, and no _redirects rule answers first.');
}

// ---- cursive stroke paths: they parse, and they stay inside the widget box ----
//
// CURSIVE_STROKES in js/article-scripts.js holds the paths the
// practice-writing-cyrillic widget animates. Nothing reads them until a visitor
// taps a letter, and the stage's overflow is hidden, so a malformed path or a
// letter drawn past the edge of the box would ship silently, clipped. This check
// reads the literal as text, never evaluating it, and accepts only the shape it
// has today. It takes the geometry the browser uses from the files that define
// it: the stage viewBox and the letter group's transform from the article markup
// in js/articles.js, and the stroke widths, caps and joins from css/styles.css.
// It checks geometry, not letterforms: a path that parses and fits can still be
// the wrong letter. The pen-tip and start dots (circles, not strokes) are not
// checked.
// One entry per cursive widget: the article its markup lives in, the id prefix
// of its markup and generated elements, and the name of its stroke table in
// js/article-scripts.js. A widget that is not listed here fails the build.
const CURSIVE_WIDGETS = [
    { article: 'practice-writing-cyrillic', prefix: 'cursive', table: 'CURSIVE_STROKES' },
    { article: 'russian-cursive', prefix: 'cursive-ru', table: 'CURSIVE_STROKES_RUSSIAN' },
];
// Stroke tables are named CURSIVE_STROKES or CURSIVE_STROKES_<NAME>, so an
// unregistered one can be found by its declaration.
const CURSIVE_TABLE_DECL = /^\s*(?:var|let|const)\s+(CURSIVE_STROKES\w*)\s*=/gm;
const CURSIVE_SECTION = '\n// ==================== CURSIVE STROKE ORDER ====================\n';
const CURSIVE_CLOSE = '\n};\n';
// buildGroup's class choice, which ties an entry's optional flag to a CSS rule.
const CURSIVE_CLASS_LINE = "class: stroke.optional ? 'cursive-stroke cursive-stroke--opt' : 'cursive-stroke',";
const CURSIVE_PATH_ARGS = { M: 2, L: 2, C: 6, Z: 0 };
const CURSIVE_NUMBER = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/;
// SVG's own whitespace: space, tab, LF, FF and CR. JS \s and trim() also match
// NBSP and other Unicode spaces, which the browser's path and transform parsers
// reject, so the check must not accept them either.
const SVG_WS = '[ \\t\\n\\f\\r]';

function svgTrim(s) {
    return s.replace(new RegExp('^' + SVG_WS + '+|' + SVG_WS + '+$', 'g'), '');
}

// A comma-or-whitespace separated list, as in path arguments, transform
// arguments and viewBox. Any other character stays in a token and fails as a number.
function svgSplit(s) {
    const t = svgTrim(s);
    return t ? t.split(new RegExp(SVG_WS + '*,' + SVG_WS + '*|' + SVG_WS + '+')) : [];
}

function cursiveEntries(src, name) {
    const file = 'js/article-scripts.js';
    const opener = '\nvar ' + name + ' = {\n';
    if (countOccurrences(src, opener) !== 1) fail(file + ': expected "var ' + name + ' = {" exactly once, on its own line');
    const bodyStart = src.indexOf(opener) + opener.length;
    const end = src.indexOf(CURSIVE_CLOSE, bodyStart);
    if (end === -1) fail(file + ': could not find the closing "};" of ' + name);
    const lines = src.slice(bodyStart, end).split('\n');
    const entries = [];
    let open = null;
    lines.forEach(function (line, i) {
        const where = file + ' ' + name + ' line ' + (i + 1) + ': ';
        let m;
        if (/^ {4}\/\/( |$)/.test(line)) return;
        if ((m = /^ {4}'([^'\\])': \[$/.exec(line))) {
            if (open) fail(where + 'entry \'' + m[1] + '\' opens before \'' + open.letter + '\' closes');
            if (entries.some(function (e) { return e.letter === m[1]; })) fail(where + 'duplicate entry \'' + m[1] + '\'');
            open = { letter: m[1], strokes: [], commas: [] };
            return;
        }
        if ((m = /^ {8}\{ d: '([^'\\]*)',\s*optional: (true|false),\s*label: (null|'[^'\\]*') \}(,?)$/.exec(line))) {
            if (!open) fail(where + 'a stroke outside any entry');
            open.strokes.push({ d: m[1], optional: m[2] === 'true', label: m[3] });
            open.commas.push(m[4] === ',');
            return;
        }
        if ((m = /^ {4}\](,?)$/.exec(line))) {
            if (!open) fail(where + 'a closing bracket outside any entry');
            if (!open.strokes.length) fail(where + 'entry \'' + open.letter + '\' has no strokes');
            open.commas.forEach(function (c, k) {
                if (c !== (k < open.commas.length - 1)) fail(where + 'entry \'' + open.letter + '\' stroke ' + k + (c ? ' has a trailing comma' : ' is missing its comma'));
            });
            open.comma = m[1] === ',';
            entries.push(open);
            open = null;
            return;
        }
        fail(where + 'not a comment, entry, stroke or closing line in the expected shape: ' + JSON.stringify(line));
    });
    if (open) fail(file + ': ' + name + ' entry \'' + open.letter + '\' never closes');
    if (!entries.length) fail(file + ': ' + name + ' has no entries');
    entries.forEach(function (e, k) {
        if (e.comma !== (k < entries.length - 1)) fail(file + ': ' + name + ' entry \'' + e.letter + '\'' + (e.comma ? ' has a trailing comma' : ' is missing its comma'));
    });
    return entries;
}

// Absolute M, C, L and Z only, each with exactly its own argument count (no
// implicit repeats), starting with M. Returns [{ cmd, args }].
function parseCursivePath(d, where) {
    const head = new RegExp('^' + SVG_WS + '*').exec(d)[0].length;
    if (head === d.length) fail(where + ': empty path');
    if (!/[A-Za-z]/.test(d.charAt(head))) fail(where + ': the path must start with a command, found ' + JSON.stringify(d.slice(head, head + 10)));
    const re = /([A-Za-z])([^A-Za-z]*)/g;
    const out = [];
    let m;
    re.lastIndex = head;
    while ((m = re.exec(d))) {
        const cmd = m[1];
        const label = where + ' command ' + out.length + ' (' + cmd + ')';
        if (!Object.prototype.hasOwnProperty.call(CURSIVE_PATH_ARGS, cmd)) {
            fail(label + ': only absolute M, C, L and Z are allowed');
        }
        const raw = svgTrim(m[2]);
        const args = svgSplit(raw);
        args.forEach(function (a) {
            if (!CURSIVE_NUMBER.test(a)) fail(label + ': ' + JSON.stringify(a) + ' is not a number');
        });
        if (args.length !== CURSIVE_PATH_ARGS[cmd]) {
            fail(label + ': takes ' + CURSIVE_PATH_ARGS[cmd] + ' numbers, found ' + args.length + ' (' + JSON.stringify(raw) + ')');
        }
        out.push({ cmd: cmd, args: args.map(Number) });
    }
    if (out[0].cmd !== 'M') fail(where + ': the path must start with M, found ' + out[0].cmd);
    return out;
}

// SVG transform list to one matrix [a, b, c, d, e, f], applied to a point as
// (a x + c y + e, b x + d y + f). The list composes left to right, so the
// rightmost function acts on the point first.
function parseSvgTransform(s, where) {
    const re = new RegExp(SVG_WS + '*(translate|scale|skewX|skewY)' + SVG_WS + '*\\(([^()]*)\\)' + SVG_WS + '*,?', 'y');
    let m;
    let at = 0;
    let mat = [1, 0, 0, 1, 0, 0];
    const mul = function (p, q) {
        return [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3],
                p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]];
    };
    while (at < s.length) {
        re.lastIndex = at;
        if (!(m = re.exec(s))) fail(where + ': cannot read the transform at ' + JSON.stringify(s.slice(at)) + ' (translate, scale, skewX and skewY are supported)');
        at = re.lastIndex;
        const n = svgSplit(m[2]);
        if (!n.every(function (v) { return CURSIVE_NUMBER.test(v); })) fail(where + ': non-numeric arguments in ' + m[0].trim());
        const v = n.map(Number);
        const rad = function (deg) { return deg * Math.PI / 180; };
        let f;
        if (m[1] === 'translate' && (v.length === 1 || v.length === 2)) f = [1, 0, 0, 1, v[0], v.length === 2 ? v[1] : 0];
        else if (m[1] === 'scale' && (v.length === 1 || v.length === 2)) f = [v[0], 0, 0, v.length === 2 ? v[1] : v[0], 0, 0];
        else if (m[1] === 'skewX' && v.length === 1) f = [1, 0, Math.tan(rad(v[0])), 1, 0, 0];
        else if (m[1] === 'skewY' && v.length === 1) f = [1, Math.tan(rad(v[0])), 0, 1, 0, 0];
        else fail(where + ': wrong number of arguments in ' + m[0].trim());
        mat = mul(mat, f);
    }
    return mat;
}

// The exact range of one coordinate of a cubic Bezier over t in [0, 1]: its
// endpoints plus the roots of the derivative that fall inside (0, 1).
function cubicRange(p0, p1, p2, p3) {
    const a = -p0 + 3 * p1 - 3 * p2 + p3;
    const b = 2 * (p0 - 2 * p1 + p2);
    const c = p1 - p0;
    const ts = [];
    if (Math.abs(a) < 1e-12) {
        if (Math.abs(b) > 1e-12) ts.push(-c / b);
    } else {
        const disc = b * b - 4 * a * c;
        if (disc >= 0) ts.push((-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a));
    }
    let lo = Math.min(p0, p3);
    let hi = Math.max(p0, p3);
    ts.forEach(function (t) {
        if (!(t > 0 && t < 1)) return;
        const u = 1 - t;
        const v = u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
    });
    return [lo, hi];
}

// CSS rules as { sel, body, at }, innermost blocks only, comments removed.
function cssRules(css) {
    const src = css.replace(/\/\*[\s\S]*?\*\//g, function (c) { return c.replace(/[^\n]/g, ' '); });
    const out = [];
    const re = /([^{}]*)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(src))) out.push({ sel: m[1].trim(), body: m[2], at: m.index + m[1].length });
    return out;
}

function cssDecl(body, prop) {
    const found = body.split(';').map(function (d) { return d.trim(); }).filter(function (d) {
        return d.slice(0, d.indexOf(':')).trim() === prop;
    });
    return found.map(function (d) { return d.slice(d.indexOf(':') + 1).trim(); });
}

function assertCursiveStrokes(articles) {
    const scriptsSrc = fs.readFileSync(path.join(ROOT, 'js', 'article-scripts.js'), 'utf8');
    const articlesSrc = fs.readFileSync(path.join(ROOT, 'js', 'articles.js'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(ROOT, 'css', 'styles.css'), 'utf8');
    if (countOccurrences(scriptsSrc, CURSIVE_CLASS_LINE) !== 1) {
        fail('js/article-scripts.js: buildGroup must choose the stroke class with exactly this line, once: ' + CURSIVE_CLASS_LINE);
    }

    // ---- the registry: every widget, stage, factory call and stroke table is listed ----
    const prefixes = CURSIVE_WIDGETS.map(function (w) { return w.prefix; });
    const tableNames = CURSIVE_WIDGETS.map(function (w) { return w.table; });
    prefixes.forEach(function (p, i) { if (prefixes.indexOf(p) !== i) fail('scripts/pre-render.js CURSIVE_WIDGETS: prefix "' + p + '" is listed twice'); });
    tableNames.forEach(function (t, i) { if (tableNames.indexOf(t) !== i) fail('scripts/pre-render.js CURSIVE_WIDGETS: table ' + t + ' is listed twice'); });
    const declared = [];
    let decl;
    CURSIVE_TABLE_DECL.lastIndex = 0;
    while ((decl = CURSIVE_TABLE_DECL.exec(scriptsSrc))) declared.push(decl[1]);
    declared.forEach(function (t) {
        if (tableNames.indexOf(t) === -1) fail('js/article-scripts.js: stroke table ' + t + ' is not in CURSIVE_WIDGETS in scripts/pre-render.js');
    });
    tableNames.forEach(function (t) {
        const n = declared.filter(function (d) { return d === t; }).length;
        if (n !== 1) fail('js/article-scripts.js: expected one declaration of ' + t + ', found ' + n);
    });
    const calls = countOccurrences(scriptsSrc, 'initCursiveWidget(') - countOccurrences(scriptsSrc, 'function initCursiveWidget(');
    if (countOccurrences(scriptsSrc, 'function initCursiveWidget(') !== 1) fail('js/article-scripts.js: expected one definition of initCursiveWidget');
    CURSIVE_WIDGETS.forEach(function (w) {
        const call = "initCursiveWidget('" + w.prefix + "', " + w.table + ',';
        const n = countOccurrences(scriptsSrc, call);
        if (n !== 1) fail('js/article-scripts.js: expected ' + call + ' exactly once, found ' + n);
    });
    if (calls !== CURSIVE_WIDGETS.length) {
        fail('js/article-scripts.js: ' + calls + ' initCursiveWidget calls, but CURSIVE_WIDGETS lists ' + CURSIVE_WIDGETS.length + ' widget' + (CURSIVE_WIDGETS.length === 1 ? '' : 's'));
    }
    const stageTags = (articlesSrc.match(/<svg\b[^>]*>/g) || []).filter(function (tag) {
        const cls = /\sclass="([^"]*)"/.exec(tag);
        return cls && cls[1].split(/\s+/).indexOf('cursive-stage') !== -1;
    });
    if (stageTags.length !== CURSIVE_WIDGETS.length) {
        fail('js/articles.js: ' + stageTags.length + ' cursive stage svg' + (stageTags.length === 1 ? '' : 's') + ', but CURSIVE_WIDGETS lists ' + CURSIVE_WIDGETS.length + ' widget' + (CURSIVE_WIDGETS.length === 1 ? '' : 's'));
    }

    // ---- script may not move a letter group (a text check, so it has limits) ----
    // Outside the cursive section, nothing may name a letter group. Inside it, no
    // transform, standalone translate/rotate/scale, wholesale style write or
    // viewBox write may appear. Indirection (a helper defined elsewhere, or a
    // selector that never names letter-group) is not detected.
    if (countOccurrences(scriptsSrc, CURSIVE_SECTION) !== 1) fail('js/article-scripts.js: expected the CURSIVE STROKE ORDER section header exactly once');
    const sectionAt = scriptsSrc.indexOf(CURSIVE_SECTION);
    const section = scriptsSrc.slice(sectionAt);
    const before = scriptsSrc.slice(0, sectionAt);
    if (before.indexOf('letter-group') !== -1) fail('js/article-scripts.js: "letter-group" appears outside the CURSIVE STROKE ORDER section; only the widget may reach the group');
    ['transform', '.style.translate', '.style.rotate', '.style.scale', '.style =', '.style=', 'cssText', "setAttribute('style'", 'setAttribute("style"',
     '.style[', 'setProperty(', 'setAttributeNS(', "setAttribute('viewBox'", 'setAttribute("viewBox"'].forEach(function (needle) {
        if (section.indexOf(needle) !== -1) {
            fail('js/article-scripts.js: the CURSIVE STROKE ORDER section contains "' + needle + '"; the letter group\'s geometry and the stage box must come only from the markup, which the box check reads');
        }
    });

    // ---- stroke widths, caps and joins, from the CSS (shared by every widget) ----
    // The optional class must come after the base rule, since a stroke carrying
    // both takes the later width.
    const rules = cssRules(cssSrc);
    const base = rules.filter(function (r) { return r.sel === '.cursive-stroke'; });
    const opt = rules.filter(function (r) { return r.sel === '.cursive-stroke--opt'; });
    if (base.length !== 1 || opt.length !== 1) {
        fail('css/styles.css: expected one .cursive-stroke rule and one .cursive-stroke--opt rule, found ' + base.length + ' and ' + opt.length);
    }
    if (opt[0].at < base[0].at) fail('css/styles.css: .cursive-stroke--opt must come after .cursive-stroke, or optional strokes take the base width');
    const width = function (r) {
        const w = cssDecl(r.body, 'stroke-width');
        const m = w.length === 1 ? /^(\d+(?:\.\d+)?)(?:px)?$/.exec(w[0]) : null;
        if (!m) fail('css/styles.css: cannot read one stroke-width from ' + r.sel + ' (found ' + JSON.stringify(w) + ')');
        return Number(m[1]);
    };
    const widths = { base: width(base[0]), opt: width(opt[0]) };
    ['stroke-linecap', 'stroke-linejoin'].forEach(function (p) {
        const v = cssDecl(base[0].body, p);
        if (v.length !== 1 || v[0] !== 'round') fail('css/styles.css: .cursive-stroke must set ' + p + ': round, which the margin below assumes (found ' + JSON.stringify(v) + ')');
    });
    // Every rule naming a cursive stroke, stage or group, or one of a widget's
    // generated ids, the two read above included, may set none of the
    // properties below beyond what was read. translate, scale and rotate are the
    // standalone transform properties; a CSS d property would replace the path itself.
    const namesWidget = new RegExp('cursive-(?:stroke|stage|letter-group)|#(?:' + prefixes.join('|') + ')-(?:path|dot|stage|letter-group)');
    rules.forEach(function (r) {
        if (!namesWidget.test(r.sel)) return;
        const read = r === base[0] ? ['stroke-width', 'stroke-linecap', 'stroke-linejoin'] : r === opt[0] ? ['stroke-width'] : [];
        ['stroke-width', 'stroke-linecap', 'stroke-linejoin', 'transform', 'translate', 'scale', 'rotate', 'vector-effect', 'd'].forEach(function (p) {
            if (read.indexOf(p) !== -1) return;
            if (cssDecl(r.body, p).length) fail('css/styles.css: "' + r.sel + '" sets ' + p + ', which this check does not model');
        });
    });

    // ---- per widget ----
    let pickerButtons = 0;
    CURSIVE_WIDGETS.forEach(function (w) {
        const article = articles.filter(function (a) { return a.id === w.article; });
        if (article.length !== 1) fail('scripts/pre-render.js CURSIVE_WIDGETS: article "' + w.article + '" not found');
        const html = article[0].content;
        const stageId = 'id="' + w.prefix + '-stage"';
        if (countOccurrences(articlesSrc, stageId) !== 1 || countOccurrences(html, stageId) !== 1) {
            fail('js/articles.js: expected ' + stageId + ' exactly once, inside the ' + w.article + ' article (found ' + countOccurrences(html, stageId) +
                 ' there, ' + countOccurrences(articlesSrc, stageId) + ' in the file)');
        }
        const entries = cursiveEntries(scriptsSrc, w.table);

        // The picker's letters and the entries are the same set. The picker is
        // read from its own <div> to its first closing </div>, which must hold no other div.
        const pickerOpen = new RegExp('<div\\b[^>]*\\sid="' + w.prefix + '-picker"[^>]*>', 'g');
        const pm = html.match(pickerOpen) || [];
        if (pm.length !== 1) fail('js/articles.js: expected one <div id="' + w.prefix + '-picker"> in ' + w.article + ', found ' + pm.length);
        const pickerStart = html.indexOf(pm[0]) + pm[0].length;
        const pickerEnd = html.indexOf('</div>', pickerStart);
        const picker = html.slice(pickerStart, pickerEnd);
        if (pickerEnd === -1 || /<div\b/.test(picker)) fail('js/articles.js: the ' + w.prefix + '-picker div must close before any nested div');
        const buttons = [];
        (picker.match(/<button\b[^>]*>/g) || []).forEach(function (tag) {
            const cls = /\sclass="([^"]*)"/.exec(tag);
            if (!cls || cls[1].split(/\s+/).indexOf('cursive-letter-btn') === -1) return;
            const letter = /\sdata-letter="([^"]*)"/.exec(tag);
            if (!letter) fail('js/articles.js: a .cursive-letter-btn has no data-letter: ' + tag);
            if (buttons.indexOf(letter[1]) !== -1) fail('js/articles.js: two .cursive-letter-btn buttons in ' + w.prefix + '-picker offer \'' + letter[1] + '\'');
            buttons.push(letter[1]);
        });
        if (!buttons.length) fail('js/articles.js: found no .cursive-letter-btn buttons in ' + w.prefix + '-picker');
        pickerButtons += buttons.length;
        const keys = entries.map(function (e) { return e.letter; });
        buttons.forEach(function (b) { if (keys.indexOf(b) === -1) fail('js/articles.js: the picker offers \'' + b + '\', which has no ' + w.table + ' entry'); });
        keys.forEach(function (k) { if (buttons.indexOf(k) === -1) fail('js/article-scripts.js: ' + w.table + ' entry \'' + k + '\' has no .cursive-letter-btn in the picker'); });

        // The stage: only guide lines and one empty letter group whose only
        // attributes are id and transform, in that order. No wrapper, no style.
        const svgOpen = new RegExp('<svg\\b[^>]*\\s' + stageId + '[^>]*>');
        const svgTag = svgOpen.exec(html);
        if (!svgTag) fail('js/articles.js: cannot read the <svg ' + stageId + '> tag');
        const vbAttr = /\sviewBox="([^"]*)"/.exec(svgTag[0]);
        if (!vbAttr) fail('js/articles.js: <svg ' + stageId + '> has no viewBox');
        const vb = svgSplit(vbAttr[1]);
        if (vb.length !== 4 || !vb.every(function (v) { return CURSIVE_NUMBER.test(v); }) || !(Number(vb[2]) > 0 && Number(vb[3]) > 0)) {
            fail('js/articles.js: cannot read the ' + w.prefix + '-stage viewBox ' + JSON.stringify(vbAttr[1]));
        }
        const box = { left: Number(vb[0]), top: Number(vb[1]), right: Number(vb[0]) + Number(vb[2]), bottom: Number(vb[1]) + Number(vb[3]) };
        const innerStart = svgTag.index + svgTag[0].length;
        const innerEnd = html.indexOf('</svg>', innerStart);
        if (innerEnd === -1) fail('js/articles.js: <svg ' + stageId + '> is never closed');
        const inner = html.slice(innerStart, innerEnd);
        const groupRe = new RegExp('<g id="' + w.prefix + '-letter-group" transform="([^"]*)"></g>', 'g');
        const groups = inner.match(groupRe) || [];
        if (groups.length !== 1) {
            fail('js/articles.js: the ' + w.prefix + '-stage svg must hold exactly one <g id="' + w.prefix + '-letter-group" transform="..."></g>, ' +
                 'empty and with only those two attributes, found ' + groups.length);
        }
        const tfAttr = /transform="([^"]*)"/.exec(groups[0]);
        const rest = inner.replace(groupRe, '').replace(/<line class="cursive-guide"[^<>]*\/>/g, '');
        if (rest.trim() !== '') {
            fail('js/articles.js: the ' + w.prefix + '-stage svg may hold only <line class="cursive-guide" .../> elements and the bare letter group; ' +
                 'found ' + JSON.stringify(rest.trim().slice(0, 80)));
        }
        const mat = parseSvgTransform(tfAttr[1], 'js/articles.js ' + w.prefix + '-letter-group transform');

        // Round caps and joins put the ink within half the stroke width of the
        // path, before the transform. The transform maps that disc to an ellipse
        // whose reach along x is h * sqrt(a^2 + c^2) and along y h * sqrt(b^2 + d^2);
        // the larger of the two is used on both axes.
        const stretch = Math.max(Math.hypot(mat[0], mat[2]), Math.hypot(mat[1], mat[3]));
        const margins = { base: widths.base / 2 * stretch, opt: widths.opt / 2 * stretch };
        const tx = function (x, y) { return [mat[0] * x + mat[2] * y + mat[4], mat[1] * x + mat[3] * y + mat[5]]; };
        const problems = [];
        const tightest = {};
        let strokeCount = 0;
        let segmentCount = 0;
        entries.forEach(function (e) {
            e.strokes.forEach(function (s, si) {
                const where = w.table + ' \'' + e.letter + '\' stroke ' + si;
                const cmds = parseCursivePath(s.d, where);
                const margin = s.optional ? margins.opt : margins.base;
                const ext = { left: [Infinity, -1], right: [-Infinity, -1], top: [Infinity, -1], bottom: [-Infinity, -1] };
                const note = function (lo, hi, axis, k) {
                    if (axis === 'x') {
                        if (lo < ext.left[0]) ext.left = [lo, k];
                        if (hi > ext.right[0]) ext.right = [hi, k];
                    } else {
                        if (lo < ext.top[0]) ext.top = [lo, k];
                        if (hi > ext.bottom[0]) ext.bottom = [hi, k];
                    }
                };
                let cur = null;
                let start = null;
                cmds.forEach(function (c, k) {
                    if (c.cmd === 'M') {
                        cur = tx(c.args[0], c.args[1]);
                        start = cur;
                        note(cur[0], cur[0], 'x', k);
                        note(cur[1], cur[1], 'y', k);
                    } else if (c.cmd === 'L' || c.cmd === 'Z') {
                        const p = c.cmd === 'L' ? tx(c.args[0], c.args[1]) : start;
                        note(Math.min(cur[0], p[0]), Math.max(cur[0], p[0]), 'x', k);
                        note(Math.min(cur[1], p[1]), Math.max(cur[1], p[1]), 'y', k);
                        cur = p;
                    } else {
                        const p1 = tx(c.args[0], c.args[1]);
                        const p2 = tx(c.args[2], c.args[3]);
                        const p3 = tx(c.args[4], c.args[5]);
                        const rx = cubicRange(cur[0], p1[0], p2[0], p3[0]);
                        const ry = cubicRange(cur[1], p1[1], p2[1], p3[1]);
                        note(rx[0], rx[1], 'x', k);
                        note(ry[0], ry[1], 'y', k);
                        cur = p3;
                    }
                    segmentCount++;
                });
                strokeCount++;
                [['left', 'x', -1], ['right', 'x', 1], ['top', 'y', -1], ['bottom', 'y', 1]].forEach(function (side) {
                    const curve = ext[side[0]][0];
                    const ink = curve + side[2] * margin;
                    const clearance = side[2] * (box[side[0]] - ink);
                    if (!tightest[side[0]] || clearance < tightest[side[0]].clearance) tightest[side[0]] = { clearance: clearance, letter: e.letter };
                    if (clearance < 0) {
                        problems.push(where + ' (command ' + ext[side[0]][1] + '): ink reaches ' + side[1] + ' ' + ink.toFixed(2) +
                                      ' (path ' + curve.toFixed(2) + (side[2] < 0 ? ' - ' : ' + ') + margin.toFixed(3) + ' margin), past the viewBox ' +
                                      side[0] + ' edge ' + side[1] + ' ' + box[side[0]] + ' by ' + (-clearance).toFixed(2));
                    }
                });
            });
        });
        if (problems.length) fail('cursive strokes outside the widget box (the stage clips at its viewBox):\n  ' + problems.join('\n  '));
        console.log('Cursive strokes passed: ' + w.article + ' (prefix ' + w.prefix + ', table ' + w.table + '): ' + keys.length + ' entries (' + keys.join(' ') +
                    ') match the ' + buttons.length + ' picker buttons; ' + strokeCount + ' strokes, ' + segmentCount + ' commands, absolute M/C/L/Z only; viewBox ' +
                    vbAttr[1] + ', group transform ' + tfAttr[1] + ', stroke widths ' + widths.base + ' and ' + widths.opt +
                    ' (optional) with round caps and joins, margins ' + margins.base.toFixed(3) + ' and ' + margins.opt.toFixed(3) + ' (half width x ' +
                    stretch.toFixed(4) + '); every stroke inside the box, tightest ' +
                    ['left', 'right', 'top', 'bottom'].map(function (s) { return s + ' ' + tightest[s].clearance.toFixed(2) + ' (' + tightest[s].letter + ')'; }).join(', ') + '.');
    });
    const allButtons = (articlesSrc.match(/<button\b[^>]*>/g) || []).filter(function (tag) {
        const cls = /\sclass="([^"]*)"/.exec(tag);
        return cls && cls[1].split(/\s+/).indexOf('cursive-letter-btn') !== -1;
    }).length;
    if (allButtons !== pickerButtons) fail('js/articles.js: ' + allButtons + ' .cursive-letter-btn buttons, but only ' + pickerButtons + ' sit inside a registered widget picker');
    console.log('Cursive registry passed: ' + CURSIVE_WIDGETS.length + ' widget' + (CURSIVE_WIDGETS.length === 1 ? '' : 's') + ' (' + prefixes.join(', ') + '), ' +
                stageTags.length + ' stage svg' + (stageTags.length === 1 ? '' : 's') + ', ' + calls + ' initCursiveWidget call' + (calls === 1 ? '' : 's') + ', ' +
                declared.length + ' stroke table' + (declared.length === 1 ? '' : 's') + ' (' + declared.join(', ') + '), all listed; each stage holds only guide lines ' +
                'and one bare letter group; no transform, translate, rotate, scale, style or viewBox write in the cursive section, and no letter-group reference outside it.');
}

// The cursive data in scripts/cursive/ (never served): shapes.json (layer 1,
// S1's shapes) and evidence.json (layer 2, what S2 shows) must parse, each hold
// exactly the 63 written forms, and agree on the set. The 63-form
// school-handwriting reference omits written capitals of Ъ, Ы and Ь, so those
// three appear only as lowercase.
const CURSIVE_FORMS = 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЭЮЯ' + 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя';

function assertCursiveData() {
    const expected = CURSIVE_FORMS.split('');
    const read = function (name) {
        const file = path.join('scripts', 'cursive', name);
        let data;
        try {
            data = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
        } catch (e) {
            fail(file + ' does not parse: ' + e.message);
        }
        if (!data || !Array.isArray(data.forms)) fail(file + ' has no "forms" array');
        const chars = data.forms.map(function (f) { return f && f.char; });
        const dupes = chars.filter(function (c, i) { return chars.indexOf(c) !== i; });
        if (dupes.length) fail(file + ': duplicate form(s) ' + dupes.join(' '));
        const extra = chars.filter(function (c) { return expected.indexOf(c) === -1; });
        if (extra.length) {
            const caps = extra.filter(function (c) { return 'ЪЫЬ'.indexOf(c) !== -1; });
            fail(file + ': unexpected form(s) ' + extra.join(' ') + (caps.length ? ' (the 63-form school-handwriting reference omits written capitals of Ъ, Ы and Ь)' : ''));
        }
        return chars;
    };
    const shapes = read('shapes.json');
    const evidence = read('evidence.json');
    const onlyShapes = shapes.filter(function (c) { return evidence.indexOf(c) === -1; });
    const onlyEvidence = evidence.filter(function (c) { return shapes.indexOf(c) === -1; });
    if (onlyShapes.length || onlyEvidence.length) {
        fail('scripts/cursive/shapes.json and evidence.json disagree: only in shapes.json: ' + (onlyShapes.join(' ') || 'none') +
             '; only in evidence.json: ' + (onlyEvidence.join(' ') || 'none'));
    }
    const missing = expected.filter(function (c) { return shapes.indexOf(c) === -1; });
    if (missing.length) fail('scripts/cursive/shapes.json and evidence.json: missing form(s) ' + missing.join(' '));
    console.log('Cursive data passed: scripts/cursive/shapes.json and evidence.json parse and hold the same ' + expected.length +
                ' forms (30 capitals, 33 lowercase; the 63-form school-handwriting reference omits written capitals of Ъ, Ы and Ь).');
}

function main() {
    assertNoDependencies();
    assertNoLocalOnlyFiles();
    assertSecurityHeaders();
    assertReplaceCallbacks();
    assertStandaloneOptions();
    const template = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    let scriptContractChecked = assertScriptContract(template, 'index.html');
    const articlesSrc = fs.readFileSync(path.join(ROOT, 'js', 'articles.js'), 'utf8');
    const coreSrc = fs.readFileSync(path.join(ROOT, 'js', 'core.js'), 'utf8');
    const headsSrc = fs.readFileSync(path.join(ROOT, 'netlify', 'lib', 'article-heads.ts'), 'utf8');
    // Read once here: both the internal-link assertion (before anything is
    // written) and the routing checks (after) need it.
    const redirectsSrc = fs.readFileSync(path.join(ROOT, '_redirects'), 'utf8');
    const notFoundSrc = fs.readFileSync(path.join(ROOT, '404.html'), 'utf8');
    const edgeSrc = fs.readFileSync(path.join(ROOT, 'netlify', 'edge-functions', 'head-rewrite.ts'), 'utf8');
    const redirectRules = redirectsSrc.split('\n')
        .map(function (l) { return l.trim(); })
        .filter(function (l) { return l && l.charAt(0) !== '#'; })
        .map(function (l) {
            const f = l.split(/\s+/);
            const raw = f[2] || '';
            return { source: f[0], target: f[1] || '', status: raw.replace('!', ''), forced: raw.indexOf('!') !== -1 };
        });

    // ---- data: shared head artifact (same file the edge function imports) ----
    const headsMatch = headsSrc.match(/=\s(\{[\s\S]*\});\n\nexport default/);
    if (!headsMatch) fail('could not extract the object literal from article-heads.ts');
    const HEADS = JSON.parse(headsMatch[1]);

    // ---- data: articles ----
    const objRe = /id: '([^']+)',\s*\n\s*title: '((?:[^'\\]|\\.)*)',\s*\n\s*relatedArticles: \[([^\]]*)\],\s*\n\s*content: `([\s\S]*?)`/g;
    const articles = [];
    let m;
    while ((m = objRe.exec(articlesSrc)) !== null) {
        articles.push({
            id: m[1],
            title: m[2].replace(/\\(.)/g, '$1'),
            relatedArticles: m[3].split(',').map(function (s) { return s.trim().replace(/^'|'$/g, ''); }).filter(Boolean),
            content: m[4],
        });
    }
    if (articles.length !== Object.keys(HEADS).length) {
        fail('parsed ' + articles.length + ' articles but article-heads.ts has ' + Object.keys(HEADS).length + ' entries');
    }
    assertCursiveStrokes(articles);
    assertCursiveData();
    assertCursiveTableDerived(articlesSrc);
    assertDownloads(articlesSrc, edgeSrc, redirectRules);
    assertAdsTxt(redirectRules, edgeSrc);

    // ---- data: shared page-head artifact for the SPA routes (same file the edge function imports) ----
    // PAGE_META in core.js is the source of truth; the artifact must equal it,
    // decoded, or the raw HTML and the rendered head would disagree.
    const pageHeadsSrc = fs.readFileSync(path.join(ROOT, 'netlify', 'lib', 'page-heads.ts'), 'utf8');
    const pageHeadsMatch = pageHeadsSrc.match(/=\s(\{[\s\S]*\});\n\nexport default/);
    if (!pageHeadsMatch) fail('could not extract the object literal from page-heads.ts');
    const PAGE_HEADS = JSON.parse(pageHeadsMatch[1]);
    let pageMeta;
    try {
        pageMeta = parsePageMeta(coreSrc);
    } catch (e) {
        fail('PAGE_META in js/core.js: ' + e.message);
    }
    const pageMetaPaths = pageMeta.routes.map(function (r) { return r.path; }).sort();
    const pageHeadPaths = Object.keys(PAGE_HEADS).sort();
    if (pageMetaPaths.join(' ') !== pageHeadPaths.join(' ')) {
        fail('page-heads.ts routes (' + pageHeadPaths.join(' ') + ') do not match PAGE_META (' + pageMetaPaths.join(' ') +
             '). Regenerate page-heads.ts.');
    }
    pageMeta.routes.forEach(function (r) {
        const h = PAGE_HEADS[r.path];
        if (decodeHeads(h.title) !== r.title) fail(r.path + ': page-heads.ts title does not match PAGE_META. Regenerate page-heads.ts.');
        if (decodeHeads(h.description) !== r.desc) fail(r.path + ': page-heads.ts description does not match PAGE_META. Regenerate page-heads.ts.');
    });
    const byId = {};
    articles.forEach(function (a) { byId[a.id] = a; });

    // ---- data: ARTICLE_META and ARTICLE_ORDER from core.js ----
    const metaMatch = coreSrc.match(/const ARTICLE_META = \{[\s\S]*?\n\};/);
    const orderMatch = coreSrc.match(/const ARTICLE_ORDER = \[[\s\S]*?\n\];/);
    if (!metaMatch || !orderMatch) fail('could not extract ARTICLE_META or ARTICLE_ORDER from core.js');
    const ARTICLE_META = eval('(' + metaMatch[0].replace('const ARTICLE_META = ', '').replace(/;$/, '') + ')');
    const ARTICLE_ORDER = eval('(' + orderMatch[0].replace('const ARTICLE_ORDER = ', '').replace(/;$/, '') + ')');
    if (ARTICLE_ORDER.length !== articles.length) {
        fail('ARTICLE_ORDER has ' + ARTICLE_ORDER.length + ' slugs but ' + articles.length + ' articles were parsed');
    }

    // ---- data: VALID_PAGES from core.js ----
    // Used by the internal-link assertion below and by the routing checks at the
    // end. core.js stays the one source of truth for the route list.
    const validMatch = coreSrc.match(/const VALID_PAGES = \[([^\]]*)\]/);
    if (!validMatch) fail('could not read VALID_PAGES from js/core.js');
    const validPages = validMatch[1].split(',')
        .map(function (x) { return x.trim().replace(/^'|'$/g, ''); })
        .filter(Boolean);
    // Every route needs a head entry, or the edge function would serve it the
    // homepage's head; and every head entry must be a route.
    const pageMetaKeys = ['home'].concat(pageMeta.routes.map(function (r) { return r.key; })).sort();
    if (pageMetaKeys.join(' ') !== validPages.slice().sort().join(' ')) {
        fail('PAGE_META keys (' + pageMetaKeys.join(' ') + ') do not match VALID_PAGES (' + validPages.slice().sort().join(' ') + ') in js/core.js');
    }
    console.log('Page heads passed: ' + pageMeta.routes.length + ' SPA routes in page-heads.ts match PAGE_META in js/core.js (' +
                pageHeadPaths.join(', ') + '), and PAGE_META keys match VALID_PAGES.');

    // ---- chart parity: the 33 letter cards are static HTML, not built by JS ----
    // js/articles.js carries the cards so they reach the served document; the
    // client script only enhances them. Nothing else checks that the markup and
    // CYRILLIC_DATA still describe the same alphabet, so assert it here and fail
    // the build loudly rather than shipping a chart with a letter missing.
    const RUSSIAN_LETTERS = 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ'.split('');
    // ---- the Russian keyboard script: its table, its analytics and what it may never do ----
    const keyboardScript = assertKeyboardScript(RUSSIAN_LETTERS);
    const dataMatch = coreSrc.match(/const CYRILLIC_DATA = \{[\s\S]*?\n\};/);
    if (!dataMatch) fail('could not extract CYRILLIC_DATA from core.js');
    const CYRILLIC_DATA = eval('(' + dataMatch[0].replace('const CYRILLIC_DATA = ', '').replace(/;$/, '') + ')');
    // Letter -> { group, roman }, for the localised quiz checks further down.
    const LETTER_INFO = Object.create(null);
    Object.keys(CYRILLIC_DATA).forEach(function (groupKey) {
        Object.keys(CYRILLIC_DATA[groupKey].chars).forEach(function (ch) {
            LETTER_INFO[ch] = { group: groupKey, roman: CYRILLIC_DATA[groupKey].chars[ch].roman };
        });
    });
    // The English quiz strings, read from source the same way, so a localised
    // page's strings are checked against the keys and placeholders core.js
    // actually renders rather than against a copy kept here.
    const stringsMatch = coreSrc.match(/const QUIZ_STRINGS_EN = \{[\s\S]*?\n\};/);
    if (!stringsMatch) fail('could not extract QUIZ_STRINGS_EN from core.js');
    const QUIZ_STRINGS_EN = eval('(' + stringsMatch[0].replace('const QUIZ_STRINGS_EN = ', '').replace(/;$/, '') + ')');
    // The answers every page accepts on top of its own (the curly quotes phones
    // type for Ъ and Ь), read from core.js the same way: core.js is their one
    // home, and every answer table below is checked with them included.
    const variantsMatch = coreSrc.match(/const ANSWER_VARIANTS = \{[\s\S]*?\n\};/);
    if (!variantsMatch) fail('could not extract ANSWER_VARIANTS from core.js');
    const ANSWER_VARIANTS = eval('(' + variantsMatch[0].replace('const ANSWER_VARIANTS = ', '').replace(/;$/, '') + ')');
    Object.keys(ANSWER_VARIANTS).forEach(function (ch) {
        if (!LETTER_INFO[ch]) fail('core.js: ANSWER_VARIANTS has "' + ch + '", which is not a CYRILLIC_DATA letter');
        if (!Array.isArray(ANSWER_VARIANTS[ch]) || !ANSWER_VARIANTS[ch].length) fail('core.js: ANSWER_VARIANTS["' + ch + '"] must be a non-empty array');
    });
    const variantsOf = function (ch) { return Object.prototype.hasOwnProperty.call(ANSWER_VARIANTS, ch) ? ANSWER_VARIANTS[ch] : []; };

    // One answer table, letter -> every accepted value, checked against what
    // core.js does: acceptedAnswers is the display value, the page's extras and
    // ANSWER_VARIANTS, lowercased, compared after trim and toLowerCase.
    function assertAnswerTable(label, acceptedOf) {
        // Every value: non-empty, trimmed and lowercase, because the input is
        // trimmed and lowercased before the comparison and anything else could
        // never be typed.
        RUSSIAN_LETTERS.forEach(function (ch) {
            const vals = acceptedOf[ch];
            vals.forEach(function (v) {
                if (typeof v !== 'string' || v === '' || v !== v.trim() || v !== v.toLowerCase()) {
                    fail(label + ': value ' + JSON.stringify(v) + ' for ' + ch + ' must be a non-empty, trimmed, lowercase string');
                }
            });
            if (new Set(vals).size !== vals.length) fail(label + ': ' + ch + ' lists the same answer twice: ' + JSON.stringify(vals));
        });
        // No accepted value may belong to two letters, or a learner is marked
        // right for typing a different letter's sound. The one exemption is the
        // pair English already has: Ы and Й are both "y".
        const owner = Object.create(null);
        RUSSIAN_LETTERS.forEach(function (ch) {
            acceptedOf[ch].forEach(function (v) {
                if (owner[v] && owner[v] !== ch) {
                    const pair = [owner[v], ch].sort().join('');
                    const exempt = v === 'y' && pair === ['Ы', 'Й'].sort().join('');
                    if (!exempt) fail(label + ': "' + v + '" is accepted for both ' + owner[v] + ' and ' + ch);
                } else {
                    owner[v] = ch;
                }
            });
        });
        // No accepted value may be a proper prefix of another accepted value for
        // the same letter: with Auto-Submit on, the shorter one would submit
        // before the learner finished typing the longer one.
        RUSSIAN_LETTERS.forEach(function (ch) {
            acceptedOf[ch].forEach(function (a) {
                acceptedOf[ch].forEach(function (b) {
                    if (a !== b && b.indexOf(a) === 0) {
                        fail(label + ': for ' + ch + ', "' + a + '" is a prefix of "' + b + '"; Auto-Submit would fire before "' + b + '" is finished');
                    }
                });
            });
        });
    }
    // The English quiz's own table: the CYRILLIC_DATA roman plus the variants.
    const englishAccepted = Object.create(null);
    RUSSIAN_LETTERS.forEach(function (ch) { englishAccepted[ch] = [LETTER_INFO[ch].roman].concat(variantsOf(ch)); });
    assertAnswerTable('index.html (English answers)', englishAccepted);
    const audioLetters = new Set();
    Object.keys(CYRILLIC_DATA).forEach(function (groupKey) {
        Object.keys(CYRILLIC_DATA[groupKey].chars).forEach(function (ch) { audioLetters.add(ch); });
    });

    // Letter names and IPA shown on each card. Source: Wikipedia "Russian alphabet",
    // Letters table, Name column; where it offers two respellings the first is used,
    // and a respelling appears only where the source gives one. О's IPA comes from
    // Wikipedia "O (Cyrillic)" ("In Russian and Serbo-Croatian, it represents the
    // sound /o/"), because the Letters table's own IPA for О is a Cyrillic о typo.
    const LETTER_NAMES = [
        { letter: 'А', name: 'а (ah)', ipa: 'a' },
        { letter: 'Е', name: 'е', ipa: 'je' },
        { letter: 'Ё', name: 'ё', ipa: 'jo' },
        { letter: 'И', name: 'и (ee)', ipa: 'i' },
        { letter: 'О', name: 'о', ipa: 'o' },
        { letter: 'У', name: 'у (oo)', ipa: 'u' },
        { letter: 'Ы', name: 'ы', ipa: 'ɨ' },
        { letter: 'Э', name: 'э (e)', ipa: 'ɛ' },
        { letter: 'Ю', name: 'ю (ew)', ipa: 'ju' },
        { letter: 'Я', name: 'я', ipa: 'ja' },
        { letter: 'Б', name: 'бэ (be)', ipa: 'bɛ' },
        { letter: 'В', name: 'вэ (ve)', ipa: 'vɛ' },
        { letter: 'Г', name: 'гэ (ghe)', ipa: 'ɡɛ' },
        { letter: 'Д', name: 'дэ (de)', ipa: 'dɛ' },
        { letter: 'Ж', name: 'жэ', ipa: 'ʐɛ' },
        { letter: 'З', name: 'зэ (ze)', ipa: 'zɛ' },
        { letter: 'Й', name: 'и краткое', ipa: 'ˈi ˈkratkəjə' },
        { letter: 'К', name: 'ка', ipa: 'ka' },
        { letter: 'Л', name: 'эль', ipa: 'ɛlʲ' },
        { letter: 'М', name: 'эм (em)', ipa: 'ɛm' },
        { letter: 'Н', name: 'эн (en)', ipa: 'ɛn' },
        { letter: 'П', name: 'пэ (pe)', ipa: 'pɛ' },
        { letter: 'Р', name: 'эр (err)', ipa: 'ɛr' },
        { letter: 'С', name: 'эс (es)', ipa: 'ɛs' },
        { letter: 'Т', name: 'тэ (te)', ipa: 'tɛ' },
        { letter: 'Ф', name: 'эф (ef)', ipa: 'ɛf' },
        { letter: 'Х', name: 'ха', ipa: 'xa' },
        { letter: 'Ц', name: 'цэ (tse)', ipa: 'tsɛ' },
        { letter: 'Ч', name: 'че', ipa: 'tɕe' },
        { letter: 'Ш', name: 'ша', ipa: 'ʂa' },
        { letter: 'Щ', name: 'ща', ipa: 'ɕːa' },
        { letter: 'Ъ', name: 'твёрдый знак', ipa: 'ˈtvʲɵrdɨj znak' },
        { letter: 'Ь', name: 'мягкий знак', ipa: 'ˈmʲæxʲkʲɪj znak' },
    ];

    const chart = byId['russian-alphabet-chart'];
    if (!chart) fail('russian-alphabet-chart article not found; the static chart assertion cannot run');
    const cardLetters = [];
    const cardRe = /<button[^>]*class="letter-card[^"]*"[^>]*data-letter="([^"]+)"[^>]*>/g;
    let cardMatch;
    while ((cardMatch = cardRe.exec(chart.content)) !== null) cardLetters.push(cardMatch[1]);

    if (cardLetters.length !== 33) {
        fail('russian-alphabet-chart: expected 33 .letter-card elements in the article HTML, found ' + cardLetters.length);
    }
    const seen = new Set();
    const dupes = cardLetters.filter(function (ch) {
        if (seen.has(ch)) return true;
        seen.add(ch);
        return false;
    });
    if (dupes.length) fail('russian-alphabet-chart: duplicate data-letter values: ' + dupes.join(' '));
    const missing = RUSSIAN_LETTERS.filter(function (ch) { return !seen.has(ch); });
    const extra = [...seen].filter(function (ch) { return RUSSIAN_LETTERS.indexOf(ch) === -1; });
    if (missing.length) fail('russian-alphabet-chart: letters missing from the chart: ' + missing.join(' '));
    if (extra.length) fail('russian-alphabet-chart: letters in the chart that are not Russian: ' + extra.join(' '));
    const noAudio = cardLetters.filter(function (ch) { return !audioLetters.has(ch); });
    if (noAudio.length) fail('russian-alphabet-chart: card letters absent from CYRILLIC_DATA (no audio): ' + noAudio.join(' '));
    // The cards are in standard alphabetical order, RUSSIAN_LETTERS's order. The
    // filters only hide cards and the print chart reads them in document order,
    // so every view keeps it.
    if (cardLetters.join('') !== RUSSIAN_LETTERS.join('')) {
        fail('russian-alphabet-chart: the cards must be in standard alphabetical order (' + RUSSIAN_LETTERS.join(' ') +
             '), found ' + cardLetters.join(' '));
    }
    console.log('Chart order passed: the 33 russian-alphabet-chart cards are in standard alphabetical order, ' +
                RUSSIAN_LETTERS[0] + ' to ' + RUSSIAN_LETTERS[32] + ', in document order.');

    // Every card carries exactly one name line and one IPA line, with the expected text.
    const nameById = {};
    LETTER_NAMES.forEach(function (entry) { nameById[entry.letter] = entry; });
    if (LETTER_NAMES.length !== 33) fail('LETTER_NAMES has ' + LETTER_NAMES.length + ' entries, expected 33');
    const chartCardRe = /<button[^>]*class="letter-card[^"]*"[^>]*data-letter="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g;
    let chartCard;
    let checkedNames = 0;
    while ((chartCard = chartCardRe.exec(chart.content)) !== null) {
        const letter = chartCard[1];
        const html = chartCard[2];
        const want = nameById[letter];
        if (!want) fail('russian-alphabet-chart: no expected name for card ' + letter);
        // letter-name carries a translation guard (checked below with the other
        // article letter tools), so the line may have more classes and attributes.
        function lineText(cls) {
            const m = html.match(new RegExp('<div class="' + cls + '(?: [^"]*)?"[^>]*>([^<]*)</div>'));
            return m ? m[1] : null;
        }
        const linesOf = function (cls) { return (html.match(new RegExp('class="' + cls + '[ "]', 'g')) || []).length; };
        if (linesOf('letter-name') !== 1) {
            fail('russian-alphabet-chart: ' + letter + ' does not have exactly one letter-name line');
        }
        if (linesOf('letter-ipa') !== 1) {
            fail('russian-alphabet-chart: ' + letter + ' does not have exactly one letter-ipa line');
        }
        if (lineText('letter-name') !== want.name) {
            fail('russian-alphabet-chart: ' + letter + ' name is "' + lineText('letter-name') + '", expected "' + want.name + '"');
        }
        if (lineText('letter-ipa') !== '/' + want.ipa + '/') {
            fail('russian-alphabet-chart: ' + letter + ' IPA is "' + lineText('letter-ipa') + '", expected "/' + want.ipa + '/"');
        }
        checkedNames += 1;
    }
    if (checkedNames !== 33) fail('russian-alphabet-chart: checked ' + checkedNames + ' cards for names, expected 33');

    // ---- copy tiles: the cyrillic-copy-paste grids are static HTML too ----
    // Same rule as the chart above. The expected sets live here because the build
    // is their only consumer: the markup is what ships, and these lists are the
    // guard that it still says what we intend. COPY_SPECIAL, COPY_ACCENT_VOWELS
    // and COPY_PREREFORM are not derivable from CYRILLIC_DATA. Ё is deliberately
    // absent from the accented vowels: it is always stressed, so a stress-marked
    // Ё would contradict the letter-yo-story article.
    const COMBINING_ACUTE = '\u0301';
    const COPY_SPECIAL = ['Ё', 'ё', 'Ъ', 'ъ', 'Ь', 'ь', 'Ы', 'ы', 'Э', 'э', 'Ю', 'ю', 'Я', 'я'];
    const COPY_ACCENT_UPPER = ['А', 'Е', 'И', 'О', 'У', 'Ы', 'Э', 'Ю', 'Я'];
    const COPY_ACCENT_LOWER = ['а', 'е', 'и', 'о', 'у', 'ы', 'э', 'ю', 'я'];
    const COPY_PREREFORM = ['Ѣ', 'ѣ', 'Ѳ', 'ѳ', 'І', 'і', 'Ѵ', 'ѵ'];

    const copyPaste = byId['cyrillic-copy-paste'];
    if (!copyPaste) fail('cyrillic-copy-paste article not found; the copy tile assertion cannot run');

    const upperAll = [];
    const lowerAll = [];
    Object.keys(CYRILLIC_DATA).forEach(function (groupKey) {
        const chars = CYRILLIC_DATA[groupKey].chars;
        Object.keys(chars).forEach(function (ch) {
            upperAll.push(chars[ch].upper);
            lowerAll.push(chars[ch].lower);
        });
    });
    function sortedUnique(arr) {
        return [...new Set(arr)].sort();
    }
    const notSpecial = function (ch) { return COPY_SPECIAL.indexOf(ch) === -1; };

    const expectedTiles = {
        'uppercase-container': sortedUnique(upperAll).filter(notSpecial),
        'lowercase-container': sortedUnique(lowerAll).filter(notSpecial),
        'special-container': COPY_SPECIAL,
        'accented-upper-container': COPY_ACCENT_UPPER.map(function (ch) { return ch + COMBINING_ACUTE; }),
        'accented-lower-container': COPY_ACCENT_LOWER.map(function (ch) { return ch + COMBINING_ACUTE; }),
        'prereform-container': COPY_PREREFORM,
    };

    Object.keys(expectedTiles).forEach(function (containerId) {
        const expected = expectedTiles[containerId];
        const open = '<div id="' + containerId + '" class="copy-grid">';
        const at = copyPaste.content.indexOf(open);
        if (at === -1) fail('cyrillic-copy-paste: container "' + containerId + '" not found in the article HTML');
        const closeAt = copyPaste.content.indexOf('</div>', at);
        if (closeAt === -1) fail('cyrillic-copy-paste: container "' + containerId + '" is not closed');
        const inner = copyPaste.content.slice(at + open.length, closeAt);

        const chars = [];
        const tileRe = /<button[^>]*class="copy-char-btn"[^>]*data-char="([^"]+)"[^>]*>/g;
        let tile;
        while ((tile = tileRe.exec(inner)) !== null) chars.push(tile[1]);

        if (chars.length !== expected.length) {
            fail('cyrillic-copy-paste: ' + containerId + ' has ' + chars.length +
                 ' character tiles, expected ' + expected.length);
        }
        const dupes = chars.filter(function (ch, i) { return chars.indexOf(ch) !== i; });
        if (dupes.length) fail('cyrillic-copy-paste: ' + containerId + ' has duplicate tiles: ' + dupes.join(' '));
        const wrong = chars.filter(function (ch, i) { return ch !== expected[i]; });
        if (wrong.length) {
            fail('cyrillic-copy-paste: ' + containerId + ' tiles do not match the expected set.' +
                 ' Expected: ' + expected.join(' ') + ' | found: ' + chars.join(' '));
        }
        const spaces = countOccurrences(inner, 'class="copy-char-btn copy-space-tile"');
        if (spaces !== 1) {
            fail('cyrillic-copy-paste: ' + containerId + ' has ' + spaces + ' space tiles, expected exactly 1');
        }
    });

    // ---- lookalike strip: static cards in backwards-r-myth ----
    // Same rule as the chart and the copy tiles. The explainer text is asserted
    // too, not just the letters: a count-only check would let the visible
    // "like R . says ya" drift away from the letter it describes.
    const LOOKALIKES = [
        { letter: 'Я', looks: 'R', says: 'ya', hint: 'yard' },
        { letter: 'И', looks: 'N', says: 'ee', hint: 'see' },
        { letter: 'Д', looks: 'A', says: 'd', hint: 'dog' },
        { letter: 'Ш', looks: 'W', says: 'sh', hint: 'shop' },
        { letter: 'Ц', looks: 'U', says: 'ts', hint: 'cats' },
        { letter: 'Г', looks: 'r', says: 'g', hint: 'go' },
        { letter: 'Ф', looks: 'O', says: 'f', hint: 'fox' },
        { letter: 'Ё', looks: 'E', says: 'yo', hint: 'yolk' },
    ];

    const backwardsR = byId['backwards-r-myth'];
    if (!backwardsR) fail('backwards-r-myth article not found; the lookalike assertion cannot run');
    const stripOpen = '<div class="false-friends-grid lookalike-strip" id="lookalike-strip">';
    const stripAt = backwardsR.content.indexOf(stripOpen);
    if (stripAt === -1) fail('backwards-r-myth: the lookalike strip container was not found');
    const stripInner = backwardsR.content.slice(stripAt + stripOpen.length);

    const lookalikeRe = /<div class="ff-card lookalike-card" data-letter="([^"]+)">([\s\S]*?)<\/div>\s*<\/div>/g;
    const lookalikeCards = [];
    const cards = lookalikeCards;
    let lookalikeMatch;
    while ((lookalikeMatch = lookalikeRe.exec(stripInner)) !== null && cards.length <= LOOKALIKES.length) {
        cards.push({ letter: lookalikeMatch[1], html: lookalikeMatch[2] });
    }

    if (cards.length !== LOOKALIKES.length) {
        fail('backwards-r-myth: expected ' + LOOKALIKES.length + ' lookalike cards, found ' + cards.length);
    }
    const seenLetters = new Set();
    cards.forEach(function (card) {
        if (seenLetters.has(card.letter)) fail('backwards-r-myth: duplicate lookalike card for ' + card.letter);
        seenLetters.add(card.letter);
    });
    LOOKALIKES.forEach(function (want, i) {
        const card = cards[i];
        if (card.letter !== want.letter) {
            fail('backwards-r-myth: lookalike card ' + (i + 1) + ' is "' + card.letter + '", expected "' + want.letter + '"');
        }
        if (!audioLetters.has(want.letter)) {
            fail('backwards-r-myth: lookalike letter ' + want.letter + ' is absent from CYRILLIC_DATA (no audio)');
        }
        function textOf(cls) {
            const m = card.html.match(new RegExp('<span class="' + cls + '">([^<]*)</span>'));
            return m ? m[1] : null;
        }
        if (textOf('ff-wrong') !== want.looks) {
            fail('backwards-r-myth: ' + want.letter + ' says it looks like "' + textOf('ff-wrong') + '", expected "' + want.looks + '"');
        }
        if (textOf('ff-right') !== want.says) {
            fail('backwards-r-myth: ' + want.letter + ' says it sounds like "' + textOf('ff-right') + '", expected "' + want.says + '"');
        }
        if (textOf('lookalike-hint') !== ' (' + want.hint + ')') {
            fail('backwards-r-myth: ' + want.letter + ' hint is "' + textOf('lookalike-hint') + '", expected " (' + want.hint + ')"');
        }
        if (countOccurrences(card.html, 'lookalike-listen') !== 1) {
            fail('backwards-r-myth: ' + want.letter + ' does not have exactly one listen button');
        }
        if (countOccurrences(card.html, 'lookalike-copy') !== 1) {
            fail('backwards-r-myth: ' + want.letter + ' does not have exactly one copy button');
        }
    });

    // ---- article letter tools: translation guards ----
    // A page translator rewrites a lone letter or romanization as if it were a
    // word: "И" becomes "Y", "В в" becomes "B en", the sound "g" becomes "gramo".
    // Each letter tool below is guarded the way the quiz is, translate="no" plus
    // the notranslate class, with lang for the letter's language. Guarding is
    // driven by this class list, never by the presence of Cyrillic: explanatory
    // prose, headings and inline examples are deliberately unguarded, and nothing
    // here asks for them to be. The counts are pinned per article, so the set
    // cannot silently shrink or spread, and a new letter tool must use one of
    // these classes (or be added here).
    // Whole element (rule 1): the element holds only letters, a romanization or a
    // letter name, and never takes in a neighbouring space or punctuation.
    const ARTICLE_GUARDS = [
        { cls: 'letter-chars', lang: 'ru', counts: { 'russian-alphabet-chart': 33 } },
        { cls: 'letter-name', lang: 'ru', counts: { 'russian-alphabet-chart': 33 } },
        // Romanizations, and the two English labels "hard sign" and "soft sign",
        // which stay English under translation by decision. Not Russian, so no lang.
        { cls: 'letter-sound', lang: null, counts: { 'russian-alphabet-chart': 33 } },
        { cls: 'big-letter', lang: 'row', counts: { 'cyrillic-letters-not-in-russian': 33 } },
        { cls: 'ff-letter', lang: 'ru', counts: { 'false-friends': 6, 'backwards-r-myth': 8 } },
        { cls: 'cursive-letter-btn', lang: 'ru', counts: { 'practice-writing-cyrillic': 6, 'russian-cursive': 10 } },
        // The glyph inside each copy tile; the tile and its "Copied!" stay translatable.
        { cls: 'copy-glyph', lang: 'ru', counts: { 'cyrillic-copy-paste': 92 } },
    ];
    // big-letter takes the language of the article row the letter sits in, not a
    // guess per character: І is uk in the Ukrainian table and be in the
    // Belarusian one. Cheat-sheet rows that name several languages take the first
    // one named. С́ and З́ are Montenegrin (cnr).
    const BIG_LETTER_LANGS = [
        ['Ґ ґ', 'uk'], ['Є є', 'uk'], ['І і', 'uk'], ['Ї ї', 'uk'],
        ['Ў ў', 'be'], ['І і', 'be'],
        ['Ј ј', 'sr'], ['Љ љ', 'sr'], ['Њ њ', 'sr'], ['Ђ ђ', 'sr'], ['Ћ ћ', 'sr'], ['Џ џ', 'sr'],
        ['Ѕ ѕ', 'mk'], ['Ѓ ѓ', 'mk'], ['Ќ ќ', 'mk'],
        ['С́ с́', 'cnr'], ['З́ з́', 'cnr'],
        ['Ґ', 'uk'], ['Є', 'uk'], ['І', 'uk'], ['Ї', 'uk'], ['Ў', 'be'],
        ['Ј', 'sr'], ['Љ', 'sr'], ['Њ', 'sr'], ['Ђ', 'sr'], ['Ћ', 'sr'], ['Џ', 'sr'],
        ['Ѕ', 'mk'], ['Ѓ', 'mk'], ['Ќ', 'mk'], ['С́', 'cnr'], ['З́', 'cnr'],
    ];
    // Partial wraps (rule 2): an element that mixes Russian with an English gloss.
    // Only the Russian (and, in ff-example, its romanization) is guarded, F2
    // style: the space and punctuation after a guarded token sit inside its span,
    // because a translator drops what sits just outside one. The gloss stays
    // translatable.
    const PARTIAL_WRAPS = [
        { cls: 'letter-example', article: 'russian-alphabet-chart', count: 33,
          re: /^<span lang="ru" translate="no" class="notranslate">[\u0400-\u04FF]+ <\/span>\([^()<\u0400-\u04FF]+\)$/ },
        { cls: 'ff-example', article: 'false-friends', count: 6,
          re: /^<span lang="ru" translate="no" class="notranslate">[\u0400-\u04FF]+, <\/span><span translate="no" class="notranslate">[A-Za-z]+ <\/span>\([^()<\u0400-\u04FF]+\)$/ },
    ];
    const tagScan = /<([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
    const langOf = function (tag) { const m = /\slang="([^"]*)"/.exec(tag); return m ? m[1] : null; };
    let articleGuardsChecked = 0;
    const guardCounts = {};
    const bigLetters = [];
    ARTICLE_GUARDS.forEach(function (g) {
        let total = 0;
        articles.forEach(function (a) {
            const found = [];
            let t;
            tagScan.lastIndex = 0;
            while ((t = tagScan.exec(a.content)) !== null) {
                const cls = /\sclass="([^"]*)"/.exec(t[0]);
                if (!cls || cls[1].split(/\s+/).indexOf(g.cls) === -1) continue;
                const rest = a.content.slice(tagScan.lastIndex);
                const text = rest.slice(0, rest.indexOf('<'));
                found.push({ tag: t[0], text: text, closes: rest.slice(text.length).indexOf('</' + t[1] + '>') === 0 });
            }
            const want = g.counts[a.id] || 0;
            if (found.length !== want) {
                fail(a.id + ': ' + found.length + ' .' + g.cls + ' element(s), expected ' + want + '. A letter tool must use a guarded class from ARTICLE_GUARDS in scripts/pre-render.js, and these counts are pinned.');
            }
            found.forEach(function (e) {
                const where = a.id + ': .' + g.cls + ' "' + e.text + '"';
                if (!hasTranslateGuard(e.tag)) fail(where + ' is not guarded (translate="no" and class notranslate on its tag): ' + e.tag);
                if (!e.closes) fail(where + ' must hold text only, no child elements');
                if (!e.text || e.text !== e.text.trim()) fail(where + ' must be non-empty and take in no neighbouring space');
                const lang = langOf(e.tag);
                if (g.lang === 'row') bigLetters.push([e.text, lang]);
                else if (lang !== g.lang) fail(where + ' has lang ' + JSON.stringify(lang) + ', expected ' + JSON.stringify(g.lang));
            });
            total += found.length;
        });
        guardCounts[g.cls] = total;
        articleGuardsChecked += total;
    });
    if (JSON.stringify(bigLetters) !== JSON.stringify(BIG_LETTER_LANGS)) {
        const at = bigLetters.findIndex(function (b, i) { return JSON.stringify(b) !== JSON.stringify(BIG_LETTER_LANGS[i]); });
        fail('cyrillic-letters-not-in-russian: .big-letter ' + (at + 1) + ' is ' + JSON.stringify(bigLetters[at]) +
             ', expected ' + JSON.stringify(BIG_LETTER_LANGS[at]) + ' (letter and the language of its row)');
    }
    // Copy tiles: the glyph sits in its own guarded span, it is exactly the
    // tile's data-char (what the click handler copies), and it holds no whitespace.
    const tileFullRe = /<button type="button" class="copy-char-btn" data-char="([^"]+)"><span class="copy-glyph notranslate" translate="no" lang="ru">([^<]*)<\/span><span class="copy-feedback">Copied!<\/span><\/button>/g;
    const tiles = [];
    let tileFull;
    while ((tileFull = tileFullRe.exec(copyPaste.content)) !== null) {
        if (tileFull[1] !== tileFull[2]) fail('cyrillic-copy-paste: tile data-char ' + JSON.stringify(tileFull[1]) + ' differs from its glyph ' + JSON.stringify(tileFull[2]));
        if (/\s/.test(tileFull[1])) fail('cyrillic-copy-paste: tile ' + JSON.stringify(tileFull[1]) + ' copies whitespace');
        tiles.push(tileFull[1]);
    }
    const allExpectedTiles = [].concat.apply([], Object.keys(expectedTiles).map(function (k) { return expectedTiles[k]; }));
    if (tiles.length !== 92 || countOccurrences(copyPaste.content, 'class="copy-char-btn" data-char=') !== 92) {
        fail('cyrillic-copy-paste: ' + tiles.length + ' tiles in the guarded form, expected 92 (<button ... data-char="X"><span class="copy-glyph notranslate" translate="no" lang="ru">X</span><span class="copy-feedback">Copied!</span></button>)');
    }
    if (JSON.stringify(tiles) !== JSON.stringify(allExpectedTiles)) fail('cyrillic-copy-paste: the 92 copy values do not match the expected tile list');
    // Partial wraps.
    let partialSpans = 0;
    PARTIAL_WRAPS.forEach(function (p) {
        articles.forEach(function (a) {
            const re = new RegExp('<div class="' + p.cls + '">([\\s\\S]*?)</div>', 'g');
            const inner = [];
            let m;
            while ((m = re.exec(a.content)) !== null) inner.push(m[1]);
            const any = countOccurrences(a.content, 'class="' + p.cls);
            const want = a.id === p.article ? p.count : 0;
            if (inner.length !== want || any !== want) fail(a.id + ': ' + any + ' .' + p.cls + ' element(s), expected ' + want);
            inner.forEach(function (h) {
                if (!p.re.test(h)) fail(a.id + ': .' + p.cls + ' is not wrapped as expected (Russian guarded, F2 spacing, gloss outside): ' + h);
                partialSpans += countOccurrences(h, 'translate="no"');
            });
        });
    });
    // ---- button names: the letter a button announces ----
    // A page translator rewrites an aria-label like any text ("Play
    // pronunciation of А" came back as "... de A", "Copy И" as "Copiar y"), and
    // an attribute cannot hold a guard. So each button that announces a letter
    // takes its name from its own label element instead: aria-labelledby points
    // at <span class="sr-only" aria-hidden="true">, whose instruction stays
    // translatable and whose letter sits in a guarded span with the space before
    // it inside (F2). sr-only keeps the label rendered, so a translator sees it;
    // aria-hidden keeps a screen reader from reading it a second time as text.
    // The label sits inside the button only where no script rewrites the
    // button's text (the chart cards); the lookalike copy button swaps its own
    // text, so its labels sit beside the buttons in the same card. Each label
    // has whitespace on both sides so its words never run into the next.
    // An entry names an article, or a standalone page (page: slug) whose entry
    // in scripts/standalone-pages.js sets guardedLetterTools: true. Such a page
    // is checked the same way as an article, on its bodyHtml.
    const BUTTON_LABELS = [
        { article: 'russian-alphabet-chart', cls: 'letter-card', instruction: 'Play pronunciation of', count: 33 },
        { article: 'backwards-r-myth', cls: 'lookalike-listen', instruction: 'Listen to', count: 8 },
        { article: 'backwards-r-myth', cls: 'lookalike-copy', instruction: 'Copy', count: 8 },
        // The 47 on-screen keys of /russian-keyboard. js/keyboard.js rewrites each
        // key's data-letter, letter and label together when the layout, Shift or
        // Caps Lock changes; the static markup is the phonetic layout, unshifted.
        // spokenNames: a key showing a digit or symbol is named by its spoken name
        // in a kb-name span (keyboardNameSpan), a letter as on every other entry.
        { page: 'russian-keyboard', cls: 'kb-key', instruction: 'Type', count: 47, spokenNames: true },
    ];
    // The documents these checks read: every article, then every standalone
    // page that opts in. Article label spans are counted apart from page ones,
    // because the article-wide guard totals below count article content only.
    const letterToolPages = STANDALONE_PAGES.filter(function (sp) { return sp.guardedLetterTools; });
    const labelDocs = articles.map(function (a) { return { id: a.id, article: a.id, content: a.content }; })
        .concat(letterToolPages.map(function (sp) { return { id: sp.slug + ' (standalone page)', page: sp.slug, content: sp.bodyHtml }; }));
    BUTTON_LABELS.forEach(function (b) {
        if ((b.article === undefined) === (b.page === undefined)) fail('BUTTON_LABELS entry for .' + b.cls + ' must name exactly one of article and page');
        if (b.page !== undefined && !letterToolPages.some(function (sp) { return sp.slug === b.page; })) {
            fail('BUTTON_LABELS entry for .' + b.cls + ' names page "' + b.page + '", which is not a standalone page with guardedLetterTools: true');
        }
        if (b.spokenNames !== undefined && (b.spokenNames !== true || b.page !== 'russian-keyboard')) {
            fail('BUTTON_LABELS entry for .' + b.cls + ': spokenNames is only for the keyboard page\'s keys, and only true');
        }
    });
    let labelSpans = 0;
    let pageLabelSpans = 0;
    let spokenLabelSpans = 0;
    const buttonLabelCounts = [];
    BUTTON_LABELS.forEach(function (b) {
        labelDocs.forEach(function (a) {
            const mine = b.article !== undefined ? a.article === b.article : a.page === b.page;
            const want = mine ? b.count : 0;
            const found = [];
            let t;
            tagScan.lastIndex = 0;
            while ((t = tagScan.exec(a.content)) !== null) {
                const cls = /\sclass="([^"]*)"/.exec(t[0]);
                if (t[1] === 'button' && cls && cls[1].split(/\s+/).indexOf(b.cls) !== -1) found.push({ tag: t[0], at: t.index });
            }
            if (found.length !== want) fail(a.id + ': ' + found.length + ' .' + b.cls + ' button(s), expected ' + want);
            found.forEach(function (f) {
                // The letter the button announces: its own data-letter (chart),
                // or its card's (lookalike), the nearest one before it.
                const own = /\sdata-letter="([^"]+)"/.exec(f.tag);
                const before = a.content.slice(0, f.at).match(/data-letter="([^"]+)"/g) || [];
                const letter = own ? own[1] : (before.length ? before[before.length - 1].slice(13, -1) : null);
                const where = a.id + ': .' + b.cls + ' for ' + letter;
                if (/\saria-label=/.test(f.tag)) fail(where + ' still carries an aria-label; its name must come from aria-labelledby');
                const ref = /\saria-labelledby="([^"]*)"/.exec(f.tag);
                if (!ref) fail(where + ' has no aria-labelledby');
                const ids = ref[1].trim().split(/\s+/);
                if (ids.length !== 1) fail(where + ' must point at exactly one label, found aria-labelledby="' + ref[1] + '"');
                if (countOccurrences(a.content, 'id="' + ids[0] + '"') !== 1) {
                    fail(where + ': id "' + ids[0] + '" must exist exactly once in the ' + (a.article ? 'article' : 'page'));
                }
                const inner = b.spokenNames
                    ? keyboardNameSpan(letter.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#92;/g, '\\').replace(/&#96;/g, '`').replace(/&amp;/g, '&'), keyboardScript.table.names)
                    : '<span lang="ru" translate="no" class="notranslate"> ' + letter + '</span>';
                const label = '<span id="' + ids[0] + '" class="sr-only" aria-hidden="true">' + b.instruction + inner + '</span>';
                if (inner.indexOf('class="kb-name"') !== -1) spokenLabelSpans += 1;
                const at = a.content.indexOf(label);
                if (at === -1) {
                    const actual = a.content.slice(a.content.indexOf('id="' + ids[0] + '"') - 6).split('</span></span>')[0];
                    fail(where + ': its label must be exactly ' + label + ', found ' + actual + '</span></span>');
                }
                if (!/\s/.test(a.content.charAt(at - 1)) || !/\s/.test(a.content.charAt(at + label.length))) {
                    fail(where + ': its label needs whitespace before and after it, or its words run into the neighbouring text');
                }
                if (a.article) labelSpans += 1;
                else pageLabelSpans += 1;
            });
        });
        buttonLabelCounts.push(b.cls + ' ' + b.count);
    });
    // No aria-label in article content, or on an opted-in standalone page, may
    // carry a Cyrillic letter: the translator would rewrite it.
    labelDocs.forEach(function (a) {
        const m = a.content.match(/aria-label="[^"]*[\u0400-\u04FF][^"]*"/);
        if (m) fail(a.id + ': ' + m[0] + ' carries a Cyrillic letter in an aria-label; use aria-labelledby with a guarded label (BUTTON_LABELS in scripts/pre-render.js)');
    });
    // F2 spacing for every partial-wrap span in article content: no space just
    // before it, no space or punctuation just after it.
    const articleGuardRe = /<span (?:lang="[a-z]+" )?translate="no" class="notranslate">[^<]*<\/span>/g;
    let f2Spans = 0;
    articles.forEach(function (a) {
        let g;
        articleGuardRe.lastIndex = 0;
        while ((g = articleGuardRe.exec(a.content)) !== null) {
            f2Spans += 1;
            const before = a.content.charAt(g.index - 1);
            const after = a.content.charAt(g.index + g[0].length);
            if (/\s/.test(before) || /[\s,.;:!?)\]]/.test(after)) {
                fail(a.id + ': a guarded span has ' + (/\s/.test(before) ? 'a space just before it' : 'a space or punctuation just after it') +
                     '; move it inside the span, or a translator drops it: ' + a.content.slice(Math.max(0, g.index - 20), g.index + g[0].length + 20).replace(/\s+/g, ' '));
            }
        }
    });
    if (f2Spans !== partialSpans + labelSpans) fail('article content has ' + f2Spans + ' guarded spans, but the listed partial wraps and button labels account for ' + (partialSpans + labelSpans));
    // The printable chart: buildPrintChart builds new nodes after load, which a
    // translator also rewrites, so the cells carry the cards' guards.
    const articleScriptsSrc = fs.readFileSync(path.join(ROOT, 'js', 'article-scripts.js'), 'utf8');
    const printFn = articleScriptsSrc.match(/\n    function buildPrintChart\([\s\S]*?\n    }\n/);
    if (!printFn) fail('js/article-scripts.js: could not find buildPrintChart');
    ["chars.className = 'print-chars notranslate';", "chars.setAttribute('translate', 'no');", "chars.setAttribute('lang', 'ru');",
     "sound.className = 'print-sound notranslate';", "sound.setAttribute('translate', 'no');",
     "example.appendChild(n.cloneNode(true));"].forEach(function (line) {
        if (countOccurrences(printFn[0], line) !== 1) fail('js/article-scripts.js buildPrintChart: missing the guard line ' + line);
    });
    if (/example\.textContent\s*=/.test(printFn[0])) fail('js/article-scripts.js buildPrintChart: the example must clone the card\'s guarded nodes, not copy its text');
    const articleGuardSummary = 'Article guards passed: ' + Object.keys(guardCounts).map(function (k) { return k + ' ' + guardCounts[k]; }).join(', ') +
        ' (whole element, guarded, expected lang, big-letter by row); ' + tiles.length + ' copy values equal to their guarded glyph and the expected list; ' +
        PARTIAL_WRAPS.map(function (p) { return p.cls + ' ' + p.count; }).join(', ') + ' partial wraps (' + partialSpans + ' spans, F2 spacing); print cells guarded.';

    // ---- study groups: the six selectable groups are static HTML in index.html ----
    // Same rule as the chart, the copy tiles and the lookalike strip, but this one
    // lives in the shell rather than an article. The romans are asserted against
    // CYRILLIC_DATA as well as against this list, because a drifted romanization
    // would show a visitor one answer while the quiz marks another one correct.
    const STUDY_GROUPS = [
        { key: 'vowels_1', title: 'Vowels 1', letters: ['А', 'Е', 'И', 'О', 'У'], romans: ['a', 'ye', 'i', 'o', 'u'] },
        { key: 'vowels_2', title: 'Vowels 2', letters: ['Ё', 'Ы', 'Э', 'Ю', 'Я'], romans: ['yo', 'y', 'e', 'yu', 'ya'] },
        { key: 'consonants_1', title: 'Consonants 1', letters: ['Б', 'В', 'Г', 'Д', 'Ж', 'З'], romans: ['b', 'v', 'g', 'd', 'zh', 'z'] },
        { key: 'consonants_2', title: 'Consonants 2', letters: ['К', 'Л', 'М', 'Н', 'П', 'Р'], romans: ['k', 'l', 'm', 'n', 'p', 'r'] },
        { key: 'consonants_3', title: 'Consonants 3', letters: ['С', 'Т', 'Ф', 'Х', 'Ц', 'Ч'], romans: ['s', 't', 'f', 'kh', 'ts', 'ch'] },
        { key: 'consonants_4', title: 'Consonants 4', letters: ['Ш', 'Щ', 'Ъ', 'Ь', 'Й'], romans: ['sh', 'shch', '"', '\'', 'y'] },
    ];

    // One check for every document that carries the quiz: index.html and any
    // standalone page that declares quizPage. `groups` gives, in order, each
    // card's data-group key, title, letters and the romanization it must show.
    // With checkData, each shown roman must also equal the CYRILLIC_DATA roman;
    // a localised page instead passes its own display values as `romans`.
    // Each study grid opens with this exact tag on every document that has the
    // quiz. Without the guard a page translator rewrites the grid as words: Cyrillic
    // letters transliterated, and romanizations such as y, ya and yo turned into
    // "and", "already" and "I".
    const GRID_OPEN = '<div class="reference-grid notranslate" translate="no">';
    function assertStudyGroups(html, label, groups, checkData) {
        const groupsOpen = '<div id="reference-container">';
        const sgAt = html.indexOf(groupsOpen);
        if (sgAt === -1) fail(label + ': #reference-container not found');
        if (html.indexOf(groupsOpen, sgAt + 1) !== -1) fail(label + ': more than one #reference-container');
        const sgInner = html.slice(sgAt);
        const sectionRe = /<div class="reference-section" data-group="([^"]+)">([\s\S]*?)<\/div>\s*<\/div>/g;
        const sections = [];
        let sgMatch;
        while ((sgMatch = sectionRe.exec(sgInner)) !== null && sections.length <= groups.length) {
            sections.push({ key: sgMatch[1], html: sgMatch[2] });
        }
        if (sections.length !== groups.length) {
            fail(label + ': expected ' + groups.length + ' study groups, found ' + sections.length);
        }
        const sgSeenGroups = new Set();
        const sgSeenLetters = new Set();
        groups.forEach(function (want, i) {
            const got = sections[i];
            if (got.key !== want.key) fail(label + ': study group ' + (i + 1) + ' is "' + got.key + '", expected "' + want.key + '"');
            if (sgSeenGroups.has(got.key)) fail(label + ': duplicate study group ' + got.key);
            sgSeenGroups.add(got.key);
            const titleMatch = got.html.match(/<div class="section-title">([^<]*)<\/div>/);
            if (!titleMatch || titleMatch[1] !== want.title) {
                fail(label + ': ' + want.key + ' title is "' + (titleMatch ? titleMatch[1] : 'missing') + '", expected "' + want.title + '"');
            }
            if (countOccurrences(got.html, 'class="reference-grid') !== 1 || countOccurrences(got.html, GRID_OPEN) !== 1) {
                fail(label + ': the ' + want.key + ' grid must open with ' + GRID_OPEN);
            }
            const letters = [];
            const romans = [];
            const itemRe = /<span class="char-ref-cyrillic">([^<]*)<\/span><span class="char-ref-roman">([^<]*)<\/span>/g;
            let item;
            while ((item = itemRe.exec(got.html)) !== null) { letters.push(item[1]); romans.push(item[2]); }
            if (letters.join(' ') !== want.letters.join(' ')) {
                fail(label + ': ' + want.key + ' letters are "' + letters.join(' ') + '", expected "' + want.letters.join(' ') + '"');
            }
            if (romans.join(' ') !== want.romans.join(' ')) {
                fail(label + ': ' + want.key + ' romans are "' + romans.join(' ') + '", expected "' + want.romans.join(' ') + '"');
            }
            letters.forEach(function (ch, j) {
                if (sgSeenLetters.has(ch)) fail(label + ': letter ' + ch + ' appears in more than one study group');
                sgSeenLetters.add(ch);
                const data = CYRILLIC_DATA[want.key] && CYRILLIC_DATA[want.key].chars[ch];
                if (!data) fail(label + ': ' + ch + ' is not in CYRILLIC_DATA group ' + want.key);
                if (checkData && data.roman !== romans[j]) {
                    fail(label + ': ' + ch + ' shows roman "' + romans[j] + '" but CYRILLIC_DATA says "' + data.roman + '"');
                }
            });
        });
        if (sgSeenLetters.size !== 33) fail(label + ': study groups cover ' + sgSeenLetters.size + ' letters, expected 33');
        RUSSIAN_LETTERS.forEach(function (ch) {
            if (!sgSeenLetters.has(ch)) fail(label + ': letter ' + ch + ' is missing from the study groups');
        });
    }
    assertStudyGroups(template, 'index.html', STUDY_GROUPS, true);

    // The letter being asked, upper and lower case, carries the same guard as the
    // grids. A translated И once displayed as "AND".
    function assertQuizLetterGuards(html, label) {
        ['current-char', 'current-char-lower'].forEach(function (id) {
            const tag = openingTagWithId(html, id, label);
            if (!hasTranslateGuard(tag)) fail(label + ': #' + id + ' must carry translate="no" and class notranslate, found ' + tag);
        });
    }
    assertQuizLetterGuards(template, 'index.html');

    // The answer box takes Latin letters and quotes, never words: no saved
    // values, no autocorrect, no automatic capital, no spellcheck underline.
    const ANSWER_INPUT_ATTRS = ['autocomplete="off"', 'autocorrect="off"', 'autocapitalize="none"', 'spellcheck="false"'];
    function assertAnswerInput(html, label) {
        const tag = openingTagWithId(html, 'answer-input', label);
        ANSWER_INPUT_ATTRS.forEach(function (a) {
            if (!new RegExp('\\s' + a + '[\\s/>]').test(tag)) fail(label + ': #answer-input must carry ' + a + ', found ' + tag.replace(/\s+/g, ' '));
        });
    }
    assertAnswerInput(template, 'index.html');

    // ---- article mini quizzes: false-friends, memory-tricks, serbian-cyrillic-vs-latin ----
    // The letter on screen is guarded by id (its spans have no class of their
    // own): translate="no", notranslate and the quiz's language, sr for the
    // Serbian letters. The answer box takes the same four attributes as the main
    // quiz. The feedback answer is written by setQuizText from core.js, so it sits
    // in its own guarded span with the space before it inside, and the text is
    // the English quiz's 'wrong' and 'skip' strings exactly (checked by the
    // setQuizText run further down).
    const MINI_QUIZZES = [
        { prefix: 'mini', article: 'false-friends', lang: 'ru' },
        { prefix: 'mem', article: 'memory-tricks', lang: 'ru' },
        { prefix: 'srb', article: 'serbian-cyrillic-vs-latin', lang: 'sr' },
    ];
    let miniQuizSpans = 0;
    MINI_QUIZZES.forEach(function (q) {
        const a = byId[q.article];
        if (!a) fail(q.article + ' article not found; the mini-quiz assertion cannot run');
        ['-current-char', '-current-char-lower'].forEach(function (suffix) {
            const tag = openingTagWithId(a.content, q.prefix + suffix, q.article);
            if (!hasTranslateGuard(tag)) fail(q.article + ': #' + q.prefix + suffix + ' must carry translate="no" and class notranslate: ' + tag);
            if (langOf(tag) !== q.lang) fail(q.article + ': #' + q.prefix + suffix + ' has lang ' + JSON.stringify(langOf(tag)) + ', expected "' + q.lang + '"');
            miniQuizSpans += 1;
        });
        const input = openingTagWithId(a.content, q.prefix + '-answer-input', q.article);
        ANSWER_INPUT_ATTRS.forEach(function (attr) {
            if (!new RegExp('\\s' + attr + '[\\s/>]').test(input)) fail(q.article + ': #' + q.prefix + '-answer-input must carry ' + attr + ', found ' + input);
        });
        openingTagWithId(a.content, q.prefix + '-feedback', q.article);
    });
    // quizCheck and quizSkip write the answer through setQuizText, never as text.
    ["setQuizText(feedback, 'wrong', { answer: state.chars[state.currentChar].roman });",
     "setQuizText(feedback, 'skip', { answer: state.chars[state.currentChar].roman });"].forEach(function (line) {
        if (countOccurrences(articleScriptsSrc, line) !== 1) fail('js/article-scripts.js: the mini-quiz feedback must use ' + line);
    });
    if (/Correct: \$\{|Answer: \$\{/.test(articleScriptsSrc)) fail('js/article-scripts.js: a mini-quiz answer is written as plain text; use setQuizText');
    // No guard outside the lists: every translate="no" in article content is one
    // of the elements checked above.
    const articleTranslateNo = articles.reduce(function (n, a) { return n + countOccurrences(a.content, 'translate="no"'); }, 0);
    if (articleTranslateNo !== articleGuardsChecked + partialSpans + miniQuizSpans + labelSpans) {
        fail('article content carries ' + articleTranslateNo + ' translate="no", but the listed guards account for ' + (articleGuardsChecked + partialSpans + miniQuizSpans + labelSpans) + '; add a new letter tool to ARTICLE_GUARDS, PARTIAL_WRAPS, MINI_QUIZZES or BUTTON_LABELS');
    }

    // The quiz's screen-reader names: a label for the answer box, a polite live
    // region for the feedback line, and a name for the audio button. On
    // index.html and every quiz page.
    function assertQuizA11y(html, label) {
        const labels = html.match(/<label for="answer-input"[^>]*>([^<]*)<\/label>/g) || [];
        if (labels.length !== 1 || countOccurrences(html, 'for="answer-input"') !== 1) fail(label + ': expected exactly one <label for="answer-input">, found ' + labels.length);
        if (!/>[^<]*\S[^<]*<\/label>$/.test(labels[0])) fail(label + ': the answer-input label is empty');
        if (!/\saria-live="polite"/.test(openingTagWithId(html, 'feedback', label))) fail(label + ': #feedback must carry aria-live="polite"');
        if (!/\saria-label="[^"]*\S[^"]*"/.test(openingTagWithId(html, 'audio-btn', label))) fail(label + ': #audio-btn must carry a non-empty aria-label');
    }
    assertQuizA11y(template, 'index.html');

    // ---- the quiz block's ids, derived from index.html ----
    // From the selection card through #quiz-container. A page that carries the
    // quiz must carry every one of these ids (core.js reads most of them
    // unguarded), so the list is read off the shell rather than kept by hand.
    const quizBlockStart = template.indexOf('<div class="card char-reference">');
    const quizBlockEnd = template.indexOf('<!-- Homepage orientation prose -->');
    if (quizBlockStart === -1 || quizBlockEnd === -1 || quizBlockEnd < quizBlockStart) {
        fail('index.html: could not locate the quiz block (the char-reference card through #quiz-container)');
    }
    const QUIZ_IDS = (template.slice(quizBlockStart, quizBlockEnd).match(/\sid="[^"]+"/g) || [])
        .map(function (m) { return m.slice(5, -1); });
    if (QUIZ_IDS.indexOf('reference-container') === -1 || QUIZ_IDS.indexOf('quiz-container') === -1 || QUIZ_IDS.indexOf('start-btn') === -1) {
        fail('index.html: the quiz block no longer contains #reference-container, #start-btn and #quiz-container');
    }

    // ---- the quiz toggles, derived from index.html's Settings page ----
    // A page with settingsPanel carries these five checkboxes with the same ids
    // and onchange values, so loadSettings syncs them and they share the English
    // page's localStorage keys and setting_changed events. darkmode-toggle is
    // left out: the theme stays in the nav.
    const settingsStart = template.indexOf('<div id="settings-page"');
    const settingsEnd = template.indexOf('<!-- CONTACT PAGE -->');
    if (settingsStart === -1 || settingsEnd === -1 || settingsEnd < settingsStart) fail('index.html: could not locate the Settings page section');
    const settingsSection = template.slice(settingsStart, settingsEnd);
    // Each checkbox's attributes are read by name, in any order.
    const attrOf = function (tag, name) { const m = new RegExp('\\s' + name + '="([^"]*)"').exec(tag); return m ? m[1] : null; };
    const checkboxTags = settingsSection.match(/<input\b[^>]*\stype="checkbox"[^>]*>/g) || [];
    const allToggles = [];
    checkboxTags.forEach(function (tag) {
        const id = attrOf(tag, 'id');
        const onchange = attrOf(tag, 'onchange');
        if (!id || !onchange) fail('index.html: a Settings checkbox has no id or no onchange: ' + tag);
        allToggles.push({ id: id, onchange: onchange, tag: tag });
    });
    if (allToggles.length !== countOccurrences(settingsSection, 'type="checkbox"')) {
        fail('index.html: a Settings checkbox could not be parsed (found ' + countOccurrences(settingsSection, 'type="checkbox"') + ' type="checkbox", parsed ' + allToggles.length + ')');
    }
    // Every Settings checkbox is named by its own row's label, as on /es.
    allToggles.forEach(function (t) {
        const named = attrOf(t.tag, 'aria-labelledby');
        if (!named) fail('index.html: #' + t.id + ' needs aria-labelledby pointing at its setting-label');
        const labelTag = openingTagWithId(template, named, 'index.html');
        if (!/\sclass="setting-label"/.test(labelTag)) fail('index.html: #' + named + ' (the label of #' + t.id + ') must be the setting-label element');
    });
    const QUIZ_TOGGLES = allToggles.filter(function (t) { return t.id !== 'darkmode-toggle'; });
    if (QUIZ_TOGGLES.length !== 5 || allToggles.length !== 6) {
        fail('index.html: expected 5 quiz toggles plus darkmode-toggle on the Settings page, found ' + allToggles.length + ' checkboxes');
    }

    // ---- static template needles (byte-for-byte from index.html) ----
    const T = {
        htmlLang: '<html lang="en">',
        logoOpen: '<a href="/" class="nav-logo notranslate" translate="no" onclick="navTo(event, \'home\', null)">',
        themeLabel: 'aria-label="Switch to the dark theme" aria-pressed="false"',
        menuLabel: 'aria-label="Menu" aria-controls="nav-links"',
        navListOpen: '<ul class="nav-links" id="nav-links">',
        footerOpen: '<footer>',
        footerClose: '</footer>',
        title: '<title>Learn the Russian Alphabet Free: Cyrillic Practice Quiz | Cyrilica</title>',
        desc: '<meta name="description" content="Learn the Russian alphabet with a free interactive quiz: practice all 33 Cyrillic letters with audio and instant feedback. No signup required.">',
        canonical: '<link rel="canonical" href="https://cyrilica.com">',
        ogUrl: '<meta property="og:url" content="https://cyrilica.com/">',
        ogTitle: '<meta property="og:title" content="Learn the Russian Alphabet Free: Cyrillic Practice Quiz | Cyrilica">',
        ogDesc: '<meta property="og:description" content="Learn the Russian alphabet with a free interactive quiz: practice all 33 Cyrillic letters with audio and instant feedback. No signup required.">',
        twUrl: '<meta property="twitter:url" content="https://cyrilica.com/">',
        twTitle: '<meta property="twitter:title" content="Learn the Russian Alphabet Free: Cyrillic Practice Quiz | Cyrilica">',
        twDesc: '<meta property="twitter:description" content="Learn the Russian alphabet with a free interactive quiz: practice all 33 Cyrillic letters with audio and instant feedback. No signup required.">',
        adTail: JOURNEY_BLOCK,  // the ad script's block, then </head>; insertions go before it
        body: '<body>',  // replaced with the data-prerendered marker
        homePage: '<div id="home-page" class="page-content active">',
        articlesPage: '<div id="articles-page" class="page-content">',
        articlesIndex: '<div id="articles-index" class="articles-view active">',
        articleView: '<div id="article-view" class="articles-view" style="display: none;">',
        navHome: '<li><a href="/" class="active" onclick="navTo(event, \'home\', null)">Home</a></li>',
        navArticles: '<li><a href="/articles" onclick="navTo(event, \'articles\', null)">Articles</a></li>',
        articleTitle: '<h2 id="article-title"></h2>',
        listingTitle: '<h2>Articles</h2>',
        contentBlock: JOURNEY_CONTENT_TAG + '\n' +
            '                                <!-- Article content loaded here -->\n' +
            '                            </div>',
        relatedOpen: '<div class="related-articles" id="related-articles-section" style="display: none;">',
        relatedTitle: '<h2 class="related-articles-title">Related Articles</h2>',
        relatedPlaceholder: '<!-- Related articles loaded here by JavaScript -->',
        prevBtn: '<a class="btn nav-btn" id="prev-article" onclick="navigateArticle(event, \'prev\')">',
        nextBtn: '<a class="btn nav-btn" id="next-article" onclick="navigateArticle(event, \'next\')">',
        prevTitle: '<span class="nav-title" id="prev-article-title"></span>',
        nextTitle: '<span class="nav-title" id="next-article-title"></span>',
    };
    // Validate every needle against the template once, up front, so a shell
    // change fails the build with a clear message before any file is written.
    Object.keys(T).forEach(function (key) {
        const n = countOccurrences(template, T[key]);
        if (n !== 1) fail('template needle "' + key + '": expected exactly 1 occurrence in index.html, found ' + n);
    });

    // The shell must carry no BreadcrumbList at all. One file serves all seven
    // SPA routes, so any trail baked into it is wrong for at least six of them,
    // and because the shell block carried no id the JS render could not replace
    // it. Articles get their own trail below, with id="breadcrumb-schema".
    const templateBreadcrumbs = ldBlocks(template, 'index.html')
        .reduce(function (acc, b) { return acc + breadcrumbNodes(b.data).length; }, 0);
    if (templateBreadcrumbs !== 0) {
        fail('index.html must contain zero BreadcrumbList objects, found ' + templateBreadcrumbs +
             '. The shell serves seven routes from one file and cannot carry a correct trail for them.');
    }

    // ---- internal links: the shell, then every emitted page below ----
    // Every path this script writes, derived from the write paths themselves so
    // the file-on-disk class cannot answer differently on a built tree.
    const scriptOutputs = [OUT_ROOT, LISTING_OUT].concat(STANDALONE_PAGES.map(function (sp) {
        return path.join(ROOT, sp.slug + '.html');
    }));
    // ids per document, filled as each one is built, for cross-page fragments.
    const idsByPath = Object.create(null);
    const templateIds = idsIn(template);

    const linkRefs = {
        articles: Object.create(null),
        routes: Object.create(null),
        standalone: Object.create(null),
        redirectSources: Object.create(null),
        denied: [],
        outputs: scriptOutputs,
        pendingFragments: [],
    };
    ARTICLE_ORDER.forEach(function (slug) { linkRefs.articles[slug] = true; });
    // /teachers is a valid target because scripts/standalone-pages.js says so,
    // not because this list says so.
    STANDALONE_PAGES.forEach(function (sp) { linkRefs.standalone['/' + sp.slug] = true; });
    validPages.forEach(function (p) {
        const route = p === 'home' ? '/' : '/' + p;
        linkRefs.routes[route] = true;
        // Every shell route is served from index.html, so its ids are the
        // template's ids.
        idsByPath[route] = templateIds;
    });
    redirectRules.forEach(function (r) {
        // A source that is a full URL (the Netlify subdomain rule) is not a path.
        if (r.source.charAt(0) !== '/') return;
        if (r.status === '404') {
            // Deny, do not accept. A /x/* source denies by path prefix, keeping
            // the slash so /netlify/* cannot also deny /netlify.toml.
            if (r.source.slice(-2) === '/*') {
                linkRefs.denied.push({ rule: r.source, prefix: r.source.slice(0, -1) });
            } else if (r.source.indexOf('*') === -1) {
                linkRefs.denied.push({ rule: r.source, exact: r.source });
            }
            return;
        }
        // A wildcard source names no single path, so it validates nothing.
        if (r.source.indexOf('*') !== -1) return;
        linkRefs.redirectSources[r.source] = true;
    });
    let internalLinksChecked = assertInternalLinks(template, 'index.html', linkRefs);

    // ---- share handlers: coverage, then the no-backslash source rule ----
    //
    // Coverage is asserted before the content rule so that a missing or malformed
    // handler is reported rather than passed over by the matcher. The content is
    // the raw template-literal text from js/articles.js, read before any
    // evaluation or unescaping, because the escape is exactly what is being
    // checked for.
    let shareHandlerTotal = 0;
    let contentOnclickTotal = 0;
    ARTICLE_ORDER.forEach(function (slug) {
        const article = byId[slug];
        if (!article) fail('share handlers: ARTICLE_ORDER slug "' + slug + '" not found in articles.js');
        const found = shareHandlersIn(article.content);
        shareHandlerTotal += found.length;
        if (found.length !== SHARE_FNS.length) {
            fail(slug + ': expected ' + SHARE_FNS.length + ' share handlers, found ' + found.length +
                 ' (' + found.map(function (h) { return h.fn; }).join(', ') + ')');
        }
        SHARE_FNS.forEach(function (fn) {
            const n = found.filter(function (h) { return h.fn === fn; }).length;
            if (n !== 1) fail(slug + ': expected exactly 1 ' + fn + ' share handler, found ' + n);
        });
        found.forEach(function (h) {
            if (h.id !== slug) {
                fail(slug + ': share handler ' + h.fn + ' passes article id "' + h.id + '", expected "' + slug + '"');
            }
        });
        contentOnclickTotal += assertOnclickCoverage(article.content, slug + ' (article content)');
        onclickAttrs(article.content).forEach(function (o) {
            const attr = o.attr;
            if (attr.indexOf('\\') !== -1) {
                fail(slug + ': onclick attribute in article content contains a backslash, which makes the ' +
                     'static and hydrated attribute values differ. Use a typographic apostrophe (U+2019) ' +
                     'instead of an escape. Attribute: ' + attr);
            }
        });
    });
    // Consistency between the two lists only. Proof that the parser found every
    // article stays where it is, in the parsed-count versus article-heads.ts check.
    const orderSet = {}, parsedSet = {};
    ARTICLE_ORDER.forEach(function (s) {
        if (orderSet[s]) fail('share handlers: ARTICLE_ORDER contains duplicate slug "' + s + '"');
        orderSet[s] = true;
    });
    articles.forEach(function (a) { parsedSet[a.id] = true; });
    const missingFromOrder = Object.keys(parsedSet).filter(function (s) { return !orderSet[s]; });
    const missingFromArticles = Object.keys(orderSet).filter(function (s) { return !parsedSet[s]; });
    if (missingFromOrder.length || missingFromArticles.length) {
        fail('share handlers: ARTICLE_ORDER and the parsed articles disagree.' +
             (missingFromArticles.length ? ' In ARTICLE_ORDER but not parsed: ' + missingFromArticles.join(', ') + '.' : '') +
             (missingFromOrder.length ? ' Parsed but not in ARTICLE_ORDER: ' + missingFromOrder.join(', ') + '.' : ''));
    }
    if (shareHandlerTotal !== ARTICLE_ORDER.length * SHARE_FNS.length) {
        fail('share handlers: expected ' + (ARTICLE_ORDER.length * SHARE_FNS.length) +
             ' handlers across all articles, found ' + shareHandlerTotal);
    }
    console.log('Share handler checks passed: ' + ARTICLE_ORDER.length + ' articles, ' +
                shareHandlerTotal + ' handlers, 0 backslashes in any onclick, ' +
                contentOnclickTotal + ' onclick attributes in article content covered.');

    console.log(assertArticleListing(template, ARTICLE_ORDER, ARTICLE_META, byId));

    // ---- emit each article ----
    fs.mkdirSync(OUT_ROOT, { recursive: true });
    let emitted = 0;
    let pageOnclickTotal = 0;
    // Every emitted document, so the inbound-link assertion can check all of
    // them without reading them back off disk.
    const emittedPages = [];
    ARTICLE_ORDER.forEach(function (slug, i) {
        const article = byId[slug];
        if (!article) fail('ARTICLE_ORDER slug "' + slug + '" not found in articles.js');
        const head = HEADS[slug];
        if (!head) fail('slug "' + slug + '" missing from article-heads.ts');
        const meta = ARTICLE_META[slug];
        if (!meta) fail('slug "' + slug + '" missing from ARTICLE_META');

        // Cross-artifact parity: the heads artifact must equal what the JS
        // render derives, or the three layers would disagree.
        const jsTitle = article.title + ' | Cyrilica';
        if (decodeHeads(head.title) !== jsTitle) {
            fail(slug + ': article-heads.ts title does not match articles.js title. Regenerate article-heads.ts.');
        }
        const description = deriveDescription(article.content);
        if (decodeHeads(head.description) !== description) {
            fail(slug + ': article-heads.ts description does not match the derived description. Regenerate article-heads.ts.');
        }

        const articleUrl = SITE + '/articles/' + slug;
        const escTitleAttr = head.title; // already HTML-escaped by the generator

        // Schema objects: field order and values identical to injectArticleSchema.
        const articleSchema = {
            '@context': 'https://schema.org',
            '@type': 'Article',
            'headline': article.title,
            'description': description,
            'url': articleUrl,
            'mainEntityOfPage': { '@type': 'WebPage', '@id': articleUrl },
            'image': 'https://cyrilica.com/og-image.png',
            'datePublished': meta.published,
            'dateModified': meta.modified,
            'author': { '@type': 'Organization', 'name': 'Cyrilica', 'url': 'https://cyrilica.com' },
            'publisher': {
                '@type': 'Organization', 'name': 'Cyrilica', 'url': 'https://cyrilica.com',
                'logo': { '@type': 'ImageObject', 'url': 'https://cyrilica.com/favicon.svg' },
            },
            'articleSection': meta.section,
            'wordCount': deriveWordCount(article.content),
            'inLanguage': 'en',
            'isAccessibleForFree': true,
            'educationalLevel': 'Beginner',
            'keywords': meta.keywords.join(', '),
            'about': {
                '@type': 'Thing',
                'name': 'Cyrillic alphabet',
                'description': 'Writing system used for Russian, Ukrainian, Bulgarian, Serbian, and other Slavic languages',
            },
        };
        const breadcrumbSchema = {
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            'itemListElement': [
                { '@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': 'https://cyrilica.com' },
                { '@type': 'ListItem', 'position': 2, 'name': 'Articles', 'item': 'https://cyrilica.com/articles' },
                { '@type': 'ListItem', 'position': 3, 'name': article.title, 'item': articleUrl },
            ],
        };
        const schemaScripts =
            '    <script id="article-schema" type="application/ld+json">' + JSON.stringify(articleSchema) + '</script>\n' +
            '    <script id="breadcrumb-schema" type="application/ld+json">' + JSON.stringify(breadcrumbSchema) + '</script>\n';

        // Prev/next with looping, identical to showArticle.
        const prevIndex = i > 0 ? i - 1 : ARTICLE_ORDER.length - 1;
        const nextIndex = i < ARTICLE_ORDER.length - 1 ? i + 1 : 0;
        const prevArticle = byId[ARTICLE_ORDER[prevIndex]];
        const nextArticle = byId[ARTICLE_ORDER[nextIndex]];

        // Related-articles cards, mirroring the showArticle card structure.
        const relatedCards = article.relatedArticles.slice(0, 3).map(function (relatedId) {
            const rel = byId[relatedId];
            if (!rel) fail(slug + ': related article "' + relatedId + '" not found');
            return '<a class="related-article-card" href="/articles/' + relatedId + '" onclick="navTo(event, null, \'' + relatedId + '\')">\n' +
                '                                        <h3>' + escapeHtml(rel.title) + '</h3>\n' +
                '                                        <p>' + escapeHtml(derivePreview(rel.content)) + '</p>\n' +
                '                                    </a>';
        }).join('\n                                    ');

        // ---- assemble the page ----
        let page = template;
        page = replaceOnce(page, T.title, '<title>' + escTitleAttr + '</title>', slug + '/title');
        page = replaceOnce(page, T.desc, '<meta name="description" content="' + head.description + '">', slug + '/description');
        page = replaceOnce(page, T.canonical, '<link rel="canonical" href="' + articleUrl + '">', slug + '/canonical');
        page = replaceOnce(page, T.ogUrl, '<meta property="og:url" content="' + articleUrl + '">', slug + '/og:url');
        page = replaceOnce(page, T.ogTitle, '<meta property="og:title" content="' + escTitleAttr + '">', slug + '/og:title');
        page = replaceOnce(page, T.ogDesc, '<meta property="og:description" content="' + head.description + '">', slug + '/og:description');
        page = replaceOnce(page, T.twUrl, '<meta property="twitter:url" content="' + articleUrl + '">', slug + '/twitter:url');
        page = replaceOnce(page, T.twTitle, '<meta property="twitter:title" content="' + escTitleAttr + '">', slug + '/twitter:title');
        page = replaceOnce(page, T.twDesc, '<meta property="twitter:description" content="' + head.description + '">', slug + '/twitter:description');
        page = replaceOnce(page, T.adTail, schemaScripts + T.adTail, slug + '/schema');
        page = replaceOnce(page, T.homePage, '<div id="home-page" class="page-content">', slug + '/home-page state');
        page = replaceOnce(page, T.articlesPage, '<div id="articles-page" class="page-content active">', slug + '/articles-page state');
        page = replaceOnce(page, T.articlesIndex, '<div id="articles-index" class="articles-view active" style="display: none;">', slug + '/articles-index state');
        page = replaceOnce(page, T.articleView, '<div id="article-view" class="articles-view" style="display: block;">', slug + '/article-view state');
        page = replaceOnce(page, T.navHome, '<li><a href="/" onclick="navTo(event, \'home\', null)">Home</a></li>', slug + '/nav home');
        page = replaceOnce(page, T.navArticles, '<li><a href="/articles" class="active" onclick="navTo(event, \'articles\', null)">Articles</a></li>', slug + '/nav articles');
        page = replaceOnce(page, T.articleTitle, '<h1 id="article-title">' + escapeHtml(article.title) + '</h1>', slug + '/article title');
        page = replaceOnce(page, T.contentBlock,
            JOURNEY_CONTENT_TAG + article.content + '</div>',
            slug + '/article content');
        page = replaceOnce(page, T.relatedOpen, '<div class="related-articles" id="related-articles-section" style="display: block;">', slug + '/related section state');
        page = replaceOnce(page, T.relatedPlaceholder, relatedCards, slug + '/related cards');
        page = replaceOnce(page, T.body, '<body data-prerendered="' + slug + '">', slug + '/body marker');
        page = replaceOnce(page, T.prevBtn, '<a class="btn nav-btn" id="prev-article" href="/articles/' + ARTICLE_ORDER[prevIndex] + '" onclick="navigateArticle(event, \'prev\')" data-article-id="' + ARTICLE_ORDER[prevIndex] + '">', slug + '/prev link');
        page = replaceOnce(page, T.nextBtn, '<a class="btn nav-btn" id="next-article" href="/articles/' + ARTICLE_ORDER[nextIndex] + '" onclick="navigateArticle(event, \'next\')" data-article-id="' + ARTICLE_ORDER[nextIndex] + '">', slug + '/next link');
        page = replaceOnce(page, T.prevTitle, '<span class="nav-title" id="prev-article-title">' + escapeHtml(prevArticle.title) + '</span>', slug + '/prev title');
        page = replaceOnce(page, T.nextTitle, '<span class="nav-title" id="next-article-title">' + escapeHtml(nextArticle.title) + '</span>', slug + '/next title');

        // ---- the prev/next bar must be crawlable, and must point where
        // ARTICLE_ORDER says. Buttons gave crawlers no links between articles;
        // if the bar ever regresses to a button, or an href drifts from the
        // order, fail the build rather than ship a dead end.
        const prevHref = '/articles/' + ARTICLE_ORDER[prevIndex];
        const nextHref = '/articles/' + ARTICLE_ORDER[nextIndex];
        [['prev', 'prev-article', prevHref], ['next', 'next-article', nextHref]].forEach(function (pair) {
            const dir = pair[0], id = pair[1], href = pair[2];
            const tag = '<a class="btn nav-btn" id="' + id + '" href="' + href + '"';
            const n = countOccurrences(page, tag);
            if (n !== 1) {
                fail(slug + '/' + dir + ' link: expected exactly 1 occurrence of ' + tag +
                    ', found ' + n + '. ARTICLE_ORDER says ' + dir + ' is ' + href);
            }
            if (countOccurrences(page, '<button class="btn nav-btn" id="' + id + '"') !== 0) {
                fail(slug + '/' + dir + ' link: the bar still emits a <button>, which gives crawlers no link');
            }
        });

        // ---- the other three navigation controls in every article: the two
        // Back links and the tool CTA. Same rule as the bar: a control whose
        // job is reaching a URL ships as <a href>, never a <button>.
        [
            ['back link (header)', '<a class="article-back-btn" href="/articles"',
                                   '<button class="article-back-btn"'],
            ['back link (bar)',    '<a class="btn back-to-articles" href="/articles"',
                                   '<button class="btn" onclick="showArticleIndex()">Back to Articles</button>'],
            ['tool CTA',           '<a class="btn tool-cta-btn" href="/"',
                                   '<button class="btn tool-cta-btn"'],
        ].forEach(function (control) {
            const label = control[0], link = control[1], button = control[2];
            const n = countOccurrences(page, link);
            if (n !== 1) {
                fail(slug + '/' + label + ': expected exactly 1 occurrence of ' + link + ', found ' + n);
            }
            if (countOccurrences(page, button) !== 0) {
                fail(slug + '/' + label + ': still emits a <button>, which gives crawlers no link');
            }
        });

        // The theme has to be applied before anything is laid out, or a visitor
        // with a saved dark preference sees the light theme painted first. That
        // depends on the pre-paint snippet and the header control surviving into
        // every emitted article, so assert both here.
        if (countOccurrences(page, 'window.FOLLOW_SYSTEM_THEME = ') !== 1) {
            fail(slug + ': the pre-paint theme snippet is missing from the emitted page');
        }
        if (countOccurrences(page, '<button class="theme-toggle" id="theme-toggle"') !== 1) {
            fail(slug + ': the header theme toggle is missing from the emitted page');
        }

        // ---- self-contained document: drop every other route's section ----
        page = cutBetween(page,
            '                <!-- HOME PAGE -->',
            '                <!-- ARTICLES PAGE -->',
            slug + '/strip home');
        page = cutBetween(page,
            '                    <!-- Articles Index -->',
            '<div id="article-view" class="articles-view" style="display: block;">',
            slug + '/strip listing');
        page = cutBetween(page,
            '                <!-- ABOUT PAGE -->',
            FOOTER_TAIL,
            slug + '/strip about through terms');

        // <main> wraps the articles page, which now holds only the article.
        page = replaceOnce(page,
            '                <!-- ARTICLES PAGE -->\n                <div id="articles-page" class="page-content active">',
            '                <main>\n                <div id="articles-page" class="page-content active">',
            slug + '/main open');
        page = replaceOnce(page, FOOTER_TAIL, '\n                </main>' + FOOTER_TAIL, slug + '/main close');

        // Structural assertions on the finished document.
        ['home-page', 'articles-index', 'about-page', 'settings-page', 'contact-page', 'privacy-page', 'terms-page'].forEach(function (id) {
            if (page.indexOf('id="' + id + '"') !== -1) fail(slug + ': stripped section #' + id + ' still present');
        });
        // Exactly one BreadcrumbList, and it must be the element the JS render can
        // replace. The shell used to carry a second, id-less BreadcrumbList
        // (Home > About > Contact, index.html, added 2026-02-13 in df27e39).
        // Neither removal path in core.js could ever remove it, because both look
        // the block up by id="breadcrumb-schema", so every article shipped two and
        // Google displayed the generic one in place of the real trail.
        const ld = ldBlocks(page, slug);
        const bcHolders = ld.filter(function (b) { return breadcrumbNodes(b.data).length > 0; });
        const bcCount = ld.reduce(function (acc, b) { return acc + breadcrumbNodes(b.data).length; }, 0);
        if (bcCount !== 1) {
            fail(slug + ': expected exactly one BreadcrumbList object in the emitted page, found ' + bcCount);
        }
        const bcScripts = ld.filter(function (b) { return b.id === 'breadcrumb-schema'; });
        if (bcScripts.length !== 1) {
            fail(slug + ': expected exactly one script with id="breadcrumb-schema", found ' + bcScripts.length);
        }
        if (bcHolders[0].id !== 'breadcrumb-schema') {
            fail(slug + ': the BreadcrumbList is not inside id="breadcrumb-schema" (it is in ' +
                 (bcHolders[0].id === null ? 'a block with no id' : 'id="' + bcHolders[0].id + '"') +
                 '), so injectArticleSchema would duplicate it instead of replacing it');
        }
        // Every onclick in the emitted page must parse as a handler body. This is
        // the static half of the pair: the source rule above covers the text in
        // js/articles.js, this covers what is actually served.
        pageOnclickTotal += assertOnclickCoverage(page, slug + ' (emitted page)');
        onclickAttrs(page).forEach(function (o) {
            const attr = o.attr;
            const err = onclickParses(attr);
            if (err) {
                fail(slug + ': onclick attribute in the emitted page does not parse as JavaScript: ' +
                     err + '. Attribute: ' + attr);
            }
        });
        const h1s = countOccurrences(page, '<h1');
        if (h1s !== 1) fail(slug + ': expected exactly one <h1>, found ' + h1s);
        // The Related Articles heading is an h2 beside the article's h2 sections,
        // with h3 cards (ledger row 396).
        if (countOccurrences(page, T.relatedTitle) !== 1) fail(slug + ': expected ' + T.relatedTitle + ' exactly once');
        if (countOccurrences(page, '<main>') !== 1 || countOccurrences(page, '</main>') !== 1) fail(slug + ': expected exactly one <main> element');

        scriptContractChecked += assertScriptContract(page, slug + ' (emitted page)');
        internalLinksChecked += assertInternalLinks(page, slug + ' (emitted page)', linkRefs);
        idsByPath[ARTICLE_PATH + slug] = idsIn(page);
        emittedPages.push({ label: slug + ' (emitted page)', html: page });

        fs.writeFileSync(path.join(OUT_ROOT, slug + '.html'), page, 'utf8');
        emitted += 1;
    });

    // ---- the /articles listing as its own document ----
    //
    // /articles stays a route in VALID_PAGES: on the shell the router still shows
    // the listing in-app. A request for /articles is answered by this file
    // instead (_redirects: /articles /articles.html 200), so its raw HTML is the
    // listing alone. It is built like an article: the shell's head needles set to
    // the /articles entry of page-heads.ts (asserted equal to PAGE_META above),
    // home and about through terms cut out, the articles page wrapped in <main>,
    // and the listing heading made the document's one <h1>. The listing itself is
    // copied from index.html untouched, so there is no second list to maintain.
    // The empty, hidden #article-view stays: the listing's links open articles
    // in-app through showArticle, which needs it.
    const listingHead = PAGE_HEADS['/articles'];
    if (!listingHead) fail('articles.html: page-heads.ts has no /articles entry');
    const listingUrl = SITE + '/articles';
    // index.html closes the listing with one pair of </div> too many, which
    // closes #articles-page, .container and .main-content early (ledger row 364).
    // Articles never carry it, because their listing cut removes it; this
    // document keeps the listing, so it drops the extra pair here instead.
    const LISTING_CLOSE = '                                </div>\n                            </div>\n';
    const LISTING_CLOSE_DOUBLED = LISTING_CLOSE + '\n' + LISTING_CLOSE;
    let listing = template;
    listing = replaceOnce(listing, T.title, '<title>' + listingHead.title + '</title>', 'articles.html/title');
    listing = replaceOnce(listing, T.desc, '<meta name="description" content="' + listingHead.description + '">', 'articles.html/description');
    listing = replaceOnce(listing, T.canonical, '<link rel="canonical" href="' + listingUrl + '">', 'articles.html/canonical');
    listing = replaceOnce(listing, T.ogUrl, '<meta property="og:url" content="' + listingUrl + '">', 'articles.html/og:url');
    listing = replaceOnce(listing, T.ogTitle, '<meta property="og:title" content="' + listingHead.title + '">', 'articles.html/og:title');
    listing = replaceOnce(listing, T.ogDesc, '<meta property="og:description" content="' + listingHead.description + '">', 'articles.html/og:description');
    listing = replaceOnce(listing, T.twUrl, '<meta property="twitter:url" content="' + listingUrl + '">', 'articles.html/twitter:url');
    listing = replaceOnce(listing, T.twTitle, '<meta property="twitter:title" content="' + listingHead.title + '">', 'articles.html/twitter:title');
    listing = replaceOnce(listing, T.twDesc, '<meta property="twitter:description" content="' + listingHead.description + '">', 'articles.html/twitter:description');
    listing = replaceOnce(listing, T.articlesPage, '<div id="articles-page" class="page-content active">', 'articles.html/articles-page state');
    listing = replaceOnce(listing, T.navHome, '<li><a href="/" onclick="navTo(event, \'home\', null)">Home</a></li>', 'articles.html/nav home');
    listing = replaceOnce(listing, T.navArticles, '<li><a href="/articles" class="active" onclick="navTo(event, \'articles\', null)">Articles</a></li>', 'articles.html/nav articles');
    listing = replaceOnce(listing, T.listingTitle, '<h1>Articles</h1>', 'articles.html/listing heading');
    listing = replaceOnce(listing, LISTING_CLOSE_DOUBLED, LISTING_CLOSE + '\n', 'articles.html/listing close');
    listing = cutBetween(listing, '                <!-- HOME PAGE -->', '                <!-- ARTICLES PAGE -->', 'articles.html/strip home');
    listing = cutBetween(listing, '                <!-- ABOUT PAGE -->', FOOTER_TAIL, 'articles.html/strip about through terms');
    listing = replaceOnce(listing,
        '                <!-- ARTICLES PAGE -->\n                <div id="articles-page" class="page-content active">',
        '                <main>\n                <div id="articles-page" class="page-content active">',
        'articles.html/main open');
    listing = replaceOnce(listing, FOOTER_TAIL, '\n                </main>' + FOOTER_TAIL, 'articles.html/main close');

    // Structural assertions on the finished document.
    ['home-page', 'about-page', 'settings-page', 'contact-page', 'privacy-page', 'terms-page'].forEach(function (id) {
        if (listing.indexOf('id="' + id + '"') !== -1) fail('articles.html: stripped section #' + id + ' still present');
    });
    ['articles-page', 'articles-index', 'article-view'].forEach(function (id) {
        if (countOccurrences(listing, 'id="' + id + '"') !== 1) fail('articles.html: expected exactly one #' + id);
    });
    const listingH1s = countOccurrences(listing, '<h1');
    if (listingH1s !== 1) fail('articles.html: expected exactly one <h1>, found ' + listingH1s);
    const h1At = listing.indexOf('<h1>Articles</h1>');
    if (!(h1At > listing.indexOf('id="articles-index"') && h1At < listing.indexOf('id="article-view"'))) {
        fail('articles.html: the <h1> must be the listing heading, <h1>Articles</h1>, inside #articles-index');
    }
    if (countOccurrences(listing, '<main>') !== 1 || countOccurrences(listing, '</main>') !== 1 ||
        countOccurrences(listing, '<main>\n                <div id="articles-page" class="page-content active">') !== 1) {
        fail('articles.html: expected exactly one <main> element, opening on the active #articles-page');
    }
    const divOpens = (listing.match(/<div\b/g) || []).length;
    const divCloses = countOccurrences(listing, '</div>');
    if (divOpens !== divCloses) fail('articles.html: ' + divOpens + ' <div> opened but ' + divCloses + ' closed');
    // The head is the /articles entry of PAGE_META, decoded the same way the
    // page-heads.ts parity check above decodes it.
    const listingMeta = pageMeta.routes.filter(function (r) { return r.key === 'articles'; })[0];
    [
        ['title', '<title>' + escapeHtml(listingMeta.title) + '</title>'],
        ['description', '<meta name="description" content="' + escapeHtml(listingMeta.desc) + '">'],
        ['canonical', '<link rel="canonical" href="' + listingMeta.url + '">'],
        ['og:url', '<meta property="og:url" content="' + listingMeta.url + '">'],
        ['og:title', '<meta property="og:title" content="' + escapeHtml(listingMeta.title) + '">'],
        ['og:description', '<meta property="og:description" content="' + escapeHtml(listingMeta.desc) + '">'],
        ['twitter:url', '<meta property="twitter:url" content="' + listingMeta.url + '">'],
        ['twitter:title', '<meta property="twitter:title" content="' + escapeHtml(listingMeta.title) + '">'],
        ['twitter:description', '<meta property="twitter:description" content="' + escapeHtml(listingMeta.desc) + '">'],
        ['robots', '<meta name="robots" content="index, follow">'],
    ].forEach(function (pair) {
        if (countOccurrences(listing, pair[1]) !== 1) fail('articles.html: the ' + pair[0] + ' is not PAGE_META.articles; expected exactly one ' + pair[1]);
    });
    ['<title>', '<meta name="description"', '<link rel="canonical"', '<meta property="og:url"', '<meta property="og:title"',
     '<meta property="og:description"', '<meta property="twitter:url"', '<meta property="twitter:title"',
     '<meta property="twitter:description"', '<meta name="robots"'].forEach(function (tag) {
        if (countOccurrences(listing, tag) !== 1) fail('articles.html: expected exactly one ' + tag + ', found ' + countOccurrences(listing, tag));
    });
    const navList = listing.slice(listing.indexOf(T.navListOpen), listing.indexOf('</ul>', listing.indexOf(T.navListOpen)));
    if (countOccurrences(navList, 'class="active"') !== 1 || countOccurrences(navList, '<a href="/articles" class="active"') !== 1) {
        fail('articles.html: the nav must mark Articles, and only Articles, active');
    }
    // The listing is index.html's, byte for byte, apart from the extra pair.
    if (listingRegion(listing, 'articles.html') !== listingRegion(template, 'index.html').replace(LISTING_CLOSE_DOUBLED, LISTING_CLOSE + '\n')) {
        fail('articles.html: the listing differs from the one in index.html');
    }
    if (countOccurrences(listing, 'class="article-item"') !== ARTICLE_ORDER.length) {
        fail('articles.html: expected ' + ARTICLE_ORDER.length + ' article-item links, found ' + countOccurrences(listing, 'class="article-item"'));
    }
    const listingBreadcrumbs = ldBlocks(listing, 'articles.html').reduce(function (acc, b) { return acc + breadcrumbNodes(b.data).length; }, 0);
    if (listingBreadcrumbs !== 0) fail('articles.html: expected no BreadcrumbList, found ' + listingBreadcrumbs);
    if (countOccurrences(listing, 'data-prerendered') !== 0) fail('articles.html: carries data-prerendered, which marks an article document');
    pageOnclickTotal += assertOnclickCoverage(listing, 'articles.html (emitted page)');
    onclickAttrs(listing).forEach(function (o) {
        const err = onclickParses(o.attr);
        if (err) fail('articles.html: onclick attribute does not parse as JavaScript: ' + err + '. Attribute: ' + o.attr);
    });
    scriptContractChecked += assertScriptContract(listing, 'articles.html (emitted page)');
    internalLinksChecked += assertInternalLinks(listing, 'articles.html (emitted page)', linkRefs);
    // /articles is answered by this document now, not by the shell.
    idsByPath['/articles'] = idsIn(listing);
    emittedPages.push({ label: 'articles.html (emitted page)', html: listing });
    fs.writeFileSync(LISTING_OUT, listing, 'utf8');
    const listingSummary = 'Articles document passed: articles.html, ' + Buffer.byteLength(listing, 'utf8') + ' bytes, one <h1>Articles</h1> ' +
        'inside #articles-index, one <main> on the active #articles-page, no other route section, ' + divOpens + ' divs opened and closed, ' +
        'head equal to PAGE_META.articles, Articles active in the nav, the listing byte for byte from index.html with its ' +
        ARTICLE_ORDER.length + ' article links, no BreadcrumbList.';

    // ---- standalone pages ----
    //
    // Same template, same head needles, same inherited chrome as an article, and
    // none of the article furniture: the three cuts below remove the home
    // section, the whole articles page (listing, article view, back links, tool
    // CTA, related grid and prev/next bar) and about through terms, leaving the
    // nav, the theme control, the footer and the three core scripts. The page's
    // own content then goes in where those sections were.
    const sitemapSrc = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
    const standaloneNames = [];
    const standaloneFooterLinks = [];
    let standaloneMediaRefs = [];
    let standaloneEmitted = 0;

    STANDALONE_PAGES.forEach(function (sp) {
        const url = SITE + '/' + sp.slug;
        const escTitle = escapeHtml(sp.title);
        const escDesc = escapeHtml(sp.description);

        // ---- separation from everything article-shaped, asserted from source ----
        if (ARTICLE_ORDER.indexOf(sp.slug) !== -1) fail(sp.slug + ': a standalone page must not be in ARTICLE_ORDER');
        if (Object.prototype.hasOwnProperty.call(ARTICLE_META, sp.slug)) fail(sp.slug + ': a standalone page must not be in ARTICLE_META');
        if (Object.prototype.hasOwnProperty.call(HEADS, sp.slug)) fail(sp.slug + ': a standalone page must not be in article-heads.ts');
        if (byId[sp.slug]) fail(sp.slug + ': a standalone page must not be an article in js/articles.js');
        if (fs.existsSync(path.join(OUT_ROOT, sp.slug + '.html'))) {
            fail(sp.slug + ': articles/' + sp.slug + '.html exists; a standalone page is not an article');
        }
        if (validPages.indexOf(sp.slug) !== -1) {
            fail(sp.slug + ': "' + sp.slug + '" is in VALID_PAGES in js/core.js. A standalone page must stay out ' +
                 'of the router, or handleInitialURL hands it to showPage, which resets the head, and the ' +
                 '_redirects coupling check then demands a shell rewrite at /' + sp.slug + '.');
        }

        // ---- the page's own source must not touch the router ----
        // Plain hrefs only, except the exact onclick values the entry declares.
        // The permissive count must agree with the strict one, so no other
        // spelling of the attribute can slip past this.
        const allowedOnclick = sp.allowedOnclick || [];
        if (onclickOccurrences(sp.bodyHtml).length !== onclickAttrs(sp.bodyHtml).length) {
            fail(sp.slug + ': the page body carries an onclick attribute in a spelling the strict matcher does not read');
        }
        onclickAttrs(sp.bodyHtml).forEach(function (o) {
            if (allowedOnclick.indexOf(o.attr) === -1) {
                fail(sp.slug + ': the page body carries onclick="' + o.attr + '". Standalone pages use plain hrefs; inside ' +
                     '<main> an onclick is allowed only for the exact values listed in allowedOnclick (' +
                     (allowedOnclick.join(', ') || 'none') + ').');
            }
        });
        // onchange: none, except the five quiz toggles on a page with settingsPanel.
        const allowedOnchange = sp.settingsPanel ? QUIZ_TOGGLES.map(function (t) { return t.onchange; }) : [];
        if (onchangeOccurrences(sp.bodyHtml).length !== onchangeAttrs(sp.bodyHtml).length) {
            fail(sp.slug + ': the page body carries an onchange attribute in a spelling the strict matcher does not read');
        }
        onchangeAttrs(sp.bodyHtml).forEach(function (o) {
            if (allowedOnchange.indexOf(o.attr) === -1) {
                fail(sp.slug + ': the page body carries onchange="' + o.attr + '". Inside <main> an onchange is allowed only for ' +
                     'the quiz toggles on a page with settingsPanel (' + (allowedOnchange.join(', ') || 'none') + ').');
            }
        });
        if (/\bnavTo\(|\bnavToArticle\(|\bshowPage\(|\bshowArticle\(/.test(sp.bodyHtml)) {
            fail(sp.slug + ': the page body calls the SPA router. showArticle reads #article-view unguarded and ' +
                 'would throw on this document, and showPage would reset the head.');
        }

        // ---- JSON-LD: its own WebPage and a two-step trail ----
        const schemaOpts = sp.schema || {};
        const pageSchema = {
            '@context': 'https://schema.org',
            '@type': 'WebPage',
            'name': sp.title,
            'headline': sp.h1,
            'description': sp.description,
            'url': url,
            'inLanguage': schemaOpts.inLanguage || 'en',
            'isAccessibleForFree': true,
            'isPartOf': { '@type': 'WebSite', 'name': 'Cyrilica', 'url': SITE },
            'publisher': {
                '@type': 'Organization', 'name': 'Cyrilica', 'url': SITE,
                'logo': { '@type': 'ImageObject', 'url': SITE + '/favicon.svg' },
            },
            'datePublished': sp.published,
            'dateModified': sp.modified,
            'audience': { '@type': 'EducationalAudience', 'educationalRole': 'teacher' },
            'about': {
                '@type': 'Thing',
                'name': schemaOpts.aboutName || 'Russian alphabet',
                'description': schemaOpts.aboutDescription || 'The 33 letters of the Russian Cyrillic alphabet',
            },
        };
        // Deleting rather than building conditionally keeps every other key in
        // its existing position, so a page with the defaults emits the same bytes.
        if (schemaOpts.audience === false) delete pageSchema.audience;
        const breadcrumbHomeName = sp.breadcrumbHomeName || 'Home';
        const breadcrumbSchema = {
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            'itemListElement': [
                { '@type': 'ListItem', 'position': 1, 'name': breadcrumbHomeName, 'item': SITE },
                { '@type': 'ListItem', 'position': 2, 'name': sp.breadcrumbName, 'item': url },
            ],
        };
        // Ids deliberately unlike the article ones: removeArticleSchema() in
        // core.js deletes #article-schema and #breadcrumb-schema and resets the
        // head. It cannot run on this document, and these ids put a second lock
        // on that door.
        const schemaScripts =
            '    <script id="page-schema" type="application/ld+json">' + JSON.stringify(pageSchema) + '</script>\n' +
            '    <script id="page-breadcrumb-schema" type="application/ld+json">' + JSON.stringify(breadcrumbSchema) + '</script>\n';

        // ---- quizPage: validate the answer table and strings, then serialise ----
        //
        // standalone-pages.js is the only home of a page's answer table and
        // runtime strings; js/core.js reads them as window.QUIZ_PAGE. Everything
        // below is checked against what core.js itself does: acceptedAnswers is
        // the display value plus `accept`, lowercased, compared after trim and
        // toLowerCase, and quizString fills {placeholders}.
        let quizPageScript = '';
        if (sp.quizPage) {
            const qp = sp.quizPage;
            const answers = qp.answers || {};
            const strings = qp.strings || {};
            Object.keys(qp).forEach(function (k) {
                if (k !== 'answers' && k !== 'strings') fail(sp.slug + ': quizPage has an unknown key "' + k + '"; core.js reads only answers and strings');
            });
            if (!Array.isArray(sp.groupTitles) || sp.groupTitles.length !== STUDY_GROUPS.length) {
                fail(sp.slug + ': a page with quizPage must list ' + STUDY_GROUPS.length + ' groupTitles');
            }
            Object.keys(answers).forEach(function (ch) {
                if (!LETTER_INFO[ch]) fail(sp.slug + ': quizPage.answers has "' + ch + '", which is not a CYRILLIC_DATA letter');
                Object.keys(answers[ch]).forEach(function (k) {
                    if (k !== 'show' && k !== 'accept') fail(sp.slug + ': quizPage.answers["' + ch + '"] has an unknown key "' + k + '"');
                });
                if (answers[ch].accept !== undefined && !Array.isArray(answers[ch].accept)) fail(sp.slug + ': quizPage.answers["' + ch + '"].accept must be an array');
            });
            const displayOf = function (ch) {
                return answers[ch] && typeof answers[ch].show === 'string' ? answers[ch].show : LETTER_INFO[ch].roman;
            };
            // One source: a page never repeats a shared variant.
            Object.keys(answers).forEach(function (ch) {
                (answers[ch].accept || []).forEach(function (v) {
                    if (variantsOf(ch).indexOf(v) !== -1) {
                        fail(sp.slug + ': quizPage.answers["' + ch + '"] accepts ' + JSON.stringify(v) +
                             ', which ANSWER_VARIANTS in core.js already gives every page; keep it in one place');
                    }
                });
            });
            const acceptedOf = Object.create(null);
            RUSSIAN_LETTERS.forEach(function (ch) {
                const own = answers[ch] && answers[ch].accept ? answers[ch].accept : [];
                acceptedOf[ch] = [displayOf(ch)].concat(own, variantsOf(ch));
            });
            assertAnswerTable(sp.slug, acceptedOf);
            // Strings: only keys core.js renders, each with exactly the English
            // placeholders, so nothing is left unfilled and nothing is dropped.
            const placeholders = function (t) { return (t.match(/\{[a-zA-Z]+\}/g) || []).sort().join(','); };
            Object.keys(strings).forEach(function (k) {
                if (!Object.prototype.hasOwnProperty.call(QUIZ_STRINGS_EN, k)) {
                    fail(sp.slug + ': quizPage.strings has "' + k + '", which is not a key of QUIZ_STRINGS_EN in core.js');
                }
                if (typeof strings[k] !== 'string') fail(sp.slug + ': quizPage.strings.' + k + ' must be a string');
                if (placeholders(strings[k]) !== placeholders(QUIZ_STRINGS_EN[k])) {
                    fail(sp.slug + ': quizPage.strings.' + k + ' has placeholders [' + placeholders(strings[k]) +
                         '] but the English default has [' + placeholders(QUIZ_STRINGS_EN[k]) + ']');
                }
            });
            if (sp.chrome && sp.chrome.themeLabel !== undefined && strings.themeToDark !== undefined && sp.chrome.themeLabel !== strings.themeToDark) {
                fail(sp.slug + ': chrome.themeLabel differs from quizPage.strings.themeToDark; core.js sets the second on boot');
            }
            const json = JSON.stringify(qp);
            // Inline in a <script>: a "<" could open </script> early.
            if (json.indexOf('<') !== -1) fail(sp.slug + ': the serialised quizPage contains "<"');
            quizPageScript = '    <script>window.QUIZ_PAGE = ' + json + ';</script>\n';
            sp.__displayOf = displayOf;
            sp.__acceptedCount = RUSSIAN_LETTERS.reduce(function (n, ch) { return n + acceptedOf[ch].length; }, 0);
        }

        // ---- assemble ----
        let page = template;
        page = replaceOnce(page, T.htmlLang, '<html lang="' + (sp.lang || 'en') + '">', sp.slug + '/html lang');
        page = replaceOnce(page, T.title, '<title>' + escTitle + '</title>', sp.slug + '/title');
        page = replaceOnce(page, T.desc, '<meta name="description" content="' + escDesc + '">', sp.slug + '/description');
        // hreflang alternates, straight after the canonical, the same position the
        // edge function uses on the homepage.
        const alternateTags = (sp.alternates || []).map(function (a) {
            return '<link rel="alternate" hreflang="' + a.hreflang + '" href="' + a.href + '">';
        });
        page = replaceOnce(page, T.canonical, '<link rel="canonical" href="' + url + '">' +
            alternateTags.map(function (t) { return '\n    ' + t; }).join(''), sp.slug + '/canonical');
        sp.__alternateTags = alternateTags;
        page = replaceOnce(page, T.ogUrl, '<meta property="og:url" content="' + url + '">', sp.slug + '/og:url');
        page = replaceOnce(page, T.ogTitle, '<meta property="og:title" content="' + escTitle + '">', sp.slug + '/og:title');
        page = replaceOnce(page, T.ogDesc, '<meta property="og:description" content="' + escDesc + '">', sp.slug + '/og:description');
        page = replaceOnce(page, T.twUrl, '<meta property="twitter:url" content="' + url + '">', sp.slug + '/twitter:url');
        page = replaceOnce(page, T.twTitle, '<meta property="twitter:title" content="' + escTitle + '">', sp.slug + '/twitter:title');
        page = replaceOnce(page, T.twDesc, '<meta property="twitter:description" content="' + escDesc + '">', sp.slug + '/twitter:description');
        page = replaceOnce(page, T.adTail, schemaScripts + quizPageScript + T.adTail, sp.slug + '/schema');
        // data-standalone, never data-prerendered: that attribute means "an
        // article is already painted here" and is read by handleInitialURL.
        page = replaceOnce(page, T.body, '<body data-standalone="' + sp.slug + '">', sp.slug + '/body marker');
        // No nav entry, so Home simply loses its active state and nothing gains it.
        // A page with its own chrome replaces the whole nav list below instead.
        if (!sp.chrome) {
            page = replaceOnce(page, T.navHome,
                '<li><a href="/" onclick="navTo(event, \'home\', null)">Home</a></li>',
                sp.slug + '/nav home');
        }

        page = cutBetween(page, '                <!-- HOME PAGE -->', '                <!-- ARTICLES PAGE -->', sp.slug + '/strip home');
        page = cutBetween(page, '                <!-- ARTICLES PAGE -->', '                <!-- ABOUT PAGE -->', sp.slug + '/strip articles page');
        page = cutBetween(page, '                <!-- ABOUT PAGE -->', FOOTER_TAIL, sp.slug + '/strip about through terms');
        // The container id is never "<slug>-page": handleInitialURL looks up
        // getElementById(pageName + '-page') for /<slug> and would hand the
        // document to showPage if it found one.
        const containerOpen = '<div id="' + sp.slug + '-content" class="page-content active">';
        page = replaceOnce(page, FOOTER_TAIL,
            '\n                <main>\n' +
            '                ' + containerOpen + '\n' +
            sp.bodyHtml + '\n' +
            '                </div>\n' +
            '                </main>' + FOOTER_TAIL,
            sp.slug + '/main');
        // The page's own scripts, directly after the three core scripts.
        if (sp.pageScripts) page = replaceOnce(page, PAGE_SCRIPT_AFTER, pageScriptRun(sp), sp.slug + '/page scripts');

        // ---- chrome: a page in another language replaces the English chrome ----
        //
        // The nav list, the logo link, the theme and menu labels and the footer.
        // The logo keeps its Л confetti span untouched; only its link changes, to
        // a plain href with no router call.
        if (sp.chrome) {
            const ch = sp.chrome;
            const navAt = page.indexOf(T.navListOpen);
            const navEnd = page.indexOf('</ul>', navAt);
            if (countOccurrences(page, T.navListOpen) !== 1 || navEnd === -1) fail(sp.slug + ': could not locate the nav list to replace');
            page = page.slice(0, navAt + T.navListOpen.length) + '\n' + ch.navItems + '\n            ' + page.slice(navEnd);
            page = replaceOnce(page, T.logoOpen, '<a href="' + ch.logoHref + '" class="nav-logo notranslate" translate="no">', sp.slug + '/logo');
            page = replaceOnce(page, T.themeLabel, 'aria-label="' + escapeHtml(ch.themeLabel) + '" aria-pressed="false"', sp.slug + '/theme label');
            page = replaceOnce(page, T.menuLabel, 'aria-label="' + escapeHtml(ch.menuLabel) + '" aria-controls="nav-links"', sp.slug + '/menu label');
            const fAt = page.indexOf(T.footerOpen);
            const fEnd = page.indexOf(T.footerClose);
            if (countOccurrences(page, T.footerOpen) !== 1 || countOccurrences(page, T.footerClose) !== 1 || fEnd < fAt) {
                fail(sp.slug + ': could not locate the footer to replace');
            }
            page = page.slice(0, fAt + T.footerOpen.length) + '\n' + ch.footerHtml + '\n    ' + page.slice(fEnd);
            // Nothing of the English chrome may survive.
            ['All rights reserved', 'aria-label="Switch to the dark theme"', 'aria-label="Menu"', 'navTo('].forEach(function (needle) {
                if (countOccurrences(page, needle) !== 0) fail(sp.slug + ': English chrome survived the replacement: ' + needle);
            });
        }

        // ---- head assertions on the emitted bytes ----
        const expectHead = [
            ['title', '<title>' + escTitle + '</title>'],
            ['description', '<meta name="description" content="' + escDesc + '">'],
            ['canonical', '<link rel="canonical" href="' + url + '">'],
            ['robots', '<meta name="robots" content="index, follow">'],
        ];
        expectHead.forEach(function (pair) {
            const n = countOccurrences(page, pair[1]);
            if (n !== 1) fail(sp.slug + ': expected exactly 1 ' + pair[0] + ' tag ' + JSON.stringify(pair[1]) + ', found ' + n);
        });
        if (countOccurrences(page, 'noindex') !== 0) fail(sp.slug + ': the emitted page carries noindex; it must be indexable');

        // ---- body assertions ----
        // The page's one visible <h1>, bare, or as the subtitle of a
        // homepage-style header (/es). The <h1 count below stays at exactly one.
        const h1Text = escapeHtml(sp.h1);
        const h1Found = countOccurrences(page, '<h1>' + h1Text + '</h1>') + countOccurrences(page, '<h1 class="subtitle">' + h1Text + '</h1>');
        if (h1Found !== 1) {
            fail(sp.slug + ': expected exactly one <h1>' + sp.h1 + '</h1> (bare or class="subtitle") in the emitted page, found ' + h1Found);
        }
        if (countOccurrences(page, sp.keySentence) !== 1) {
            fail(sp.slug + ': the key sentence is not in the emitted raw HTML exactly once: ' + JSON.stringify(sp.keySentence));
        }
        // Parsed out of the emitted bytes, not compared against containerOpen:
        // asserting the generator's own string against itself could never catch
        // the active class being dropped.
        const containerRe = new RegExp('<div id="' + sp.slug + '-content" class="([^"]*)">', 'g');
        const containerMatches = page.match(containerRe) || [];
        if (containerMatches.length !== 1) {
            fail(sp.slug + ': expected exactly one <div id="' + sp.slug + '-content" class="...">, found ' + containerMatches.length);
        }
        const containerClasses = /class="([^"]*)"/.exec(containerMatches[0])[1].split(/\s+/);
        if (containerClasses.indexOf('page-content') === -1 || containerClasses.indexOf('active') === -1) {
            fail(sp.slug + ': #' + sp.slug + '-content carries class="' + containerClasses.join(' ') +
                 '". It must have both page-content and active: .page-content is display:none without active, ' +
                 'so the page would render blank with JavaScript off, which is the one thing it exists to avoid.');
        }
        if (countOccurrences(page, 'id="' + sp.slug + '-page"') !== 0) {
            fail(sp.slug + ': the emitted page contains id="' + sp.slug + '-page", which handleInitialURL would hand to showPage');
        }
        const h1s = countOccurrences(page, '<h1');
        if (h1s !== 1) fail(sp.slug + ': expected exactly one <h1>, found ' + h1s);
        if (countOccurrences(page, '<main>') !== 1 || countOccurrences(page, '</main>') !== 1) {
            fail(sp.slug + ': expected exactly one <main> element');
        }

        // ---- no article furniture, no other route's section ----
        ['article-content', 'article-title', 'related-articles-section', 'prev-article', 'next-article',
         'home-page', 'articles-page', 'articles-index', 'article-view', 'about-page', 'settings-page',
         'contact-page', 'privacy-page', 'terms-page', 'reference-container'].forEach(function (id) {
            // A page that declares quizPage carries the quiz, and core.js finds the
            // study groups by this id. Every other id stays banned for every page.
            if (id === 'reference-container' && sp.quizPage) return;
            if (page.indexOf('id="' + id + '"') !== -1) fail(sp.slug + ': the emitted page still contains id="' + id + '"');
        });

        // ---- quiz parity: a page with quizPage carries the whole quiz ----
        if (sp.quizPage) {
            QUIZ_IDS.forEach(function (id) {
                const n = countOccurrences(page, 'id="' + id + '"');
                // No settings-btn: it opens the English Settings page. A page
                // with settingsPanel has its own panel instead.
                const want = id === 'settings-btn' ? 0 : 1;
                if (n !== want) fail(sp.slug + ': expected ' + want + ' id="' + id + '", found ' + n);
            });
            const classAttrs = page.match(/\sclass="[^"]*"/g) || [];
            const charRef = classAttrs.filter(function (c) { return c.slice(8, -1).split(/\s+/).indexOf('char-reference') !== -1; }).length;
            if (charRef !== 1) fail(sp.slug + ': expected exactly one element with class char-reference, found ' + charRef);
            assertStudyGroups(page, sp.slug, STUDY_GROUPS.map(function (g, i) {
                return { key: g.key, title: sp.groupTitles[i], letters: g.letters, romans: g.letters.map(sp.__displayOf) };
            }), false);
            // A same-page fragment link pushes a history entry, and core.js's
            // popstate handler would send the next Back press to the English
            // homepage, because this document has no section for it.
            const quizMain = page.slice(page.indexOf('<main>'), page.indexOf('</main>'));
            if (/href\s*=\s*["']#/.test(quizMain)) fail(sp.slug + ': <main> contains a same-page fragment link (href="#...")');
            // Translation guards: the quiz letter, and every Cyrillic letter in
            // <main> inside an element with translate="no" and class notranslate.
            // Outside the quiz's own grids and letter that element must also be
            // lang="ru", which is what ru() in standalone-pages.js emits.
            assertQuizLetterGuards(page, sp.slug);
            assertAnswerInput(page, sp.slug);
            assertQuizA11y(page, sp.slug);
            assertMainCyrillicGuards(quizMain, sp);
        }
        // A page with letter tools of its own opts into the same translation
        // guard check. A quiz page already ran it above.
        if (sp.guardedLetterTools && !sp.quizPage) {
            assertMainCyrillicGuards(page.slice(page.indexOf('<main>'), page.indexOf('</main>')), sp);
        }
        // The Russian keyboard: its markup on the page that loads its script, and nowhere else.
        if ((sp.pageScripts || []).indexOf(KEYBOARD_PAGE_SCRIPT) !== -1) {
            sp.__keyboardKeys = assertKeyboardPage(page, sp, keyboardScript.table, ANSWER_INPUT_ATTRS);
        } else if (countOccurrences(page, 'russian-keyboard-app') !== 0) {
            fail(sp.slug + ': carries the keyboard markup without loading ' + KEYBOARD_PAGE_SCRIPT);
        }

        // ---- settings panel: one closed <details> between the two quiz cards ----
        const PANEL_OPEN = '<details class="quiz-settings" id="quiz-settings">';
        if (sp.settingsPanel) {
            if (!sp.quizPage) fail(sp.slug + ': settingsPanel needs quizPage');
            if (countOccurrences(page, 'id="quiz-settings"') !== 1 || countOccurrences(page, PANEL_OPEN) !== 1) {
                fail(sp.slug + ': expected exactly one ' + PANEL_OPEN + ' (closed by default, no open attribute)');
            }
            // Placed after the selection card closes and directly before
            // #quiz-container, so it sits under Empezar before a session and
            // above the quiz card during one.
            const cardAt = page.indexOf('<div class="card char-reference">');
            const panelAt = page.indexOf(PANEL_OPEN);
            const panelEnd = page.indexOf('</details>', panelAt);
            const quizAt = page.indexOf('<div id="quiz-container">');
            const between = page.slice(cardAt, panelAt);
            if (cardAt === -1 || panelEnd === -1 || quizAt === -1 || !(cardAt < panelAt && panelAt < quizAt)) {
                fail(sp.slug + ': #quiz-settings must come after the char-reference card and before #quiz-container');
            }
            if (countOccurrences(between, '<div') !== countOccurrences(between, '</div>')) {
                fail(sp.slug + ': #quiz-settings must follow the char-reference card, not sit inside it');
            }
            if (page.slice(panelEnd + '</details>'.length, quizAt).trim() !== '') {
                fail(sp.slug + ': #quiz-settings must be directly followed by #quiz-container');
            }
            const panel = page.slice(panelAt, panelEnd);
            if (countOccurrences(panel, '<details') !== 1 || countOccurrences(panel, '<summary') !== 1) {
                fail(sp.slug + ': #quiz-settings must hold one <summary> and no nested <details>');
            }
            QUIZ_TOGGLES.forEach(function (t) {
                const tag = openingTagWithId(page, t.id, sp.slug);
                if (panel.indexOf(tag) === -1) fail(sp.slug + ': #' + t.id + ' must be inside #quiz-settings');
                if (!/\stype="checkbox"/.test(tag)) fail(sp.slug + ': #' + t.id + ' must be type="checkbox", found ' + tag);
                if (countOccurrences(tag, 'onchange="' + t.onchange + '"') !== 1) {
                    fail(sp.slug + ': #' + t.id + ' must carry onchange="' + t.onchange + '" exactly as index.html does, found ' + tag);
                }
                const named = /\saria-labelledby="([^"]+)"/.exec(tag);
                if (!named) fail(sp.slug + ': #' + t.id + ' needs aria-labelledby pointing at its setting-label');
                const labelTag = openingTagWithId(page, named[1], sp.slug);
                if (!/\sclass="setting-label"/.test(labelTag)) fail(sp.slug + ': #' + named[1] + ' (the label of #' + t.id + ') must be the setting-label element');
            });
            if (countOccurrences(page, 'darkmode-toggle') !== 0) fail(sp.slug + ': carries darkmode-toggle; the theme stays in the nav');
            sp.__toggles = QUIZ_TOGGLES.length;
        } else if (countOccurrences(page, 'id="quiz-settings"') !== 0) {
            fail(sp.slug + ': carries #quiz-settings without settingsPanel');
        }
        ['data-prerendered', 'class="article-item"', 'related-article-card', 'navigateArticle('].forEach(function (needle) {
            if (page.indexOf(needle) !== -1) fail(sp.slug + ': the emitted page contains article-only markup: ' + needle);
        });

        // ---- embedded media ----
        standaloneMediaRefs = standaloneMediaRefs.concat(
            assertStandaloneMedia(page, sp.slug + ' (standalone page)'));

        // ---- JSON-LD assertions, by parsing rather than grepping ----
        const spBlocks = ldBlocks(page, sp.slug + ' (emitted page)');
        const byLdId = {};
        spBlocks.forEach(function (b) { if (b.id) byLdId[b.id] = b; });
        if (!byLdId['page-schema']) fail(sp.slug + ': no script with id="page-schema"');
        if (!byLdId['page-breadcrumb-schema']) fail(sp.slug + ': no script with id="page-breadcrumb-schema"');
        if (byLdId['page-schema'].data['@type'] !== 'WebPage') fail(sp.slug + ': page-schema is not a WebPage');
        if (byLdId['page-schema'].data.url !== url) fail(sp.slug + ': page-schema url is ' + byLdId['page-schema'].data.url + ', expected ' + url);
        if (byLdId['page-schema'].data.dateModified !== sp.modified) {
            fail(sp.slug + ': page-schema dateModified is ' + byLdId['page-schema'].data.dateModified + ', expected ' + sp.modified);
        }
        const spBreadcrumbs = spBlocks.reduce(function (acc, b) { return acc.concat(breadcrumbNodes(b.data)); }, []);
        if (spBreadcrumbs.length !== 1) fail(sp.slug + ': expected exactly one BreadcrumbList, found ' + spBreadcrumbs.length);
        const trail = spBreadcrumbs[0].itemListElement || [];
        if (trail.length !== 2) fail(sp.slug + ': expected a two-step breadcrumb trail, found ' + trail.length);
        if (trail[0].name !== breadcrumbHomeName || trail[0].item !== SITE) fail(sp.slug + ': breadcrumb step 1 is not ' + breadcrumbHomeName + ' -> ' + SITE);
        if (trail[1].name !== sp.breadcrumbName || trail[1].item !== url) {
            fail(sp.slug + ': breadcrumb step 2 is not ' + sp.breadcrumbName + ' -> ' + url);
        }
        const bcInBreadcrumbScript = breadcrumbNodes(byLdId['page-breadcrumb-schema'].data).length;
        if (bcInBreadcrumbScript !== 1) fail(sp.slug + ': the BreadcrumbList is not inside id="page-breadcrumb-schema"');

        // ---- the sitemap must agree with the source dates ----
        const locNeedle = '<loc>' + url + '</loc>';
        if (countOccurrences(sitemapSrc, locNeedle) !== 1) {
            fail(sp.slug + ': sitemap.xml must contain exactly one ' + locNeedle);
        }
        const entryAt = sitemapSrc.indexOf(locNeedle);
        const entryEnd = sitemapSrc.indexOf('</url>', entryAt);
        const lastmodMatch = /<lastmod>([^<]*)<\/lastmod>/.exec(sitemapSrc.slice(entryAt, entryEnd));
        if (!lastmodMatch) fail(sp.slug + ': the sitemap entry for ' + url + ' has no lastmod');
        if (lastmodMatch[1] !== sp.modified) {
            fail(sp.slug + ': sitemap lastmod is ' + lastmodMatch[1] + ' but the page says modified ' + sp.modified +
                 '. The JSON-LD dateModified and the sitemap lastmod must be the same date.');
        }

        // ---- inherited chrome, same rules as an article ----
        if (countOccurrences(page, 'window.FOLLOW_SYSTEM_THEME = ') !== 1) fail(sp.slug + ': the pre-paint theme snippet is missing from the emitted page');
        if (countOccurrences(page, '<button class="theme-toggle" id="theme-toggle"') !== 1) fail(sp.slug + ': the header theme toggle is missing from the emitted page');
        pageOnclickTotal += assertOnclickCoverage(page, sp.slug + ' (standalone page)');
        onclickAttrs(page).forEach(function (o) {
            const err = onclickParses(o.attr);
            if (err) fail(sp.slug + ': onclick attribute in the emitted page does not parse as JavaScript: ' + err + '. Attribute: ' + o.attr);
        });
        const mainOpenAt = page.indexOf('<main>');
        const mainBlock = page.slice(mainOpenAt, page.indexOf('</main>'));
        if (onclickOccurrences(mainBlock).length !== onclickAttrs(mainBlock).length) {
            fail(sp.slug + ': the emitted page body carries an onclick in a spelling the strict matcher does not read');
        }
        onclickAttrs(mainBlock).forEach(function (o) {
            if (allowedOnclick.indexOf(o.attr) === -1) fail(sp.slug + ': the emitted page body carries onclick="' + o.attr + '", which is not in allowedOnclick');
        });
        if (onchangeOccurrences(mainBlock).length !== onchangeAttrs(mainBlock).length) {
            fail(sp.slug + ': the emitted page body carries an onchange in a spelling the strict matcher does not read');
        }
        onchangeAttrs(mainBlock).forEach(function (o) {
            if (allowedOnchange.indexOf(o.attr) === -1) fail(sp.slug + ': the emitted page body carries onchange="' + o.attr + '", which is not allowed');
        });
        if (sp.settingsPanel && onchangeAttrs(mainBlock).length !== QUIZ_TOGGLES.length) {
            fail(sp.slug + ': expected ' + QUIZ_TOGGLES.length + ' onchange attributes in <main>, found ' + onchangeAttrs(mainBlock).length);
        }
        scriptContractChecked += assertScriptContract(page, sp.slug + ' (standalone page)');
        internalLinksChecked += assertInternalLinks(page, sp.slug + ' (standalone page)', linkRefs);
        idsByPath['/' + sp.slug] = idsIn(page);
        emittedPages.push({ label: sp.slug + ' (standalone page)', html: page, slug: sp.slug,
                            lang: sp.lang || 'en', customFooter: !!sp.chrome });

        fs.writeFileSync(path.join(ROOT, sp.slug + '.html'), page, 'utf8');
        standaloneNames.push(sp.slug + '.html');
        if ((sp.inbound || 'footer') === 'footer') {
            standaloneFooterLinks.push('<a href="/' + sp.slug + '">' + sp.breadcrumbName + '</a>');
        }
        standaloneEmitted += 1;
    });

    // ---- the inbound links, in the shell and in every emitted document ----
    //
    // inbound 'footer' (the default): a standalone page has no nav entry, so the
    // footer link and the one contextual link on the About page are how a reader
    // and a crawler reach it. The link markup is derived from the page's own slug
    // and breadcrumb name. A page with its own chrome has its own footer, so
    // there the check is for exactly one href to the page instead.
    //
    // inbound 'language': a page in another language, linked from the footer of
    // every English document and once from the homepage (see below).
    const aboutStart = template.indexOf('<div id="about-page"');
    const aboutEnd = template.indexOf('<!-- SETTINGS PAGE -->');
    if (aboutStart === -1 || aboutEnd === -1 || aboutEnd < aboutStart) fail('index.html: could not locate the About page section');
    const aboutSection = template.slice(aboutStart, aboutEnd);
    const footerOf = function (html) { return html.slice(html.indexOf('<footer>'), html.indexOf('</footer>')); };
    let footerLinkIndex = 0;
    let languageFooters = 0;
    const languageEntries = [];
    STANDALONE_PAGES.forEach(function (sp) {
        const inbound = sp.inbound || 'footer';
        const href = 'href="/' + sp.slug + '"';
        if (inbound === 'footer') {
            const footerLink = standaloneFooterLinks[footerLinkIndex++];
            if (countOccurrences(template, footerLink) !== 1) {
                fail('index.html: expected exactly one footer link ' + footerLink);
            }
            if (countOccurrences(notFoundSrc, footerLink) !== 1) {
                fail('404.html: expected exactly one footer link ' + footerLink);
            }
            if (countOccurrences(aboutSection, href) !== 1) {
                fail('index.html: expected exactly one contextual link to /' + sp.slug + ' on the About page');
            }
            emittedPages.forEach(function (rec) {
                if (rec.customFooter) {
                    if (countOccurrences(footerOf(rec.html), href) !== 1) {
                        fail(rec.label + ': expected exactly one ' + href + ' in its own footer');
                    }
                } else if (countOccurrences(rec.html, footerLink) !== 1) {
                    fail(rec.label + ': expected exactly one footer link ' + footerLink);
                }
            });
        } else if (inbound === 'language') {
            // A page in another language (/es): a quiet footer link on every
            // English document, and one homepage link shown only to browsers
            // whose primary language matches. Nothing else links to it.
            if (!sp.footerLabel || !sp.inboundLabel) fail(sp.slug + ': inbound "language" needs footerLabel and inboundLabel');
            const lang = sp.lang || 'en';
            const footerLink = '<a href="/' + sp.slug + '" hreflang="' + lang + '" lang="' + lang + '">' + sp.footerLabel + '</a>';
            const suggestLink = '<p class="lang-suggest"><a href="/' + sp.slug + '" hreflang="' + lang + '" lang="' + lang + '">' + sp.inboundLabel + '</a></p>';
            const homeStart = template.indexOf('<div id="home-page"');
            const homeEnd = template.indexOf('<!-- ARTICLES PAGE -->');
            if (homeStart === -1 || homeEnd === -1 || homeEnd < homeStart) fail('index.html: could not locate the home section');
            // index.html: the footer link once, in its footer; the suggestion
            // once, in the home section; no other link to the page.
            if (countOccurrences(footerOf(template), footerLink) !== 1 || countOccurrences(template, footerLink) !== 1) {
                fail('index.html: expected exactly one ' + footerLink + ', in the footer');
            }
            if (countOccurrences(template.slice(homeStart, homeEnd), suggestLink) !== 1 || countOccurrences(template, 'class="lang-suggest"') !== 1) {
                fail('index.html: expected exactly one ' + suggestLink + ', in the home section');
            }
            if (countOccurrences(template, href) !== 2) {
                fail('index.html: expected exactly two ' + href + ' (the footer link and the homepage suggestion), found ' + countOccurrences(template, href));
            }
            if (countOccurrences(aboutSection, href) !== 0) fail('index.html: the About page links to /' + sp.slug + ', whose inbound mode is language');
            // 404.html: the footer link once and nothing else.
            if (countOccurrences(footerOf(notFoundSrc), footerLink) !== 1 || countOccurrences(notFoundSrc, href) !== 1) {
                fail('404.html: expected exactly one ' + footerLink + ', in the footer, and no other ' + href);
            }
            // Every other English document: the footer link once, nothing else.
            // The page itself does not link to itself from its footer.
            emittedPages.forEach(function (rec) {
                if (rec.slug === sp.slug) {
                    if (countOccurrences(footerOf(rec.html), href) !== 0) fail(rec.label + ': links to itself from its own footer');
                } else if ((rec.lang || 'en') === 'en') {
                    if (countOccurrences(footerOf(rec.html), footerLink) !== 1 || countOccurrences(rec.html, href) !== 1) {
                        fail(rec.label + ': expected exactly one ' + footerLink + ', in the footer, and no other ' + href);
                    }
                    languageFooters += 1;
                }
                if (countOccurrences(rec.html, 'class="lang-suggest"') !== 0) fail(rec.label + ': carries the homepage-only lang-suggest link');
            });
            languageEntries.push({ slug: sp.slug, footerLink: footerLink });
        } else {
            fail(sp.slug + ': inbound must be "footer" or "language", found ' + JSON.stringify(inbound));
        }
    });

    // ---- the language reveal (with inbound 'language') ----
    //
    // The pre-paint script in index.html puts lang-es on <html> when the
    // browser's primary language is Spanish, and css/styles.css shows
    // .lang-suggest only then. The script is part of the template, so every
    // emitted page carries it; that is harmless only while html.lang-es is used
    // by the .lang-suggest rule alone and no page but the homepage has that
    // element (asserted above). 404.html needs neither.
    const LANG_REVEAL = "document.documentElement.classList.add('lang-es')";
    let revealPages = 0;
    if (languageEntries.length) {
        if (countOccurrences(template, LANG_REVEAL) !== 1) fail('index.html: expected the language reveal exactly once in the pre-paint script');
        const themeEnd = template.indexOf('})();', template.indexOf('window.FOLLOW_SYSTEM_THEME = '));
        const revealAt = template.indexOf(LANG_REVEAL);
        const scriptEnd = template.indexOf('</script>', template.indexOf('window.FOLLOW_SYSTEM_THEME = '));
        if (!(themeEnd !== -1 && themeEnd < revealAt && revealAt < scriptEnd)) {
            fail('index.html: the language reveal must sit after the theme script, inside the same <script>, outside the part 404.html must match');
        }
        if (countOccurrences(notFoundSrc, LANG_REVEAL) !== 0) fail('404.html: carries the language reveal; it has no lang-suggest link');
        emittedPages.forEach(function (rec) {
            if (countOccurrences(rec.html, 'window.FOLLOW_SYSTEM_THEME = ') === 1) {
                if (countOccurrences(rec.html, LANG_REVEAL) !== 1) fail(rec.label + ': expected the inherited language reveal exactly once');
                revealPages += 1;
            }
        });
        const cssSrc = fs.readFileSync(path.join(ROOT, 'css', 'styles.css'), 'utf8');
        if (countOccurrences(cssSrc, 'html.lang-es') !== 1 || countOccurrences(cssSrc, 'html.lang-es .lang-suggest {') !== 1) {
            fail('css/styles.css: html.lang-es must appear exactly once, in the .lang-suggest rule (found ' + countOccurrences(cssSrc, 'html.lang-es') + ')');
        }
        if (countOccurrences(cssSrc, '.lang-suggest {\n            display: none;') !== 1) fail('css/styles.css: .lang-suggest must be hidden by default (display: none)');
    }
    // The always-visible homepage line is retired everywhere.
    [['index.html', template], ['404.html', notFoundSrc]].concat(emittedPages.map(function (r) { return [r.label, r.html]; })).forEach(function (d) {
        if (countOccurrences(d[1], 'lang-switch') !== 0) fail(d[0] + ': still carries the retired lang-switch line');
    });

    // ---- logo translation guards ----
    //
    // The Cyrilica logo is a word with a Cyrillic Л in it, so a page translator
    // transliterates it ("CYRILICA") or translates its pieces. Every copy of the
    // logo carries notranslate and translate="no", and every Л span lang="ru":
    // the nav logo on index.html, 404.html and every emitted page, and each
    // logo-display (the homepage's, and any a page adds). wantDisplays is the
    // exact number of logo-display elements a document must carry, or null when
    // only their guard is checked.
    const NAV_LOGO_GUARD = 'class="nav-logo notranslate" translate="no"';
    const LOGO_DISPLAY_GUARD = 'class="logo-display notranslate" translate="no"';
    let logosChecked = 0;
    function assertLogoGuards(html, label, wantDisplays) {
        const navs = countOccurrences(html, 'class="nav-logo');
        const navsGuarded = countOccurrences(html, NAV_LOGO_GUARD);
        if (navs !== 1 || navsGuarded !== 1) {
            fail(label + ': expected exactly one nav logo, opening with ' + NAV_LOGO_GUARD + ' (found ' + navs + ' nav logo(s), ' + navsGuarded + ' guarded)');
        }
        const displays = countOccurrences(html, 'class="logo-display');
        const displaysGuarded = countOccurrences(html, LOGO_DISPLAY_GUARD);
        if (displaysGuarded !== displays || (wantDisplays !== null && displays !== wantDisplays)) {
            fail(label + ': expected ' + (wantDisplays === null ? 'every' : wantDisplays) + ' logo-display, each opening with ' + LOGO_DISPLAY_GUARD +
                 ' (found ' + displays + ', ' + displaysGuarded + ' guarded)');
        }
        const spans = countOccurrences(html, 'class="letter-l"');
        const spansRu = countOccurrences(html, 'class="letter-l" lang="ru"');
        if (spans !== 1 + displays || spansRu !== spans) {
            fail(label + ': every Л span (class="letter-l") must carry lang="ru"; found ' + spansRu + ' of ' + spans + ' for ' + (1 + displays) + ' logo(s)');
        }
        logosChecked += 1 + displays;
    }
    assertLogoGuards(template, 'index.html', 1);
    assertLogoGuards(notFoundSrc, '404.html', 0);
    emittedPages.forEach(function (rec) { assertLogoGuards(rec.html, rec.label, null); });

    // ---- hreflang: only on the pages that declare alternates, and on the
    // homepage through the edge function (COUPLING 4) ----
    //
    // index.html must carry none: it is the shell for six other routes and the
    // template for every emitted page. Each page's tags must also appear, exactly,
    // once in head-rewrite.ts, which adds the homepage's half of the pair.
    const HREFLANG_NEEDLE = '<link rel="alternate" hreflang=';
    if (countOccurrences(template, HREFLANG_NEEDLE) !== 0) fail('index.html: carries hreflang; it is the shell for every SPA route and the template for every emitted page');
    if (countOccurrences(notFoundSrc, HREFLANG_NEEDLE) !== 0) fail('404.html: carries hreflang');
    let hreflangTags = 0;
    emittedPages.forEach(function (rec) {
        const sp = STANDALONE_PAGES.filter(function (x) { return x.slug === rec.slug; })[0];
        const tags = sp && sp.__alternateTags ? sp.__alternateTags : [];
        if (countOccurrences(rec.html, HREFLANG_NEEDLE) !== tags.length) {
            fail(rec.label + ': expected ' + tags.length + ' hreflang tag(s), found ' + countOccurrences(rec.html, HREFLANG_NEEDLE));
        }
        tags.forEach(function (t) {
            if (countOccurrences(rec.html, t) !== 1) fail(rec.label + ': expected exactly one ' + t);
            if (countOccurrences(edgeSrc, t) !== 1) {
                fail('netlify/edge-functions/head-rewrite.ts: expected exactly one ' + t + ' (COUPLING 4: the homepage half of the pair)');
            }
            hreflangTags += 1;
        });
    });

    // ---- <html lang> on every emitted document ----
    emittedPages.forEach(function (rec) {
        const want = rec.lang || 'en';
        if (countOccurrences(rec.html, '<html lang="' + want + '">') !== 1 || countOccurrences(rec.html, '<html lang=') !== 1) {
            fail(rec.label + ': expected exactly one <html lang="' + want + '">');
        }
    });

    // ---- serving: the standalone page must never be a shell route ----
    const excludedPaths = parseExcludedPath(edgeSrc);
    const gitignoreLines = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split('\n')
        .map(function (l) { return l.trim(); })
        .filter(function (l) { return l && l.charAt(0) !== '#'; });
    STANDALONE_PAGES.forEach(function (sp) {
        const shellRule = redirectRules.filter(function (r) {
            return r.source === '/' + sp.slug && r.target === '/index.html';
        });
        if (shellRule.length) {
            fail('_redirects: /' + sp.slug + ' is rewritten to the shell. The whole point of a standalone page is ' +
                 'that its raw HTML is its own; a 200 rewrite to index.html serves the SPA shell there instead.');
        }
        const htmlRule = redirectRules.filter(function (r) {
            return r.source === '/' + sp.slug + '.html' && r.target === '/' + sp.slug && r.status === '301' && r.forced;
        });
        if (htmlRule.length !== 1) {
            fail('_redirects: expected exactly one forced 301 from /' + sp.slug + '.html to /' + sp.slug + ', found ' + htmlRule.length +
                 '. Without it the .html path serves a byte-for-byte duplicate at 200.');
        }
        if (excludedPaths.indexOf('/' + sp.slug) === -1 || excludedPaths.indexOf('/' + sp.slug + '.html') === -1) {
            fail('netlify/edge-functions/head-rewrite.ts: /' + sp.slug + ' and /' + sp.slug + '.html must both be in ' +
                 'excludedPath. The function treats an unknown path as noindex, and it would rewrite this page\'s ' +
                 'robots meta on every request.');
        }
        // The trailing-slash form must never be served at 200: it would be a
        // duplicate URL, and relative paths (the quiz audio) would resolve under it.
        const slashRule = redirectRules.filter(function (r) { return r.source === '/' + sp.slug + '/' && r.status === '200'; });
        if (slashRule.length) fail('_redirects: /' + sp.slug + '/ is served with a 200; it must redirect to /' + sp.slug);
        // The emitted file is build output and must never be committed.
        if (gitignoreLines.indexOf(sp.slug + '.html') === -1 && gitignoreLines.indexOf('/' + sp.slug + '.html') === -1) {
            fail('.gitignore: ' + sp.slug + '.html is build output and must be ignored');
        }
    });

    // ---- serving: embedded media bypasses the edge function and caches hard ----
    //
    // Only asserted while a standalone page actually references /media/, so the
    // rules are demanded by the pages that need them rather than kept alive by
    // this script's opinion.
    if (standaloneMediaRefs.length) {
        if (excludedPaths.indexOf(MEDIA_PREFIX + '*') === -1) {
            fail('netlify/edge-functions/head-rewrite.ts: "' + MEDIA_PREFIX + '*" must be in excludedPath. ' +
                 'A video is fetched with byte-range requests, and a function that reads and rewrites the ' +
                 'response body cannot pass a 206 and its Content-Range through unchanged.');
        }
        const headersPath = path.join(ROOT, '_headers');
        if (!fs.existsSync(headersPath)) {
            fail('_headers does not exist, but a standalone page embeds media under ' + MEDIA_PREFIX +
                 ', which needs a caching rule.');
        }
        const headersSrc = fs.readFileSync(headersPath, 'utf8');
        const mediaBlock = /^\/media\/\*[ \t]*\r?\n((?:[ \t]+\S[^\n]*\r?\n?)+)/m.exec(headersSrc);
        if (!mediaBlock) {
            fail('_headers: expected a "' + MEDIA_PREFIX + '*" rule followed by at least one indented header line.');
        }
        if (!/cache-control:[^\n]*\bimmutable\b/i.test(mediaBlock[1])) {
            fail('_headers: the ' + MEDIA_PREFIX + '* rule does not set an immutable Cache-Control. The ' +
                 'filenames are versioned, so the bytes behind a URL never change and an immutable cache is ' +
                 'the point of versioning them. Found: ' + JSON.stringify(mediaBlock[1].trim()));
        }
        // A redirect rule that matched a media path would answer before the file
        // does, so the clip would never be served at all.
        const mediaUrls = standaloneMediaRefs.map(function (r) { return r.url; });
        const clashing = redirectRules.filter(function (r) {
            if (r.source === MEDIA_PREFIX + '*' || r.source === '/*') return true;
            return mediaUrls.indexOf(r.source) !== -1;
        });
        if (clashing.length) {
            fail('_redirects: ' + clashing.length + ' rule(s) match a media path (' +
                 clashing.map(function (r) { return r.source; }).join(', ') +
                 '). A redirect answers before the file does.');
        }
    }

    const fragmentsChecked = resolveCrossPageFragments(linkRefs.pendingFragments, idsByPath);

    // ---- routing: _redirects must agree with the router and with disk ----
    //
    // There is no /* catch-all any more, so a route missing from _redirects is
    // a real 404, not a silent fallback to the shell. That is the failure mode
    // that cost this site its indexing on GitHub Pages, so it fails the build
    // here instead of reaching production. VALID_PAGES in js/core.js is the one
    // source of truth; this asserts against it rather than keeping a second list.
    // /articles is the one route answered by its own emitted document rather
    // than the shell, so it is the one VALID_PAGES route with no shell rewrite.
    const expectedRoutes = validPages.map(function (p) { return p === 'home' ? '/' : '/' + p; }).sort();
    if (expectedRoutes.indexOf('/articles') === -1) {
        fail('VALID_PAGES in js/core.js has no articles route, but articles.html is emitted for /articles');
    }
    const expectedShellRoutes = expectedRoutes.filter(function (r) { return r !== '/articles'; });

    const shellRewrites = redirectsSrc.split('\n')
        .map(function (l) { return l.trim(); })
        .filter(function (l) { return l && l.charAt(0) !== '#'; })
        .map(function (l) { return l.split(/\s+/); })
        .filter(function (f) { return f[1] === '/index.html' && f[2] === '200'; })
        .map(function (f) { return f[0]; })
        .sort();

    if (shellRewrites.join(' ') !== expectedShellRoutes.join(' ')) {
        fail('_redirects SPA rewrites do not match VALID_PAGES in js/core.js (every route but /articles, which has its own document).\n' +
             '  _redirects: ' + shellRewrites.join(' ') + '\n' +
             '  expected:   ' + expectedShellRoutes.join(' '));
    }
    // /articles is rewritten to its document, and the document's own path is
    // forced to 301 to /articles, or it would be a duplicate at 200.
    const listingRules = redirectRules.filter(function (r) { return r.source === '/articles'; });
    if (listingRules.length !== 1 || listingRules[0].target !== '/articles.html' || listingRules[0].status !== '200' || listingRules[0].forced) {
        fail('_redirects: expected exactly one rule for /articles, "/articles /articles.html 200", found ' +
             (listingRules.length ? listingRules.map(function (r) { return '"' + r.source + ' ' + r.target + ' ' + r.status + (r.forced ? '!' : '') + '"'; }).join(', ') : 'none') +
             '. Without it /articles is a 404.');
    }
    const listingHtmlRules = redirectRules.filter(function (r) { return r.source === '/articles.html'; });
    if (listingHtmlRules.length !== 1 || listingHtmlRules[0].target !== '/articles' || listingHtmlRules[0].status !== '301' || !listingHtmlRules[0].forced) {
        fail('_redirects: expected exactly one rule for /articles.html, "/articles.html /articles 301!", found ' + listingHtmlRules.length +
             '. Without it /articles.html serves a byte-for-byte duplicate at 200.');
    }
    if (!fs.existsSync(LISTING_OUT)) fail('articles.html was not written, so /articles would 404');
    if (gitignoreLines.indexOf('articles.html') === -1 && gitignoreLines.indexOf('/articles.html') === -1) {
        fail('.gitignore: articles.html is build output and must be ignored');
    }
    // A catch-all is a rule whose SOURCE path is exactly /*. Checking for the
    // substring would also match /scripts/* and /netlify/*, which are fine.
    const ruleSources = redirectsSrc.split('\n')
        .map(function (l) { return l.trim(); })
        .filter(function (l) { return l && l.charAt(0) !== '#'; })
        .map(function (l) { return l.split(/\s+/)[0]; });
    if (ruleSources.indexOf('/*') !== -1) {
        fail('_redirects still contains a /* catch-all; unknown paths must reach 404.html');
    }

    // Every article the router can reach must exist as a file, or its clean URL
    // 404s now that nothing catches it.
    ARTICLE_ORDER.forEach(function (slug) {
        if (!fs.existsSync(path.join(OUT_ROOT, slug + '.html'))) {
            fail('article "' + slug + '" is in ARTICLE_ORDER but no file was emitted for it');
        }
    });
    STANDALONE_PAGES.forEach(function (sp) {
        if (!fs.existsSync(path.join(ROOT, sp.slug + '.html'))) {
            fail('standalone page "' + sp.slug + '" produced no ' + sp.slug + '.html, so /' + sp.slug + ' would 404');
        }
    });

    // ---- no AdSense anywhere (404.html included) ----
    const adsenseChecked = assertAdsenseAbsent([['index.html', template], ['404.html', notFoundSrc]]
        .concat(emittedPages.map(function (r) { return [r.label, r.html]; })));
    // ---- the Journey ad script: once, last in <head>, never on 404.html ----
    const displayAdsChecked = assertDisplayAds([['index.html', template]]
        .concat(emittedPages.map(function (r) { return [r.label, r.html]; })), notFoundSrc);
    // ---- journey-content: once, on #article-content, wherever an article view exists ----
    const contentMarked = assertJourneyContent(
        [['index.html', template]].concat(emittedPages.filter(function (r) { return !r.slug; }).map(function (r) { return [r.label, r.html]; })),
        [['404.html', notFoundSrc]].concat(emittedPages.filter(function (r) { return r.slug; }).map(function (r) { return [r.label, r.html]; })),
        ['css/styles.css', 'js/core.js', 'js/articles.js', 'js/article-scripts.js'].map(function (f) {
            return [f, fs.readFileSync(path.join(ROOT, f), 'utf8')];
        }));
    // ---- the Journey blocklist: on the approved pages only, each with its exact div ----
    const blocklistSlugs = AD_BLOCKLIST_PAGES.map(function (e) { return e.slug; });
    const blocklistPages = AD_BLOCKLIST_PAGES.map(function (e) {
        const found = emittedPages.filter(function (r) { return r.slug === e.slug; });
        if (found.length !== 1) fail('expected one emitted /' + e.slug + ' page, found ' + found.length);
        return [found[0].label, found[0].html, e];
    });
    const blocklistScripts = ADSENSE_SCRIPTS.concat(['css/styles.css'])
        .map(function (f) { return [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]; });
    const blocklistOthers = assertAdBlocklist(blocklistPages,
        [['index.html', template], ['404.html', notFoundSrc]]
            .concat(emittedPages.filter(function (r) { return blocklistSlugs.indexOf(r.slug) === -1; }).map(function (r) { return [r.label, r.html]; }))
            .concat(blocklistScripts));
    // ---- page scripts: each on its own page once, after the core scripts, nowhere else ----
    const pageScriptsChecked = assertPageScripts(STANDALONE_PAGES,
        [['index.html', template, null], ['404.html', notFoundSrc, null]]
            .concat(emittedPages.map(function (r) { return [r.label, r.html, r.slug || null]; })));
    // ---- keep-together: each multi-part article tool is one direct child ----
    const keepTogetherChecked = assertKeepTogether(emittedPages.map(function (r) { return [r.label, r.html]; }),
        [['index.html', template], ['404.html', notFoundSrc]].concat(['css/styles.css', 'js/core.js', 'js/article-scripts.js'].map(function (f) {
            return [f, fs.readFileSync(path.join(ROOT, f), 'utf8')];
        })));
    // ---- analytics: no typed answer in any served document or script ----
    const freeTextChecked = assertNoFreeTextAnalytics([['index.html', template], ['404.html', notFoundSrc]]
        .concat(emittedPages.map(function (r) { return [r.label, r.html]; })));
    // ---- analytics: Consent Mode defaults, before GA4's commands, in every document ----
    const consentChecked = assertConsentDefaults(template, [['404.html', notFoundSrc]]
        .concat(emittedPages.map(function (r) { return [r.label, r.html]; })));

    // ---- the 404 page ----
    const notFound = notFoundSrc;
    if (countOccurrences(notFound, '<link rel="canonical"') !== 0) {
        fail('404.html declares a canonical; it stands for no URL of its own');
    }
    if (countOccurrences(notFound, '<meta name="robots" content="noindex, follow">') !== 1) {
        fail('404.html is missing its noindex robots meta');
    }
    // The theme snippet is inline in both files on purpose (a blocking external
    // script would cost every page a round trip). This is what stops the two
    // copies drifting.
    const snippet = /window\.FOLLOW_SYSTEM_THEME[\s\S]*?\}\)\(\);/;
    const inIndex = template.match(snippet);
    const in404 = notFound.match(snippet);
    if (!inIndex || !in404) fail('could not find the pre-paint theme snippet in index.html and 404.html');
    if (inIndex[0] !== in404[0]) {
        fail('the pre-paint theme snippet in 404.html does not match index.html byte for byte');
    }

    const totalEmitted = emitted + 1 + standaloneEmitted;
    console.log('Pre-rendered ' + emitted + ' article pages into articles/');
    console.log(listingSummary);
    console.log('Pre-rendered ' + standaloneEmitted + ' standalone page' + (standaloneEmitted === 1 ? '' : 's') +
                ' into the site root: ' + standaloneNames.join(', '));
    console.log('Onclick coverage: ' + pageOnclickTotal + ' attributes across the emitted pages, strict and permissive counts equal on every page.');
    console.log('Script contract passed: ' + scriptContractChecked + ' core script tags across index.html and ' +
                totalEmitted + ' emitted pages, all three present once each, in order, classic, no async or defer.');
    console.log('AdSense absent passed: none of ' + ADSENSE_NEEDLES.length + ' AdSense strings in ' + adsenseChecked +
                ' files (index.html, 404.html, ' + totalEmitted + ' emitted pages and every script in js/, read from the folder: ' +
                ADSENSE_SCRIPTS.join(', ') + '), and no ads.txt at the root.');
    console.log('ads.txt passed: no ads.txt at the root; one forced rule sends /ads.txt to ' + ADS_TXT_URL +
                ' (301!, https, off-site), no earlier rule matches /ads.txt, and the edge function still excludes /*.txt.');
    console.log('Display ads passed: the Journey by Mediavine ad script once, byte for byte, as the last element in <head> on ' +
                displayAdsChecked + ' documents (index.html and ' + (displayAdsChecked - 1) + ' emitted pages), and "' +
                JOURNEY_HOST + '" nowhere else in them; absent from 404.html.');
    console.log('Content marker passed: journey-content once, on the #article-content element, in ' + contentMarked +
                ' documents (index.html, articles.html and ' + (contentMarked - 2) + ' articles); absent from 404.html and ' +
                STANDALONE_PAGES.length + ' standalone pages; journey-sidebar nowhere.');
    console.log('Ad blocklist passed: ' + AD_BLOCKLIST_PAGES.map(function (e) { return '/' + e.slug + ' (' + e.attrs + ')'; }).join(', ') +
                ', each with its exact div once, as the first child of its content inside <main>; "' + AD_BLOCKLIST_ID +
                '" and "data-blocklist-" in none of ' + blocklistOthers + ' other files (index.html, 404.html, ' +
                (totalEmitted - AD_BLOCKLIST_PAGES.length) + ' emitted pages, the ' + ADSENSE_SCRIPTS.length +
                ' scripts in js/ and css/styles.css); the id once per approved page in scripts/standalone-pages.js.');
    const pageScriptPages = STANDALONE_PAGES.filter(function (sp) { return sp.pageScripts; });
    console.log('Page scripts passed: ' + (pageScriptPages.length ? pageScriptsChecked + ' script(s) on ' +
                pageScriptPages.map(function (sp) { return '/' + sp.slug + ' (' + sp.pageScripts.join(', ') + ')'; }).join(', ') +
                ', each a file in js/, once, classic, directly after /js/article-scripts.js, and named by no other document' :
                'no standalone page lists pageScripts, so no document loads a script beyond the three core scripts') + '.');
    console.log('Keep-together passed: ' + keepTogetherChecked + ' wrappers in ' + KEEP_TOGETHER.length + ' articles (' +
                KEEP_TOGETHER.map(function (e) { return e.article; }).join(', ') + '), each a direct child of #article-content ' +
                'holding exactly its tool\'s parts; "keep-together" in no other emitted page, index.html, 404.html, the CSS or the other scripts.');
    console.log('Analytics free text passed: no "' + ANALYTICS_FREE_TEXT.join('", "') + '" in ' + freeTextChecked +
                ' files (index.html, 404.html, ' + totalEmitted + ' emitted pages and every script in js/, read from the folder: ' +
                ADSENSE_SCRIPTS.join(', ') + '); events carry results and letters, never typed text.');
    console.log('Consent defaults passed: GA4\'s inline block once in <head>, byte for byte, on ' + consentChecked +
                ' documents (index.html, 404.html and every emitted page): every consent type denied for ' + CONSENT_REGIONS.length +
                ' regions, granted elsewhere, wait_for_update 500, then default_consent, gtag(\'js\') and gtag(\'config\'); no consent or GA4 command outside it.');
    console.log('Keyboard script passed: ' + KEYBOARD_SCRIPT + ', ' + keyboardScript.summary + '.');
    STANDALONE_PAGES.filter(function (sp) { return sp.__keyboardKeys; }).forEach(function (sp) {
        console.log('Keyboard page passed: /' + sp.slug + ', ' + sp.__keyboardKeys + ' key buttons exactly as the phonetic table gives them, in on-screen order, ' +
                    (sp.__keyboardKeys - sp.__keyboardNamed) + ' letters named in lang ru and ' + sp.__keyboardNamed + ' digit and symbol keys by their spoken names; ' +
                    'the text box lang ru, inputmode none, ' + ANSWER_INPUT_ATTRS.join(' ') + ', with its label and in no form; ' +
                    KEYBOARD_CONTROLS.length + ' controls, 3 switches and 2 layout radios once each; the phone-keyboard hint once, hidden; one status region; the copy note (kb-copy-note) once, hidden, after Copy; the prose card (kb-prose) once.');
    });
    console.log('Internal links passed: ' + internalLinksChecked + ' anchors across index.html and ' +
                totalEmitted + ' emitted pages, every target resolves, every navTo slug matches its href, and ' +
                fragmentsChecked + ' cross-page fragment' + (fragmentsChecked === 1 ? ' resolves' : 's resolve') + ' to a real id.');
    console.log('Standalone media passed: ' + (standaloneMediaRefs.length / 2) + ' video element' +
                (standaloneMediaRefs.length === 2 ? '' : 's') + ' and their posters, every file committed and ' +
                'under its limit (' + MEDIA_VIDEO_MAX_BYTES + ' and ' + MEDIA_POSTER_MAX_BYTES + ' bytes), ' +
                'muted loop playsinline preload="none" with width and height and no autoplay, ' +
                MEDIA_PREFIX + '* excluded from the edge function, immutably cached, and unmatched by _redirects.');
    STANDALONE_PAGES.filter(function (sp) { return sp.quizPage; }).forEach(function (sp) {
        console.log('Localised quiz passed: /' + sp.slug + ' (lang ' + sp.lang + '), ' + (QUIZ_IDS.length - 1) + ' quiz ids present and ' +
                    'settings-btn absent, 6 study groups with the page\'s display values, ' + sp.__acceptedCount +
                    ' accepted answers across 33 letters with no cross-letter or same-letter prefix clash, ' +
                    Object.keys(sp.quizPage.strings || {}).length + ' strings matching QUIZ_STRINGS_EN placeholders.');
    });
    STANDALONE_PAGES.filter(function (sp) { return sp.settingsPanel; }).forEach(function (sp) {
        console.log('Settings panel passed: /' + sp.slug + ', one closed #quiz-settings between the selection card and #quiz-container, ' +
                    sp.__toggles + ' toggles with the ids and onchange values of index.html\'s Settings page (' +
                    QUIZ_TOGGLES.map(function (t) { return t.id; }).join(', ') + '), each once, type checkbox, named by its ' +
                    'setting-label; ' + sp.__toggles + ' onchange attributes in <main>, all allowed; no darkmode-toggle, no settings-btn.');
    });
    languageEntries.forEach(function (e) {
        console.log('Language entry passed: /' + e.slug + ' linked from the footer of index.html, 404.html and ' + languageFooters +
                    ' English pages, and once from the homepage (lang-suggest, hidden unless html.lang-es); the reveal script is in ' +
                    'index.html once and inherited once by each of ' + revealPages + ' emitted pages, none in 404.html; html.lang-es ' +
                    'appears once in css/styles.css.');
    });
    console.log(articleGuardSummary);
    console.log('Button names passed: ' + buttonLabelCounts.join(', ') + ' buttons named by aria-labelledby to their own sr-only aria-hidden label, ' +
                'instruction translatable and the card\'s letter guarded (lang ru, F2 spacing), whitespace on both sides; ' + labelSpans + ' label spans; no aria-label in article content carries Cyrillic; ' +
                'standalone pages with guardedLetterTools: ' + (letterToolPages.length ? letterToolPages.map(function (sp) { return '/' + sp.slug; }).join(', ') +
                ' (' + pageLabelSpans + ' label spans, ' + spokenLabelSpans + ' of them a digit or symbol by its spoken name, no Cyrillic aria-label)' : 'none') + '.');
    console.log('Mini quizzes passed: ' + MINI_QUIZZES.map(function (q) { return q.article + ' (' + q.lang + ')'; }).join(', ') +
                ': ' + miniQuizSpans + ' letter spans guarded with lang, answer inputs carry ' + ANSWER_INPUT_ATTRS.join(' ') +
                ', feedback answers written by setQuizText; ' + articleTranslateNo + ' translate="no" in article content, all listed.');
    console.log('Logo guards passed: ' + logosChecked + ' logos across index.html, 404.html and ' + emittedPages.length +
                ' emitted pages, each notranslate with translate="no", every Л lang="ru".');
    // ---- setQuizText: spacing and exact text ----
    // The feedback line is built by setQuizText. Run it from core.js source on a
    // minimal DOM for every string, English and each page's: its text must equal
    // quizString exactly, and a space in front of a filled value must sit inside
    // the guarded span, not before it.
    const grabFn = function (name) {
        const m = coreSrc.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}\\n'));
        if (!m) fail('could not extract ' + name + ' from core.js');
        return m[0];
    };
    function textNode(t) { return { nodeType: 3, data: t, get textContent() { return this.data; } }; }
    function element() {
        const el = { nodeType: 1, children: [], attrs: {}, className: '' };
        Object.defineProperty(el, 'textContent', {
            get: function () { return this.children.map(function (c) { return c.textContent; }).join(''); },
            set: function (v) { this.children = v ? [textNode(String(v))] : []; },
        });
        el.appendChild = function (c) { el.children.push(c); };
        el.setAttribute = function (k, v) { el.attrs[k] = v; };
        return el;
    }
    const stubDocument = { createTextNode: textNode, createElement: element };
    let quizTextChecks = 0;
    [null].concat(STANDALONE_PAGES.filter(function (sp) { return sp.quizPage; })).forEach(function (sp) {
        const fns = new Function('QUIZ_PAGE', 'QUIZ_STRINGS_EN', 'document',
            grabFn('quizTemplate') + grabFn('quizString') + grabFn('fillPlaceholders') + grabFn('setQuizText') + 'return { quizTemplate: quizTemplate, quizString: quizString, setQuizText: setQuizText };')(
            sp ? sp.quizPage : null, QUIZ_STRINGS_EN, stubDocument);
        Object.keys(QUIZ_STRINGS_EN).forEach(function (key) {
            const values = { answer: 'kh', correct: 3, total: 4, n: 5 };
            const el = element();
            fns.setQuizText(el, key, values);
            const label = (sp ? sp.slug : 'index.html') + ' setQuizText("' + key + '")';
            if (el.textContent !== fns.quizString(key, values)) {
                fail(label + ' writes ' + JSON.stringify(el.textContent) + ', not quizString\'s ' + JSON.stringify(fns.quizString(key, values)));
            }
            // Every filled placeholder becomes its own guarded span.
            const filledCount = (fns.quizTemplate(key).match(/\{([a-zA-Z]+)\}/g) || []).filter(function (ph) {
                return Object.prototype.hasOwnProperty.call(values, ph.slice(1, -1));
            }).length;
            const spanCount = el.children.filter(function (c) { return c.nodeType === 1; }).length;
            if (spanCount !== filledCount) fail(label + ': ' + filledCount + ' filled value(s) but ' + spanCount + ' span(s); every filled value must be in its own guarded span');
            el.children.forEach(function (c, i) {
                if (c.nodeType !== 1) return;
                if (c.attrs.translate !== 'no' || c.className !== 'notranslate') fail(label + ': a filled value is not in a translate="no" notranslate span');
                const prev = el.children[i - 1];
                if (prev && prev.nodeType === 3 && /\s$/.test(prev.data)) fail(label + ': the space before a filled value sits outside its span, where a translator drops it');
            });
            quizTextChecks += 1;
        });
    });

    console.log('Quiz accessibility passed: index.html and every quiz page carry one answer-input label, #feedback aria-live="polite" and an #audio-btn aria-label; ' +
                'all ' + allToggles.length + ' Settings checkboxes on index.html are named by their setting-label.');
    console.log('Translated spacing passed: setQuizText checked for ' + quizTextChecks + ' strings (text equal to quizString, every filled value in its own guarded span, no space left just before one); ' +
                STANDALONE_PAGES.filter(function (sp) { return sp.quizPage; }).map(function (sp) { return '/' + sp.slug + ' <main>: ' + sp.__guardSpans + ' guarded spans with no space before and no space or punctuation after'; }).join('; ') + '.');
    console.log('Answer variants passed: ANSWER_VARIANTS from core.js (' + Object.keys(ANSWER_VARIANTS).map(function (ch) { return ch + ' ' + ANSWER_VARIANTS[ch].length; }).join(', ') +
                ') checked in the English answers and in ' + STANDALONE_PAGES.filter(function (sp) { return sp.quizPage; }).length +
                ' localised table(s), no page repeating them, no cross-letter or prefix clash; #answer-input carries ' +
                ANSWER_INPUT_ATTRS.join(' ') + ' on index.html and every quiz page.');
    // Every page whose <main> went through assertMainCyrillicGuards: the quiz
    // pages, which also carry the quiz's own guarded elements, and the pages
    // that opt in with guardedLetterTools.
    const guardedPages = STANDALONE_PAGES.filter(function (sp) { return sp.quizPage || sp.guardedLetterTools; });
    console.log('Translation guards passed: index.html' + guardedPages.filter(function (sp) { return sp.quizPage; }).map(function (sp) { return ' and /' + sp.slug; }).join('') +
                ': 6 study grids, #current-char and #current-char-lower carry translate="no" and class notranslate' +
                guardedPages.map(function (sp) {
                    return '; /' + sp.slug + ' <main>: ' + sp.__cyrillicRuns + ' Cyrillic text runs, all guarded (' +
                           sp.__proseRuns + ' in lang="ru" prose spans)';
                }).join('') + '.');
    console.log('Routing checks passed: ' + expectedShellRoutes.length + ' shell rewrites match VALID_PAGES, /articles rewritten to articles.html ' +
                'and /articles.html forced to 301 back, ' +
                ARTICLE_ORDER.length + ' article files on disk, ' + standaloneEmitted + ' standalone file' +
                (standaloneEmitted === 1 ? '' : 's') + ' on disk, 404.html clean.');
}

main();
