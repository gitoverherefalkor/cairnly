/**
 * Single source of truth for every PUBLIC, indexable route and its SEO
 * metadata, consumed by:
 *   - scripts/generate-sitemap.mjs   (sitemap.xml, prebuild)
 *   - scripts/inject-meta.mjs        (per-route static HTML shells, postbuild)
 *
 * ⚠️ Titles/descriptions here must be kept in sync with the <Seo> props in
 * the corresponding page components (src/pages/*). The static values are what
 * non-JS crawlers and social scrapers (LinkedIn, Slack, WhatsApp) see; the
 * <Seo> values are what JS-rendering crawlers (Googlebot) see. They should
 * say the same thing.
 *
 * Keep SITE_URL in sync with src/lib/seo.ts (the primary Vercel domain).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(__dirname, '..');

export const SITE_URL = 'https://www.cairnly.io';

export const DEFAULT_TITLE = 'Cairnly: career path clarity. Find a career that fits.';
export const DEFAULT_DESCRIPTION =
  "Looking for career path clarity? The Cairnly assessment matches your personality, skills and goals to careers that actually fit, with an AI career coach to talk it through.";
export const DEFAULT_OG_IMAGE = '/og-card.jpg';

const organizationSchema = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'Cairnly',
  url: SITE_URL,
  logo: `${SITE_URL}/logos/cairnly-logo.png`,
  description: DEFAULT_DESCRIPTION,
};

const websiteSchema = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'Cairnly',
  url: SITE_URL,
};

const escHtml = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/**
 * Plain-HTML body for the /partners shell, built from the Dutch locale file so
 * it can never drift from the page. Why it exists: the site is a client-
 * rendered SPA, so a crawler that does not run JavaScript (most AI crawlers)
 * would otherwise fetch an empty <body> and never see the copy or the FAQ,
 * and AI answers are built from exactly that kind of question-and-answer
 * passage. inject-meta.mjs puts this inside #root, off-screen rather than
 * display:none; main.tsx removes it (data-static-seo) before React mounts.
 */
function partnersStaticBody() {
  const t = JSON.parse(readFileSync(join(ROOT, 'public/locales/nl/partners.json'), 'utf8'));
  const e = escHtml;
  return [
    `<h1>${e(t.hero.title)}</h1>`,
    `<p>${e(t.hero.body)}</p>`,
    `<h2>${e(t.whoFor.title)}</h2>`,
    `<p>${e(t.whoFor.body)}</p>`,
    `<h2>${e(t.whatYouGet.title)}</h2>`,
    `<ul>${t.whatYouGet.items.map((i) => `<li>${e(i)}</li>`).join('')}</ul>`,
    `<h2>${e(t.pricing.title)}</h2>`,
    `<p>${e(t.pricing.intro)}</p>`,
    `<ul>${t.pricing.rows.map((r) => `<li>${e(r.credits)} ${e(t.pricing.colCredits)}: ${e(r.price)}</li>`).join('')}</ul>`,
    `<h2>${e(t.faq.title)}</h2>`,
    ...t.faq.items.map((i) => `<h3>${e(i.q)}</h3><p>${e(i.a)}</p>`),
  ].join('\n');
}

/** Static marketing/legal routes. Mirrors the <Seo> calls in src/pages. */
/** hreflang set for /encore (English default, Dutch via ?lang=nl). */
const ENCORE_ALTERNATES = [
  { hreflang: 'en', path: '/encore' },
  { hreflang: 'nl', path: '/encore?lang=nl' },
  { hreflang: 'x-default', path: '/encore' },
];

/** hreflang set for the homepage (English default, Dutch via ?lang=nl). */
const HOME_ALTERNATES = [
  { hreflang: 'en', path: '/' },
  { hreflang: 'nl', path: '/?lang=nl' },
  { hreflang: 'x-default', path: '/' },
];

const STATIC_ROUTES = [
  {
    path: '/',
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    changefreq: 'weekly',
    priority: '1.0',
    jsonLd: [organizationSchema, websiteSchema],
    alternates: HOME_ALTERNATES,
    // This one file is also served for /?lang=nl, whose canonical differs. A
    // static canonical to "/" would tell Google to drop the Dutch version, so
    // <Seo> alone sets it once the page renders.
    noStaticCanonical: true,
  },
  {
    // Dutch homepage: sitemap entry only, same as /encore?lang=nl below.
    path: '/?lang=nl',
    changefreq: 'weekly',
    priority: '0.9',
    alternates: HOME_ALTERNATES,
    sitemapOnly: true,
  },
  {
    path: '/journal',
    title: 'The Cairnly Journal — Research on careers, work & changing paths',
    description:
      'Original research and essays on career change, burnout, disengagement, and what actually makes work fit. From the team behind the Cairnly career assessment.',
    changefreq: 'weekly',
    priority: '0.8',
  },
  {
    path: '/starter',
    title: 'Cairnly Starter — Figure out your first career move',
    description:
      'Just starting out and unsure what to do? Cairnly Starter turns who you are into concrete first- and second-job directions, built with career coaches.',
    changefreq: 'monthly',
    priority: '0.8',
  },
  {
    // English is the static shell and canonical; Dutch lives at ?lang=nl
    // (its own canonical via Helmet, see EncoreIndex.tsx). Keep the title and
    // description in sync with seo.* in public/locales/en/encore.json.
    path: '/encore',
    title: 'Cairnly Encore: what comes after your main career?',
    description:
      'Stopping work soon, or just stopped? Cairnly Encore turns your experience into concrete next directions: board roles, advisory work, mentoring or volunteering.',
    changefreq: 'monthly',
    priority: '0.8',
    alternates: ENCORE_ALTERNATES,
  },
  {
    // Dutch version: sitemap entry only. The filesystem serves the same static
    // shell for any query string, so inject-meta skips it (sitemapOnly).
    path: '/encore?lang=nl',
    changefreq: 'monthly',
    priority: '0.8',
    alternates: ENCORE_ALTERNATES,
    sitemapOnly: true,
  },
  // Partner channel. Dutch-first BY CHOICE, not for lack of a translation:
  // en/partners.json is real English since 2026-09-06, so ?lang=en renders an
  // English page and Helmet swaps in the English <title> once the namespace
  // loads. What stays Dutch is the STATIC shell a non-JS crawler or a link
  // preview sees, because one route has exactly one prerendered shell and this
  // page is aimed at NL outplacement bureaus and loopbaancoaches. Flipping these
  // two strings to English trades that Dutch ranking away; only do it if the
  // channel's target audience changes.
  {
    path: '/partners',
    title:
      'Cairnly voor loopbaanprofessionals | loopbaanassessment voor outplacement en loopbaanbegeleiding',
    description:
      'Cairnly als voorwerk in je outplacement- of loopbaantraject voor kantoor- en kenniswerkers: concrete beroepen met matchscore, salarisdata en AI-impact per beroep, onder jouw logo. Credits verlopen nooit, geen instapkosten.',
    staticBody: partnersStaticBody(),
    changefreq: 'monthly',
    priority: '0.8',
  },
  {
    path: '/partners/sample-report',
    title: 'Voorbeeldrapport | Cairnly voor loopbaanprofessionals',
    description:
      'Een volledig Cairnly-voorbeeldrapport van een fictieve kandidaat, zoals jouw kandidaat het krijgt, met jouw logo erop.',
    changefreq: 'monthly',
    priority: '0.5',
  },
  // Employer channel (2026-09-25, in the main nav since 2026-10-06).
  // ENGLISH static shell, unlike /partners (Sjoerd, 2026-10-06): the page
  // renders in English or Dutch and Helmet swaps the head once the namespace
  // loads, but one route has one prerendered shell, and that is what link
  // previews (LinkedIn, WhatsApp, Slack) show. The two strings match
  // en/employers.json `seo`.
  {
    path: '/employers',
    title: 'Cairnly for employers | Career clarity for your people',
    description:
      'Give your people a clear answer about where their skills fit, inside or outside your company. Per-head pricing, one afternoon to roll out, and you never see an individual result.',
    changefreq: 'monthly',
    priority: '0.6',
  },
  // Public product demo: a frozen replay of a real coaching session, one
  // persona per site language (Marcel for Dutch, Emma for English). The
  // static shell carries the Dutch copy like the rest of the site (matching
  // public/locales/nl/demo.json); the rendered head follows the visitor.
  {
    path: '/demo',
    title: 'Demo: een echte coachsessie met Cairnly',
    description:
      'Scroll door een volledige coachsessie van een fictieve kandidaat: waar ze tegengas geeft, wat de coach ermee doet en hoe haar rapport verandert. Echte AI-output, geen script.',
    changefreq: 'monthly',
    priority: '0.7',
  },
  // The same persona's finished dashboard, read-only from the same fixture.
  {
    path: '/demo/dashboard',
    title: 'Demo: het dashboard na de coachsessie',
    description:
      'Het dashboard van een fictieve kandidaat na haar coachsessie: topmatches, carrièrekaart, persoonlijkheidsradar en het volledige rapport. Echte AI-output, alleen-lezen.',
    changefreq: 'monthly',
    priority: '0.6',
  },
  // The persona's job search: one real search run, frozen, plus the saved-jobs
  // pipeline. Linked from the demo dashboard.
  {
    path: '/demo/jobs',
    title: 'Demo: de vacaturezoeker na de coachsessie',
    description:
      'Echte vacatures die de zoeker voor een fictieve kandidaat vond, gescoord op het rapport, met de pijplijn van bewaarde vacatures. Echte output, alleen-lezen.',
    changefreq: 'monthly',
    priority: '0.6',
  },
  {
    path: '/demo/survey',
    title: 'Demo: the first questions of the assessment | Cairnly',
    description:
      "Three real questions from the Cairnly assessment, filled in with a fictional candidate's answers. For each one, see what the report did with it.",
    changefreq: 'monthly',
    priority: '0.6',
  },
  // Legal/support pages keep the site-default title+description (matching
  // their runtime DefaultSeo fallback) so static and rendered heads agree.
  { path: '/privacy-policy', changefreq: 'yearly', priority: '0.3' },
  { path: '/terms-conditions', changefreq: 'yearly', priority: '0.3' },
  { path: '/cookie-policy', changefreq: 'yearly', priority: '0.3' },
  { path: '/security', changefreq: 'yearly', priority: '0.3' },
  { path: '/support', changefreq: 'yearly', priority: '0.3' },
];

/** Parse the flat YAML frontmatter of a journal Markdown file. */
export function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    data[key] = val;
  }
  return data;
}

/** Journal article routes, discovered from Markdown frontmatter. Live only. */
function articleRoutes() {
  const dir = join(ROOT, 'src/content/journal/articles');
  const routes = [];
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.md')) continue;
    const fm = parseFrontmatter(readFileSync(join(dir, file), 'utf8'));
    if (!fm.slug) continue;
    if (fm.status !== 'featured' && fm.status !== 'published') continue; // skip coming-soon
    const path = `/journal/${fm.slug}`;
    // Same share-image rule as JournalArticle.tsx: use the report's stat
    // graphic where one exists, otherwise the brand share card.
    const image =
      fm.slug === 'career-uncertainty-report'
        ? '/images/live/career-uncertainty-stats.png'
        : DEFAULT_OG_IMAGE;
    routes.push({
      path,
      title: `${fm.title} — Cairnly Journal`,
      description: fm.excerpt || DEFAULT_DESCRIPTION,
      image,
      type: 'article',
      changefreq: 'monthly',
      priority: '0.7',
      lastmod: fm.publishedAt || undefined,
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: fm.title,
          description: fm.excerpt || '',
          image: `${SITE_URL}${image}`,
          datePublished: fm.publishedAt,
          dateModified: fm.publishedAt,
          author: { '@type': 'Organization', name: fm.authorName || 'The Cairnly team', url: SITE_URL },
          publisher: {
            '@type': 'Organization',
            name: 'Cairnly',
            logo: { '@type': 'ImageObject', url: `${SITE_URL}/logos/cairnly-logo.png` },
          },
          mainEntityOfPage: `${SITE_URL}${path}`,
        },
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
            { '@type': 'ListItem', position: 2, name: 'Journal', item: `${SITE_URL}/journal` },
            { '@type': 'ListItem', position: 3, name: fm.title, item: `${SITE_URL}${path}` },
          ],
        },
      ],
    });
  }
  return routes;
}

/** All public routes with full metadata. */
export function publicRoutes() {
  return [...STATIC_ROUTES, ...articleRoutes()];
}
