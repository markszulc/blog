import {
  buildBlock,
  loadHeader,
  loadFooter,
  decorateButtons,
  decorateIcons,
  decorateSections,
  decorateBlocks,
  decorateTemplateAndTheme,
  waitForFirstImage,
  loadSection,
  loadSections,
  loadCSS,
} from './aem.js';

/**
 * Helix only emits a fresh top-level <div> in <main> when the source doc has
 * an <hr>. Some upstream converters (DOCX → Google Docs in particular) drop
 * the horizontal lines, collapsing the whole page into one wrapper. When that
 * happens, multiple .section-metadata blocks end up in the same section —
 * decorateSections processes only the first, leaving the others as broken
 * block stubs that 404 against /blocks/section-metadata/, and bleeds the
 * wrong variant across the page.
 *
 * Split the single wrapper at every .section-metadata boundary so each one
 * gets its own section. Pages that already use explicit <hr>s (multiple
 * top-level divs in main) are untouched.
 * @param {Element} main The container element
 */
function splitImplicitSectionsByMetadata(main) {
  if (main.children.length !== 1) return;
  const wrapper = main.firstElementChild;
  if (wrapper.tagName !== 'DIV') return;
  const metadata = [...wrapper.querySelectorAll(':scope > .section-metadata')];
  if (metadata.length === 0) return;

  // Once the author has signalled section-level styling with any metadata,
  // also split at every H2 — that's the natural editorial boundary the author
  // would have separated with an <hr> if the converter hadn't dropped them.
  // Pages with zero metadata (legacy articles) are left alone above.
  const groups = [[]];
  [...wrapper.children].forEach((el) => {
    if (el.tagName === 'H2' && groups[groups.length - 1].length > 0) {
      groups.push([]);
    }
    groups[groups.length - 1].push(el);
    if (el.classList.contains('section-metadata')) groups.push([]);
  });
  if (!groups[groups.length - 1].length) groups.pop();
  if (groups.length < 2) return;

  const newWrappers = groups.map((group) => {
    const div = document.createElement('div');
    group.forEach((el) => div.appendChild(el));
    return div;
  });
  wrapper.replaceWith(...newWrappers);
}

/**
 * Treats a paragraph that is just "---" as a section break. Google Docs has
 * no way to add a horizontal line through its API, and EDS only starts a new
 * section at a real <hr>, so this lets "---" on its own line do the same job.
 * @param {Element} main The container element
 */
function splitSectionsAtDashes(main) {
  [...main.querySelectorAll(':scope > div > p')]
    .filter((p) => /^-{3,}$/.test(p.textContent.trim()))
    .forEach((p) => {
      const wrapper = p.parentElement;
      const next = document.createElement('div');
      while (p.nextSibling) next.append(p.nextSibling);
      p.remove();
      wrapper.after(next);
      if (!wrapper.children.length && !wrapper.textContent.trim()) wrapper.remove();
    });
}

/**
 * Builds the Direction D split-bento hero from a leading H1 + picture.
 * Text cell  = H1 + following <p>/<ul> siblings (lead paragraph, button link)
 * Media cell = the picture (or its wrapping <p>)
 * @param {Element} main The container element
 */
function buildHeroBlock(main) {
  const h1 = main.querySelector('h1');
  const picture = main.querySelector('picture');
  if (!h1 || !picture) return;

  // collect H1 + following sibling text content (stops at next heading or block)
  const textEls = [h1];
  let n = h1.nextElementSibling;
  while (n && !/^H[1-6]$/.test(n.tagName) && !n.classList.contains('section-metadata')) {
    if (n.contains(picture) || n === picture) break;
    textEls.push(n);
    n = n.nextElementSibling;
  }

  const textCell = document.createElement('div');
  textCell.append(...textEls);

  const mediaCell = document.createElement('div');
  mediaCell.append(picture.closest('p') || picture);

  const section = document.createElement('div');
  section.append(buildBlock('hero', [[textCell, mediaCell]]));
  main.prepend(section);
}

/**
 * Turns "Heading followed by a solo plain-text link" into a heading row —
 * heading left, link right-aligned as a plain underlined "view all" link.
 * EDS auto-wraps every standalone link as a filled `.button`; a *plain*
 * link (no bold/italic wrapper) placed directly after a heading opts out
 * of that and gets the DESIGN.md "view all" treatment instead. Bold/italic
 * links keep behaving as primary/secondary buttons everywhere else.
 *
 * Makes the heading itself the flex container (wrapping its own text in a
 * <span>, then appending the link) rather than introducing a new <div>.
 * decorateBlocks() treats any <div> sitting directly under
 * .default-content-wrapper as a candidate block and tries to fetch
 * /blocks/<name>/<name>.js for it — an extra wrapper div here would get
 * caught by that and 404. Heading tags are never matched, so this sidesteps
 * it entirely.
 *
 * Runs after decorateSections so `.default-content-wrapper` already exists.
 * @param {Element} main The container element
 */
function decorateSectionHeadingLinks(main) {
  main.querySelectorAll('.default-content-wrapper > h2, .default-content-wrapper > h3').forEach((heading) => {
    const next = heading.nextElementSibling;
    if (!next || !next.classList.contains('button-container') || next.children.length !== 1) return;
    const link = next.querySelector(':scope > a.button');
    if (!link || link.classList.contains('primary') || link.classList.contains('secondary')) return;

    const label = document.createElement('span');
    label.append(...heading.childNodes);
    heading.append(label, link);
    heading.classList.add('section-heading-row');

    link.classList.remove('button');
    link.classList.add('view-all');
    next.remove();
  });
}

/**
 * Turns a solo *italicized* paragraph directly above a heading into the
 * DESIGN.md eyebrow label (small mono/uppercase line above a headline —
 * e.g. "BY THE NUMBERS" above "Years of tinkering, measured.").
 *
 * Deliberately not a heading tag: a heading used purely for its font size,
 * with no real subsection nested under it, misrepresents the page's
 * heading outline to screen readers (jumping levels — e.g. H4 straight to
 * H2 — with nothing actually nested in between). This keeps the true
 * heading as the only heading; the eyebrow is just styled text.
 *
 * Runs after decorateSections so `.default-content-wrapper` already exists.
 * @param {Element} main The container element
 */
function decorateEyebrows(main) {
  main.querySelectorAll('.default-content-wrapper > h1, .default-content-wrapper > h2, .default-content-wrapper > h3').forEach((heading) => {
    const prev = heading.previousElementSibling;
    if (!prev || prev.tagName !== 'P' || prev.children.length !== 1) return;
    const em = prev.querySelector(':scope > em');
    if (!em || em.textContent !== prev.textContent) return;

    prev.textContent = em.textContent;
    prev.classList.add('eyebrow');
  });
}

/**
 * Turns an image paragraph into a <figure>, and the *italic* line straight
 * after it (if any) into its <figcaption>. Authors just drop an image into
 * the doc and italicise a line under it — no block table needed.
 *
 * Two or more figures in a row become a side-by-side group. Each figure's
 * flex-grow is set to its aspect ratio, so mixed portrait and landscape
 * shots line up at the same height.
 *
 * Uses <figure> rather than <div> wrappers on purpose: decorateBlocks()
 * treats any <div> under a section as a block and would try to load
 * /blocks/<name>/ for it. Images already inside a block are left alone.
 *
 * Runs after buildAutoBlocks, so the hero has already claimed its picture.
 * @param {Element} main The container element
 */
function decorateFigures(main) {
  const isCaption = (el) => el
    && el.tagName === 'P'
    && el.children.length === 1
    && el.firstElementChild.tagName === 'EM'
    && el.textContent.trim() === el.firstElementChild.textContent.trim()
    && !el.querySelector('a, picture');

  main.querySelectorAll('p > picture').forEach((picture) => {
    const p = picture.parentElement;
    // skip images inside a block (hero, columns…); sections and the default
    // content wrapper are fine
    if (p.closest('div[class]:not(.section):not(.default-content-wrapper)')) return;
    if (p.children.length !== 1 || p.textContent.trim()) return;

    const figure = document.createElement('figure');
    figure.className = 'article-figure';
    const img = picture.querySelector('img');
    const w = Number(img?.getAttribute('width'));
    const h = Number(img?.getAttribute('height'));
    if (w && h) {
      figure.style.setProperty('--ar', (w / h).toFixed(3));
      if (h > w) figure.classList.add('portrait');
    }
    figure.append(picture);

    const next = p.nextElementSibling;
    if (isCaption(next)) {
      const caption = document.createElement('figcaption');
      caption.textContent = next.textContent.trim();
      figure.append(caption);
      next.remove();
    }
    p.replaceWith(figure);
  });

  // group runs of adjacent figures
  main.querySelectorAll('figure.article-figure').forEach((figure) => {
    if (figure.parentElement.classList.contains('figure-group')) return;
    const run = [figure];
    let n = figure.nextElementSibling;
    while (n && n.matches('figure.article-figure')) {
      run.push(n);
      n = n.nextElementSibling;
    }
    if (run.length < 2) return;
    const group = document.createElement('figure');
    group.className = `figure-group figure-group-${run.length}`;
    figure.before(group);
    group.append(...run);
  });
}

/**
 * Marks lists where every item opens with a bold lead-in ("**Start from a
 * question.** Then the detail…") so the article template can set them as
 * scannable rows — numbered for <ol>, ruled for <ul>.
 * @param {Element} main The container element
 */
function decorateLeadLists(main) {
  main.querySelectorAll('ol, ul').forEach((list) => {
    if (list.closest('div[class]:not(.section):not(.default-content-wrapper)')) return;
    const items = [...list.children];
    if (items.length < 2) return;
    const allLed = items.every((li) => {
      const first = [...li.childNodes]
        .find((node) => node.nodeType !== 3 || node.textContent.trim());
      return first && first.nodeType === 1 && first.tagName === 'STRONG';
    });
    if (!allLed) return;
    list.classList.add('lead-list');
    // one wrapper per item so the number and the text sit in two clean
    // columns (bare text nodes can't be placed in a grid column)
    items.forEach((li) => {
      const body = document.createElement('span');
      body.className = 'lead-body';
      body.append(...li.childNodes);
      li.append(body);
    });
  });
}

/**
 * load fonts.css and set a session storage flag
 */
async function loadFonts() {
  await loadCSS(`${window.hlx.codeBasePath}/styles/fonts.css`);
  try {
    if (!window.location.hostname.includes('localhost')) sessionStorage.setItem('fonts-loaded', 'true');
  } catch (e) {
    // do nothing
  }
}

/**
 * Builds all synthetic blocks in a container element.
 * @param {Element} main The container element
 */
function buildAutoBlocks(main) {
  try {
    splitSectionsAtDashes(main);
    splitImplicitSectionsByMetadata(main);
    buildHeroBlock(main);
    // Drop top-level wrappers left empty by the auto-blocking above (e.g. the
    // original wrapper after buildHeroBlock pulls h1 + lead + button + picture
    // out into a freshly prepended hero section).
    [...main.children].forEach((div) => {
      if (div.tagName === 'DIV' && !div.children.length && !div.textContent.trim()) {
        div.remove();
      }
    });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Auto Blocking failed', error);
  }
}

/**
 * Decorates the main element.
 * @param {Element} main The main element
 */
// eslint-disable-next-line import/prefer-default-export
export function decorateMain(main) {
  // hopefully forward compatible button decoration
  decorateButtons(main);
  decorateIcons(main);
  buildAutoBlocks(main);
  decorateFigures(main);
  decorateLeadLists(main);
  decorateSections(main);
  decorateSectionHeadingLinks(main);
  decorateEyebrows(main);
  decorateBlocks(main);
}

/**
 * Swaps the markup shipped in 404.html for an authored `/fragments/404`
 * document, so the error copy can be maintained in content instead of in code.
 * https://www.aem.live/docs/error-pages
 * @param {Element} main The container element
 * @returns {Object|null} The section and its detached fallback content
 */
function loadErrorPage(main) {
  const section = main.querySelector('.section');
  if (!section) return null;
  const path = `/fragments/${window.errorCode || '404'}`;
  const link = document.createElement('a');
  link.href = path;
  link.textContent = path;
  // keep the hardcoded markup around so a missing fragment doesn't leave the
  // page empty; the wrapper preserves the .section > div layout contract
  const fallback = document.createElement('div');
  fallback.className = 'default-content-wrapper';
  fallback.append(...section.childNodes);
  section.replaceChildren(buildBlock('fragment', [[link]]));
  return { section, fallback };
}

/**
 * Restores the built-in error markup when the fragment couldn't be loaded.
 * The fragment block removes itself once it renders, so a leftover .fragment
 * means the document doesn't exist (or failed to fetch).
 * @param {Object} errorPage The value returned by loadErrorPage
 */
function restoreErrorFallback({ section, fallback }) {
  if (section.querySelector('.fragment')) {
    section.replaceChildren(fallback);
  }
}

/**
 * Loads everything needed to get to LCP.
 * @param {Element} doc The container element
 */
async function loadEager(doc) {
  document.documentElement.lang = 'en';
  decorateTemplateAndTheme();
  const main = doc.querySelector('main');
  if (main) {
    const errorPage = window.isErrorPage ? loadErrorPage(main) : null;
    decorateMain(main);
    document.body.classList.add('appear');
    await loadSection(main.querySelector('.section'), waitForFirstImage);
    if (errorPage) restoreErrorFallback(errorPage);
  }

  try {
    /* if desktop (proxy for fast connection) or fonts already loaded, load fonts.css */
    if (window.innerWidth >= 900 || sessionStorage.getItem('fonts-loaded')) {
      loadFonts();
    }
  } catch (e) {
    // do nothing
  }
}

/**
 * Loads everything that doesn't need to be delayed.
 * @param {Element} doc The container element
 */
async function loadLazy(doc) {
  const main = doc.querySelector('main');
  await loadSections(main);

  const { hash } = window.location;
  const element = hash ? doc.getElementById(hash.substring(1)) : false;
  if (hash && element) element.scrollIntoView();

  loadHeader(doc.querySelector('header'));
  loadFooter(doc.querySelector('footer'));

  loadCSS(`${window.hlx.codeBasePath}/styles/lazy-styles.css`);
  loadFonts();
}

/**
 * Loads everything that happens a lot later,
 * without impacting the user experience.
 */
function loadDelayed() {
  // eslint-disable-next-line import/no-cycle
  window.setTimeout(() => import('./delayed.js'), 3000);
  // load anything that can be postponed to the latest here
}

async function loadPage() {
  await loadEager(document);
  await loadLazy(document);
  loadDelayed();
}

loadPage();
