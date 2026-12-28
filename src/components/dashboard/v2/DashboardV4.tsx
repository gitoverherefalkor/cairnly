// V4 — the signed-in dashboard for a user whose assessment is complete and
// coach conversation is done. Ported from the handoff prototype (v4-final.jsx)
// and wired to live Supabase data.
//
// Section order: Welcome · Hero match + #2/#3 · More paths · Profile at a
// glance · Unlock toolkit · Share promo · Full report accordion.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import DOMPurify from 'dompurify';
import { formatDate } from '@/lib/format';
import { sectionText, sectionTitle } from '@/lib/sectionText';
import { deepDetailText } from '@/lib/deepDetail';
import { visibleCareerScore } from '@/lib/careerScore';
import { companyContext } from '@/lib/companyContext';
import { Activity, ArrowRight, BookOpen, Briefcase, CheckCircle2, ChevronRight, Clock, Coins, Download, EyeOff, FileText, FilePlus, Loader2, Lock, Map as MapIcon, Sparkles } from 'lucide-react';
import type { ReportSection } from '@/hooks/useReportSections';
import { REFERRAL_DISCOUNT_PERCENT, type ResolvedFeature, type ResolvedUnlockStep } from '@/hooks/useReferralStatus';
import { useCustomResumeList } from '@/components/custom-resume/hooks/useCustomResumeList';
import { useCoverLetterList } from '@/components/cover-letter/hooks/useCoverLetterList';
import { useSavedJobs } from '@/hooks/useSavedJobs';
import { FREE_SEARCH_LIMIT } from '@/hooks/useJobSearchCredits';
import { useDismissedCareers, type DismissReason } from '@/hooks/useDismissedCareers';
import { useCoachAccess } from '@/hooks/useCoach';
import { CoachLinkProvider } from '@/components/coach/coachLinkContext';
import { CoachCard, CoachAskLinks } from '@/components/coach/CoachLinks';
import { filterDismissed } from '@/lib/dismissed';
import { useIsMobile } from '@/hooks/use-mobile';
import { extractAIImpact, type AIImpactLevel } from '@/components/chat/CareerScoreCard';
import { iconForSubsection } from '@/components/chat/subsectionIcons';
import { CareerSlotIcon, type CareerSlot } from '@/components/dashboard/CareerSlotIcon';
import { CareerComparisonRadar, type RadarCareer } from '@/components/career/CareerComparisonRadar';
import { DashboardAppNav } from './DashboardAppNav';
import { NotForMeControl } from './NotForMeControl';
import { V4SavedResponses } from './V4SavedResponses';
import type { SavedChatResponse } from '@/hooks/useSavedChatResponses';
import { V4ChartBanner } from './V4ChartBanner';
import { V4PersonalityRadarSVG, type RadarAxis } from './V4PersonalityRadarSVG';
import { V4CareerMapSVG, V4CareerMapLegend, type CareerPoint } from './V4CareerMapSVG';
import { V4CompareRadarSVG, V4CompareLegend, type CompareCareer } from './V4CompareRadarSVG';
import { personalityAxisLabel } from './chartLabels';
import {
  PALETTE,
  FONT_DISPLAY,
  FONT_BODY,
  LakeBackground,
  Eyebrow,
  AIImpactPill,
  MovePill,
  MatchPill,
  SalaryPill,
  type MoveLevel,
  SectionPhoto,
  SECTION_VISUALS,
  stripHtml,
  firstSentences,
  extractSubsectionContent,
  type CareerMatch,
} from './dashboardV2Shared';
import {
  buildRadarAxes,
  buildCareerMapPoints,
  buildCompareCareers,
  buildCompareCareersRich,
} from './reportChartData';

// Convert the HTML tags the AI sometimes emits into Markdown so the accordion
// can render through one pipeline. Same shape as the chat / ExpandedSectionView
// converter — kept local to avoid pulling in the old report component graph.
function htmlToMarkdown(text: string): string {
  let r = text;
  // Headings need a leading blank line (so they break out of any preceding
  // paragraph) and a trailing blank line (so what follows is parsed as a new
  // block, e.g. a list).
  r = r.replace(/<h3[^>]*>(.*?)<\/h3>/gi, '\n\n### $1\n\n');
  r = r.replace(/<h4[^>]*>(.*?)<\/h4>/gi, '\n\n#### $1\n\n');
  r = r.replace(/<h5[^>]*>(.*?)<\/h5>/gi, '\n\n##### $1\n\n');
  r = r.replace(/<strong>(.*?)<\/strong>/gi, '**$1**');
  r = r.replace(/<em>(.*?)<\/em>/gi, '*$1*');
  r = r.replace(/<br\s*\/?>/gi, '\n');
  r = r.replace(/<p[^>]*>/gi, '\n\n').replace(/<\/p>/gi, '\n\n');
  // Lists: wrap each list block in blank lines, end every <li> with a newline
  // so react-markdown groups them into a single list.
  r = r.replace(/<ul[^>]*>/gi, '\n\n').replace(/<\/ul>/gi, '\n\n');
  r = r.replace(/<ol[^>]*>/gi, '\n\n').replace(/<\/ol>/gi, '\n\n');
  r = r.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '- $1\n');
  // Runner-up / outside-the-box / Reality-Check items are prefixed with ✓ or ⚠
  // and separated by SINGLE newlines. Markdown treats consecutive single-newline
  // lines as one paragraph, so without this they collapse into a run-on wall of
  // text. Forcing a blank line before each item renders them as separate lines,
  // the way the coach chat shows them. (Same rule as ChatMessage's converter.)
  r = r.replace(/([^\n])\n(✓|⚠)/g, '$1\n\n$2');
  // Collapse runs of 3+ blank lines back to 2 so the output stays clean.
  r = r.replace(/\n{3,}/g, '\n\n');
  return r;
}

interface DashboardV4Props {
  firstName: string;
  country: string | null;
  reportId: string;
  reportGeneratedAt: string | null;
  sections: ReportSection[];
  // Async executive-summary state. WF7 writes the exec summary a few seconds
  // after chat wrap-up, so on first dashboard load it may not exist yet.
  // 'pending' = generating, 'arrived' = just landed (offer an Open button),
  // 'timedout' = took too long, null = nothing to show (already present).
  execSummaryStatus?: 'pending' | 'arrived' | 'timedout' | null;
  onOpenExecSummary?: () => void;
  referralCode: string | null;
  referralCount: number;
  features: ResolvedFeature[];
  ladder: ResolvedUnlockStep[];
  /** An employer paid for this assessment: the toolkit drops the refund row. */
  sponsored?: boolean;
  onNavigate: (route: string) => void;
  onProfile: () => void;
  onSignOut: () => void;
  onInvite: () => void;
  onOpenShareCard: () => void;
  /** Renders and downloads the full report as a PDF. Deliberately ungated —
   *  it is the document the user already paid for, not a referral unlock. */
  onDownloadPdf?: () => void;
  pdfLoading?: boolean;
  /** Replaces the signed-in app nav. The public demo (/demo/dashboard)
   *  renders this dashboard read-only from a frozen fixture and brings its
   *  own top bar (no profile, no sign-out). */
  nav?: React.ReactNode;
  /** Saved coach replies to show instead of fetching saved_chat_responses
   *  (the demo has no session; the rows come from the fixture). */
  savedResponses?: SavedChatResponse[];
  /** Pulse one toolkit step (the teal ring the chat's voice Settings hint
   *  uses) until it is first clicked. The public demo nudges visitors to
   *  the one tool it has switched on. */
  pulseStepKey?: 'jobs' | 'resume' | 'cover-letter';
  /** One line rendered directly above the toolkit (the demo's explainer
   *  that the job search is switched on). */
  toolkitBanner?: React.ReactNode;
  /** Hides affordances that would write to the database. The public demo
   *  (/demo/dashboard) renders this dashboard from a frozen fixture with no
   *  session, so "Not for me" has nothing valid to write: an anonymous
   *  visitor would only get a destructive error toast, and a signed-in one
   *  would file a dismissal against the fixture's report_id — a real report
   *  belonging to somebody else — polluting the /ops aggregate with
   *  demo-browsing noise. The career simply does not offer the control. */
  readOnly?: boolean;
  /** Encore reports: hide the match number on every card (order unchanged). */
  hideMatchScores?: boolean;
}

/** Download-the-PDF action, sitting beside the full-report header.
 *
 *  The first click costs a real Chromium render (~30s); every click after that
 *  returns a cached file instantly. The sub-label says so, because a bare
 *  spinner for half a minute reads as "broken" rather than "working".
 *
 *  Ghost-on-dark rather than a filled button: this is a utility next to the
 *  reference material, and it should not out-shout the career cards above it.
 */
const DownloadReportButton: React.FC<{ onClick: () => void; loading: boolean }> = ({
  onClick,
  loading,
}) => {
  const { t } = useTranslation('dashboard');
  return (
  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 9,
        padding: '11px 18px',
        borderRadius: 9999,
        border: `1px solid ${loading ? 'rgba(255,255,255,0.18)' : 'rgba(212,160,36,0.55)'}`,
        background: loading ? 'rgba(255,255,255,0.06)' : 'rgba(212,160,36,0.14)',
        color: loading ? 'rgba(255,255,255,0.65)' : PALETTE.goldBright,
        fontFamily: FONT_DISPLAY,
        fontWeight: 700,
        fontSize: 13.5,
        letterSpacing: '-0.01em',
        cursor: loading ? 'wait' : 'pointer',
        whiteSpace: 'nowrap',
      }}
    >
      {loading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
      {loading
        ? t('v4.pdf.building', { defaultValue: 'Building your PDF…' })
        : t('v4.pdf.download', { defaultValue: 'Download report PDF' })}
    </button>
    <span
      style={{
        fontFamily: FONT_BODY,
        fontSize: 11.5,
        color: 'rgba(255,255,255,0.45)',
      }}
    >
      {loading
        ? t('v4.pdf.hintBuilding', { defaultValue: 'About half a minute the first time.' })
        : t('v4.pdf.hint', { defaultValue: 'A4, ready to print or share.' })}
    </span>
  </div>
  );
};

// ── Career extraction ─────────────────────────────────────────
// Pull the AI salary estimate WF4 writes into metadata. Tolerates a plain
// range string or a { range } object; returns null (pill skipped) when absent.
function readSalary(meta: unknown): string | null {
  const sal = (meta as { salary?: unknown } | null | undefined)?.salary;
  if (typeof sal === 'string' && sal.trim()) return sal.trim();
  if (sal && typeof sal === 'object' && typeof (sal as { range?: unknown }).range === 'string') {
    return (sal as { range: string }).range;
  }
  return null;
}

// Derive the accordion's at-a-glance strip for one career section.
// Every field is optional in the data (older reports have no
// alternate_titles), so each pill is rendered only when its value exists,
// never a placeholder. The match number shows on the Top 3 only
// (visibleCareerScore); runner-ups and the rest keep their other pills.
function bodyMetaFor(s: ReportSection, lang: string, hideScore = false): CareerBodyMeta {
  const score = hideScore ? null : visibleCareerScore(s);
  // `alternate_titles` comes in two shapes: legacy rows bake the caption into
  // the value ("<strong>Alternate titles:</strong> A, B"), newer rows store
  // the bare list. Strip the caption so we render exactly one label.
  const rawAlt = stripHtml(s.alternate_titles || '').trim();
  const altTitles =
    rawAlt.replace(/^(Alternate titles|Alternatieve functietitels)\s*:\s*/i, '').trim() || null;
  return {
    // Company size / type is free WF4 prose, translated at the display
    // boundary by the same helper the hero cards use.
    shape: s.company_size_type ? companyContext(stripHtml(s.company_size_type), lang) : null,
    altTitles,
    matchPct: score != null ? Math.round(score) : null,
    move: (s.metadata?.move as MoveLevel | undefined) ?? null,
    // Machine metadata is ALWAYS parsed from the canonical English content —
    // that is what keeps this regex reliable (language contract).
    aiImpact: extractAIImpact(s.content || ''),
    salary: readSalary(s.metadata),
  };
}

function getMatch(
  sections: ReportSection[],
  type: string,
  rank: number,
  withDetail: boolean,
  lang: string,
  fallbackTitle: string,
): CareerMatch | null {
  const s = sections.find((x) => x.section_type === type);
  if (!s) return null;
  const score = s.score != null ? Number(s.score) : NaN;
  if (!Number.isFinite(score)) return null;
  // Display prose comes from the user's language (translated body, falling
  // back to canonical English); the extraction patterns cover both languages.
  // The Dutch heading strings are pinned by the translate-section prompt, so
  // they are stable to match against.
  const body = sectionText(s, lang);
  // Prefer the dedicated "Overview" subsection (one to two plain-English
  // sentences defining the role). Legacy reports without an Overview block
  // fall back to the opening sentences of the body.
  const overviewHtml = extractSubsectionContent(body, ['Overview', 'Overzicht']);
  const teaser = overviewHtml ? firstSentences(overviewHtml, 2) : firstSentences(body, 2);
  // Hero card supporting copy: first two sentences of the "Alignment with
  // your ambitions" section. Prose, not bullets — fits compactly under the
  // Overview without restating it.
  const alignmentHtml = withDetail
    ? extractSubsectionContent(body, [
        'Alignment with your ambitions',
        'Aansluiting bij je ambities',
      ])
    : null;
  const alignment = alignmentHtml ? firstSentences(alignmentHtml, 2) : undefined;
  return {
    rank,
    title: stripHtml(sectionTitle(s, lang) || fallbackTitle),
    // Canonical title stays ENGLISH on purpose — it is the machine key the
    // job-search / CV flows match against report_sections.title.
    canonicalTitle: stripHtml(s.title || 'Career match'),
    // Company size / type is free WF4 prose, translated at the display
    // boundary by the same helper the chat and the printed report use.
    shape: s.company_size_type ? companyContext(stripHtml(s.company_size_type), lang) : null,
    matchPct: Math.round(score),
    // Machine metadata is ALWAYS parsed from the canonical English content —
    // that is what keeps this regex reliable (language contract).
    aiImpact: extractAIImpact(s.content || ''),
    move: (s.metadata?.move as MoveLevel | undefined) ?? null,
    salary: readSalary(s.metadata),
    // Teaser shows on all three career cards. Alignment prose only on the Hero.
    teaser,
    alignment,
  };
}

// ── Report accordion model ────────────────────────────────────
// The at-a-glance strip that sits above a career's prose, matching the coach
// chat's career card: company shape, the metric pills, and the alternate
// titles. These live in dedicated report_sections columns / metadata, NOT in
// `content`, which is why the accordion never showed them before — the chat
// gets them baked into its message markdown instead.
interface CareerBodyMeta {
  shape: string | null;
  altTitles: string | null;
  matchPct: number | null;
  move: MoveLevel | null;
  aiImpact: AIImpactLevel | null;
  salary: string | null;
}

interface CareerEntry {
  title: string;
  content: string;
  // Long "Tell me more" text of an outside-the-box career ('' when none).
  detail?: string;
  // report_sections.id for this specific career. Keys the "Not for me"
  // dismissal — see useDismissedCareers.
  sectionId: string;
  sectionType: string;
  meta?: CareerBodyMeta;
}

interface ReportRow {
  id: string;
  title: string;
  oneLiner: string;
  // Single-section rows carry `content`; multi-career groupings (runners,
  // outside, dream) carry `careers` instead and render as tabs.
  content?: string;
  // Meta strip for single-career rows (the top 3). Grouped rows carry it
  // per-career on `careers[n].meta` instead, since each tab has its own.
  meta?: CareerBodyMeta;
  careers?: CareerEntry[];
  // report_sections.id for single-section rows (the top 3). Multi-career rows
  // carry the id per CareerEntry instead. Undefined for About-You rows, which
  // are not dismissible.
  sectionId?: string;
  sectionType?: string;
  // Photo-chip key into SECTION_VISUALS for About-You rows.
  visualKey?: string;
  // Cairn-glyph slot for Career Suggestion rows — uses CareerSlotIcon on a
  // cream chip instead of a nature photograph.
  careerSlot?: CareerSlot;
  // Career-fit radar payload for top-2 / top-3 (where fit_scores +
  // comparison metadata are present). Plots this career against the
  // higher-ranked ones. Mirrors what the chat shows on each career section.
  comparison?: {
    headline: string;
    careers: RadarCareer[];
  };
}

// Generic, non-personalised descriptors.
const ONE_LINERS: Record<string, string> = {
  summary: 'Who you are professionally and what drives your career.',
  approach: 'How you work, lead, and navigate challenges.',
  strengths: 'What sets you apart and how to use it strategically.',
  development: 'Growth opportunities that will help you reach your goals.',
  values: 'What matters most to you and how it shapes the right fit.',
  'top-1': 'Your strongest match.',
  'top-2': 'Career #2 — a close second.',
  'top-3': 'Career #3 — also a strong fit.',
  runners: 'Strong alternatives worth a second look.',
  outside: 'Unconventional paths aligned with your interests.',
  dream: 'An honest reality check on your ideal career.',
};

const FALLBACK_TITLES: Record<string, string> = {
  summary: 'Executive Summary',
  approach: 'Your Approach',
  strengths: 'Your Strengths',
  development: 'Development Areas',
  values: 'Your (Career) Values',
  runners: 'Runner-up Careers',
  outside: 'Outside-the-Box Careers',
  dream: 'Dream Job Analysis',
};

// ── Component ─────────────────────────────────────────────────
export const DashboardV4: React.FC<DashboardV4Props> = ({
  firstName,
  country,
  reportId,
  reportGeneratedAt,
  sections,
  execSummaryStatus = null,
  onOpenExecSummary,
  referralCode,
  referralCount,
  features,
  ladder,
  sponsored = false,
  onNavigate,
  onProfile,
  onSignOut,
  onInvite,
  onOpenShareCard,
  onDownloadPdf,
  pdfLoading = false,
  nav,
  savedResponses,
  pulseStepKey,
  toolkitBanner,
  readOnly = false,
  hideMatchScores = false,
}) => {
  const { t, i18n } = useTranslation('dashboard');
  // Language for report prose/titles: after login this converges with
  // profiles.preferred_language (useLanguage hook). sectionText falls back to
  // canonical English when no translation exists.
  const lang = i18n.language;
  // Row labels: English literals are the defaultValue, so EN is byte-identical
  // and other languages only need keys in public/locales/<lang>/dashboard.json.
  const oneLinerFor = (id: string) => t(`v4.oneLiner.${id}`, ONE_LINERS[id] ?? '');
  const fallbackTitleFor = (id: string) => t(`v4.fallbackTitle.${id}`, FALLBACK_TITLES[id] ?? '');
  const [openSection, setOpenSection] = useState<string | null>(null);
  const accordionRowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  // Deep-link target for the Unlock Toolkit (invite hub). Locked-tool popups
  // on the Jobs page link here via /dashboard?focus=toolkit.
  const toolkitRef = useRef<HTMLDivElement | null>(null);

  // Arriving with ?focus=toolkit (e.g. from a locked-tool popup) scrolls the
  // invite toolkit into view once the dashboard has rendered.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('focus') !== 'toolkit') return;
    const t = setTimeout(() => {
      toolkitRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 250);
    return () => clearTimeout(t);
  }, []);

  // Open a specific accordion row from elsewhere on the dashboard (Hero,
  // secondary matches, More-paths tiles) and scroll it into view. The
  // requestAnimationFrame wait lets the expanded body lay out first so the
  // scroll lands on the opened row, not its still-collapsed footprint.
  const handleOpenSection = (id: string) => {
    setOpenSection(id);
    requestAnimationFrame(() => {
      const node = accordionRowRefs.current[id];
      if (node) node.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const { hero, secondary } = useMemo(() => {
    const fb = t('v4.fallback.careerMatch', { defaultValue: 'Career match' });
    const hero = getMatch(sections, 'top_career_1', 1, true, lang, fb);
    const second = getMatch(sections, 'top_career_2', 2, false, lang, fb);
    const third = getMatch(sections, 'top_career_3', 3, false, lang, fb);
    // Encore shows no match number: its top scores sit within a few points of
    // each other and move a little between runs, so a number reads as more
    // precise than it is. The order still comes from the scores.
    const hide = (m: CareerMatch | null) => (m && hideMatchScores ? { ...m, matchPct: null } : m);
    return {
      hero: hide(hero),
      secondary: [hide(second), hide(third)].filter(Boolean) as CareerMatch[],
    };
  }, [sections, lang, t, hideMatchScores]);

  // "More paths" — one tile per group. Each section_type repeats in the DB
  // (one row per career, split by WF4), so we collect ALL matching rows and
  // surface the career titles as a list on the tile. Tile prose used to be
  // the firstSentences of ONE arbitrary section, which mislead readers into
  // thinking the tile represented a single career.
  const paths = useMemo(() => {
    const build = (type: string, fallbackId: string) => {
      const matches = sections.filter((x) => x.section_type === type);
      if (matches.length === 0) return null;
      return {
        title: fallbackTitleFor(fallbackId),
        descriptor: oneLinerFor(fallbackId),
        careers: matches.map((s) =>
          stripHtml(sectionTitle(s, lang) || t('v4.fallback.career', { defaultValue: 'Career' })),
        ),
      };
    };
    return {
      runners: build('runner_ups', 'runners'),
      outside: build('outside_box', 'outside'),
      dream: build('dream_jobs', 'dream'),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections, lang, t]);

  // Report accordion rows — only rows backed by real sections are shown.
  // /report is gone, so the accordion is the user's report: expanded rows
  // render full sanitized content, not a 3-sentence excerpt.
  const aboutRows = useMemo<ReportRow[]>(() => {
    const map: { id: string; types: string[] }[] = [
      { id: 'summary', types: ['exec_summary', 'executive_summary'] },
      { id: 'approach', types: ['approach', 'personality_team'] },
      { id: 'strengths', types: ['strengths'] },
      { id: 'development', types: ['development'] },
      { id: 'values', types: ['values'] },
    ];
    return map
      .map(({ id, types }) => {
        const s = sections.find((x) => types.includes(x.section_type));
        if (!s) return null;
        return {
          id,
          title: stripHtml(sectionTitle(s, lang) || fallbackTitleFor(id)),
          oneLiner: oneLinerFor(id),
          content: sectionText(s, lang),
        };
      })
      .filter(Boolean) as ReportRow[];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections, lang, t]);

  // "Not for me" dismissals for this report. Declared here, unconditionally
  // and above every return, because the rows memo below sinks dismissed
  // careers to the bottom of their group.
  const dismissal = useDismissedCareers(reportId);

  // Post-report coach: off in the read-only demo; otherwise follows the
  // app_flags kill switch and whether the first chat is finished.
  const coachAccess = useCoachAccess(readOnly ? undefined : reportId);
  const coachOn = !readOnly && coachAccess.available;

  const careerRows = useMemo<ReportRow[]>(() => {
    const rows: ReportRow[] = [];
    // Top 3 — one accordion row per career so hero/secondary "Open" buttons
    // can target the specific career the user clicked.
    const topMap: {
      id: string;
      type: string;
      rank: 1 | 2 | 3;
      slot: CareerSlot;
    }[] = [
      { id: 'top-1', type: 'top_career_1', rank: 1, slot: 'primary' },
      { id: 'top-2', type: 'top_career_2', rank: 2, slot: 'second' },
      { id: 'top-3', type: 'top_career_3', rank: 3, slot: 'third' },
    ];
    // Colors match the chat's CareerComparisonCard so the radar reads
    // identically in both places.
    const RADAR_FOCAL_COLOR = '#0d9488';
    const RADAR_NON_FOCAL: Record<string, string> = {
      top_career_1: '#d97706',
      top_career_2: '#6366f1',
    };
    const TOP_TYPES = ['top_career_1', 'top_career_2', 'top_career_3'];

    for (const { id, type, slot } of topMap) {
      const s = sections.find((x) => x.section_type === type);
      if (!s) continue;

      // Build the comparison radar payload for top-2 and top-3 (where the
      // chat surfaces "How it differs from your other top role(s)").
      let comparison: ReportRow['comparison'];
      const focalIndex = TOP_TYPES.indexOf(type);
      const fit = s.metadata?.fit_scores;
      const cmp = s.metadata?.comparison;
      if (focalIndex >= 1 && fit && cmp) {
        const careersForRadar: RadarCareer[] = [];
        for (let i = 0; i <= focalIndex; i++) {
          const peerType = TOP_TYPES[i];
          const peer = sections.find((x) => x.section_type === peerType);
          const peerFit = peer?.metadata?.fit_scores;
          if (!peer || !peerFit) continue;
          const isFocal = peerType === type;
          careersForRadar.push({
            label: stripHtml(
              sectionTitle(peer, lang) ||
                t('v4.fallback.careerN', { n: i + 1, defaultValue: 'Career {{n}}' }),
            ),
            scores: peerFit,
            color: isFocal ? RADAR_FOCAL_COLOR : RADAR_NON_FOCAL[peerType] ?? '#64748b',
            focal: isFocal,
          });
        }
        if (careersForRadar.length >= 2) {
          // Comparison headline is WF4 prose — prefer its stored translation.
          const cmpI18n = s.content_i18n?.[lang.slice(0, 2)]?.comparison;
          comparison = {
            headline: cmpI18n?.headline || cmp.headline,
            careers: careersForRadar,
          };
        }
      }

      rows.push({
        id,
        title: stripHtml(
          sectionTitle(s, lang) || t('v4.fallback.careerMatch', { defaultValue: 'Career match' }),
        ),
        oneLiner: oneLinerFor(id),
        content: sectionText(s, lang),
        careerSlot: slot,
        comparison,
        sectionId: s.id,
        sectionType: s.section_type,
        meta: bodyMetaFor(s, lang, hideMatchScores),
      });
    }

    // Runner-ups / outside-box / dream — these section_types repeat in the
    // DB (one row per career, split on ---CAREER_SPLIT--- by WF4). Collect
    // all matching sections per group and render as one accordion row with
    // inner tabs, one tab per career.
    const groups: { id: string; type: string; slot: CareerSlot }[] = [
      { id: 'runners', type: 'runner_ups', slot: 'runnerups' },
      { id: 'outside', type: 'outside_box', slot: 'outside' },
      { id: 'dream', type: 'dream_jobs', slot: 'dream' },
    ];
    for (const { id, type, slot } of groups) {
      const matches = sections.filter((x) => x.section_type === type);
      if (matches.length === 0) continue;
      // Dismissed careers sink to the bottom of their group; everything else
      // keeps its original order (Array#sort is stable).
      const ordered = [...matches].sort((a, b) => {
        const ad = dismissal.bySectionId.has(a.id) ? 1 : 0;
        const bd = dismissal.bySectionId.has(b.id) ? 1 : 0;
        return ad - bd;
      });
      rows.push({
        id,
        title: fallbackTitleFor(id),
        oneLiner: oneLinerFor(id),
        careers: ordered.map((s) => ({
          title: stripHtml(
            sectionTitle(s, lang) || t('v4.fallback.career', { defaultValue: 'Career' }),
          ),
          content: sectionText(s, lang),
          detail: deepDetailText(s, lang),
          sectionId: s.id,
          sectionType: s.section_type,
          meta: bodyMetaFor(s, lang, hideMatchScores),
        })),
        careerSlot: slot,
      });
    }
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections, lang, t, dismissal.bySectionId]);

  // Arriving with ?open=<row id> (e.g. /demo/dashboard?open=top-1 from the
  // /partners page) opens that report row and scrolls to it, once the rows
  // exist. Only the first arrival: closing the row afterwards sticks.
  const openParamDone = useRef(false);
  useEffect(() => {
    if (openParamDone.current) return;
    const id = new URLSearchParams(window.location.search).get('open');
    if (!id) return;
    if (![...aboutRows, ...careerRows].some((row) => row.id === id)) return;
    openParamDone.current = true;
    setOpenSection(id);
    // A timeout, not handleOpenSection's rAF: the row needs its expanded
    // layout first, and the offset keeps the row's title clear of the demo's
    // sticky header and banner.
    // No cleanup: a later rows update would cancel the scroll, and the ref
    // guard above stops it from being scheduled again.
    setTimeout(() => {
      const node = accordionRowRefs.current[id];
      if (node) window.scrollTo({ top: node.getBoundingClientRect().top + window.scrollY - 120, behavior: 'smooth' });
    }, 350);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aboutRows, careerRows]);

  // ── Chart data builders ──────────────────────────────────────
  // Derivations live in reportChartData.ts so the print/PDF document
  // builds identical payloads from the same sections.
  const radarAxes = useMemo(() => buildRadarAxes(sections), [sections]);
  // The career map reads the FILTERED list, matching the PDF. Plotting the
  // unfiltered one left a set-aside runner-up as a bubble on the map with its
  // title in the legend directly underneath, while its tab was struck through
  // and the PDF had dropped it — and the map is what the user is looking at
  // when they click, so the disagreement was visible immediately.
  //
  // filterDismissed only drops the repeating groups (runner_ups, outside_box,
  // dream_jobs). A set-aside top-3 career stays plotted and keeps its rank,
  // which is the same rule the accordion and the PDF follow: the top 3 are
  // marked, never removed, and no dismissal ever promotes career 2 into the
  // hero slot.
  const keptForCharts = useMemo(
    () => filterDismissed(sections, dismissal.dismissed),
    [sections, dismissal.dismissed],
  );
  const careerMapPoints = useMemo(
    () => buildCareerMapPoints(keptForCharts, lang),
    [keptForCharts, lang],
  );
  const compareCareers = useMemo(() => buildCompareCareers(sections, lang), [sections, lang]);
  const compareCareersRich = useMemo(() => buildCompareCareersRich(sections, lang), [sections, lang]);

  // Personality stat — names only, no numeric value. With a 1–10 integer
  // scale across 5 axes the digits tie too often to be meaningful; the
  // banner instead names the dimension(s) carrying the strongest signal.
  const radarLeadStat = useMemo<{ label: string } | null>(() => {
    if (radarAxes.length === 0) return null;
    const max = Math.max(...radarAxes.map((a) => a.score));
    const leads = radarAxes.filter((a) => Math.abs(a.score - max) < 0.05);

    if (leads.length === radarAxes.length) {
      return {
        label: t('v4.radarBanner.balanced', {
          count: radarAxes.length,
          defaultValue: 'Balanced across all {{count}} dimensions.',
        }),
      };
    }
    // Axis names are English keys; translate them for prose (no line breaks).
    const names = leads.map((a) =>
      personalityAxisLabel(a.label, lang).replace(/-\n/g, '').replace(/\n/g, ' '),
    );
    if (leads.length === 1) {
      return {
        label: t('v4.radarBanner.lead1', {
          one: names[0],
          defaultValue: 'Strongest dimension: {{one}}.',
        }),
      };
    }
    if (leads.length === 2) {
      return {
        label: t('v4.radarBanner.lead2', {
          one: names[0],
          two: names[1],
          defaultValue: 'Strongest dimensions: {{one}} and {{two}}.',
        }),
      };
    }
    // 3+ leaders — comma list with Oxford-style "and" on the last item.
    const head = names.slice(0, -1).join(', ');
    const tail = names[names.length - 1];
    return {
      label: t('v4.radarBanner.leadMany', {
        head,
        tail,
        defaultValue: 'Strongest dimensions: {{head}}, and {{tail}}.',
      }),
    };
  }, [radarAxes, t, lang]);
  const sweetSpotCount = useMemo(
    () => careerMapPoints.filter((p) => p.x <= 0.5 && p.y <= 0.5 && p.rank).length,
    [careerMapPoints],
  );

  const resumeFeature = features.find((f) => f.key === 'resume');
  const resumeUnlocked = resumeFeature?.unlocked ?? false;

  // Per-career "Find open roles" navigation. Always lands on the filter page
  // (mode=search) so the user re-runs the search instead of seeing stale prior
  // results that may not even include the role they just clicked. When a
  // careerTitle is provided (per-card click), the filter page pre-selects that
  // career and clears any previous picks for a focused start.
  //
  // No referral gate: job search is open to every report (4 free searches,
  // see useJobSearchCredits). The referral removes the cap, it does not grant
  // access — so this must never bounce to the invite modal. The Jobs page
  // itself handles the out-of-searches case.
  const handleFindRoles = (careerTitle?: string) => {
    const params = new URLSearchParams({ mode: 'search' });
    if (careerTitle) params.set('career', careerTitle);
    onNavigate(`/jobs?${params.toString()}`);
  };

  // Per-career "Tailor CV" navigation. Locked features bounce to the invite
  // modal, same pattern as jobs. The CV page reads `career` from the URL so
  // the picker can pre-select the right role on arrival.
  const handleTailorCV = (careerTitle?: string) => {
    if (!resumeUnlocked) {
      onInvite();
      return;
    }
    const params = new URLSearchParams();
    if (careerTitle) params.set('career', careerTitle);
    const query = params.toString();
    onNavigate(query ? `/custom-resume?${query}` : '/custom-resume');
  };

  // Phones (<768px) collapse every side-by-side grid to a single column
  // and pull the type sizes in; the layout below is otherwise unchanged.
  const mobile = useIsMobile();

  const reportDate = reportGeneratedAt
    ? formatDate(reportGeneratedAt, i18n.language, { month: 'short', day: 'numeric', year: 'numeric' })
    : null;

  const page = (
    <LakeBackground intensity="normal">
      {/* Accordion prose rules the inline style prop can't express
          (:first-child, ::marker). Mounted once for the whole page. */}
      <style>{ACCORDION_BODY_CSS}</style>
      {nav ?? <DashboardAppNav firstName={firstName} onProfile={onProfile} onSignOut={onSignOut} />}

      <div style={{ maxWidth: 1320, margin: '0 auto', padding: mobile ? '28px 16px 64px' : '48px 32px 80px' }}>
        {/* ─── Welcome ─── */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            marginBottom: 40,
            gap: 24,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <Eyebrow>
              {t('v4.welcome.eyebrow', { defaultValue: 'YOUR CAREER PROFILE · REPORT READY' })}
            </Eyebrow>
            <h1
              style={{
                fontFamily: FONT_DISPLAY,
                fontWeight: 700,
                fontSize: mobile ? 36 : 56,
                letterSpacing: '-0.03em',
                color: '#fff',
                margin: '12px 0 8px 0',
                lineHeight: 1.0,
              }}
            >
              {firstName
                ? t('v4.welcome.title', { name: firstName, defaultValue: 'Welcome back, {{name}}.' })
                : t('v4.welcome.titleNoName', { defaultValue: 'Welcome back.' })}
            </h1>
            <p
              style={{
                fontFamily: FONT_BODY,
                fontSize: 17,
                fontWeight: 500,
                color: 'rgba(255,255,255,0.75)',
                maxWidth: 600,
                lineHeight: 1.5,
                margin: 0,
              }}
            >
              {t('v4.welcome.sub', {
                defaultValue:
                  "Your strongest career matches are below. Open any one for the full breakdown, then find live openings when you're ready.",
              })}
            </p>
          </div>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              alignItems: mobile ? 'flex-start' : 'flex-end',
              color: 'rgba(255,255,255,0.5)',
              fontFamily: FONT_BODY,
              fontSize: 12,
              fontWeight: 500,
            }}
          >
            {reportDate && (
              <span>
                {t('v4.welcome.generated', {
                  date: reportDate,
                  defaultValue: 'Report generated · {{date}}',
                })}
              </span>
            )}
            <span>
              {[t('v4.welcome.profile', { defaultValue: 'Profile' }), firstName, country]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        </div>

        {/* ─── Executive summary status banner (async WF7) ─── */}
        <ExecSummaryBanner status={execSummaryStatus} onOpen={onOpenExecSummary} />

        {/* ─── HERO + secondary stack ─── */}
        {hero && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: secondary.length > 0 && !mobile ? '1.65fr 1fr' : '1fr',
              gap: 24,
              marginBottom: 24,
            }}
          >
            <HeroMatch
              match={hero}
              onOpenBreakdown={() => handleOpenSection('top-1')}
              onFindRoles={handleFindRoles}
              onTailorCV={handleTailorCV}
              resumeUnlocked={resumeUnlocked}
              compareCareers={compareCareers}
              compareCareersRich={compareCareersRich}
              lang={lang}
            />
            {secondary.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                {secondary.map((m) => (
                  <SecondaryMatch
                    key={m.rank}
                    match={m}
                    onOpen={() => handleOpenSection(`top-${m.rank}`)}
                    onFindRoles={handleFindRoles}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* ─── Post-report coach (only when available) ─── */}
        {coachOn && <CoachCard reportId={reportId} access={coachAccess} />}

        {/* ─── Share promo (sits right under the top-3 row) ─── */}
        <SharePromoBlock
          heroTitle={
            hero?.title ??
            t('v4.fallback.bestFitCareer', { defaultValue: 'Your best-fit career' })
          }
          heroShape={hero?.shape ?? null}
          heroPct={hero?.matchPct ?? 0}
          onGenerate={onOpenShareCard}
        />

        {/* ─── More paths ─── */}
        {(paths.runners || paths.outside || paths.dream) && (
          <section style={{ marginTop: 16, marginBottom: 48 }}>
            <div style={{ marginBottom: 16 }}>
              <Eyebrow>
                {t('v4.paths.eyebrow', { defaultValue: 'MORE PATHS WORTH CONSIDERING' })}
              </Eyebrow>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: mobile ? '1fr' : 'repeat(3, 1fr)', gap: 20 }}>
              {paths.runners && (
                <PathsTile
                  slot="runnerups"
                  title={paths.runners.title}
                  descriptor={paths.runners.descriptor}
                  accent={PALETTE.teal}
                  careers={paths.runners.careers}
                  onOpen={() => handleOpenSection('runners')}
                />
              )}
              {paths.outside && (
                <PathsTile
                  slot="outside"
                  title={paths.outside.title}
                  descriptor={paths.outside.descriptor}
                  accent={PALETTE.goldBright}
                  careers={paths.outside.careers}
                  onOpen={() => handleOpenSection('outside')}
                />
              )}
              {paths.dream && (
                <PathsTile
                  slot="dream"
                  title={paths.dream.title}
                  descriptor={paths.dream.descriptor}
                  accent={PALETTE.blue}
                  careers={paths.dream.careers}
                  onOpen={() => handleOpenSection('dream')}
                />
              )}
            </div>
          </section>
        )}

        {/* "Profile at a glance" row removed — the personality radar and
            career map are now full-width banner headers for each report
            group below. */}

        {/* ─── Unlock toolkit ─── */}
        <div ref={toolkitRef} style={{ scrollMarginTop: 16 }}>
          {toolkitBanner}
          <UnlockToolkit
            referralCode={referralCode}
            referralCount={referralCount}
            ladder={ladder}
            sponsored={sponsored}
            pulseStepKey={pulseStepKey}
            onInvite={onInvite}
            onNavigate={onNavigate}
          />
        </div>

        {/* ─── Full report header ─── */}
        {(aboutRows.length > 0 || careerRows.length > 0) && (
          <div
            style={{
              marginBottom: 20,
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'space-between',
              gap: 20,
              flexWrap: 'wrap',
            }}
          >
          {/* Explicit basis so the row wraps predictably: below ~320px of
              room for the copy, the button drops to its own line instead of
              crushing the heading. */}
          <div style={{ flex: '1 1 320px', minWidth: 0 }}>
            <Eyebrow>
              {t('v4.reportHeader.eyebrow', { defaultValue: 'YOUR FULL REPORT · REFERENCE' })}
            </Eyebrow>
            <h3
              style={{
                fontFamily: FONT_DISPLAY,
                fontWeight: 700,
                fontSize: 28,
                letterSpacing: '-0.02em',
                color: '#fff',
                margin: '8px 0 4px 0',
              }}
            >
              {t('v4.reportHeader.title', {
                defaultValue: 'Everything you walked through with your coach',
              })}
            </h3>
            <p
              style={{
                fontFamily: FONT_BODY,
                fontSize: 14,
                fontWeight: 500,
                color: 'rgba(255,255,255,0.6)',
                margin: 0,
                maxWidth: 540,
              }}
            >
              {t('v4.reportHeader.sub', {
                defaultValue: 'Open any section to revisit.',
              })}
            </p>
          </div>

          {/* The PDF lives HERE, next to the full report, because this is the
              only block on the page that stands for the whole document —
              everything above it is one slice (a match, a share card, the
              summary). The copy beside it already says "revisit"; this is the
              take-it-with-you version of the same idea. */}
          {onDownloadPdf && <DownloadReportButton onClick={onDownloadPdf} loading={pdfLoading} />}
          </div>
        )}

        {/* ─── About you — single container, accordion left, chart right ─── */}
        {aboutRows.length > 0 && (
          <section style={{ marginBottom: 32 }}>
            <div
              style={{
                background: 'rgba(18, 46, 59, 0.62)',
                backdropFilter: 'blur(16px)',
                WebkitBackdropFilter: 'blur(16px)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: 24,
                overflow: 'hidden',
                boxShadow: '0 30px 60px -24px rgba(0,0,0,0.5)',
                display: 'grid',
                gridTemplateColumns:
                  radarAxes.length > 0 && !mobile ? 'minmax(0, 1.4fr) minmax(280px, 1fr)' : '1fr',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ padding: '22px 28px 16px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                  <Eyebrow>
                    {t('v4.reportHeader.aboutEyebrow', {
                      count: aboutRows.length,
                      defaultValue: 'ABOUT YOU · {{count}} SECTIONS',
                    })}
                  </Eyebrow>
                </div>
                {(execSummaryStatus === 'pending' || execSummaryStatus === 'timedout') && (
                  <ExecSummaryPlaceholderRow status={execSummaryStatus} />
                )}
                {aboutRows.map((row, i) => (
                  <ReportAccordionRow
                    key={row.id}
                    row={row}
                    isOpen={openSection === row.id}
                    isLast={i === aboutRows.length - 1}
                    onToggle={() => setOpenSection(openSection === row.id ? null : row.id)}
                    registerRef={(node) => {
                      accordionRowRefs.current[row.id] = node;
                    }}
                    dismissal={dismissal}
                    readOnly={readOnly}
                  />
                ))}
              </div>

              {radarAxes.length > 0 && (
                <div style={{ padding: 20, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                  <div style={{ position: 'sticky', top: 24 }}>
                    <V4ChartBanner
                      layout="vertical"
                      eyebrow={t('v4.radarBanner.eyebrow', { defaultValue: 'PERSONALITY RADAR' })}
                      icon={<Activity size={14} />}
                      title={t('v4.radarBanner.title', { defaultValue: 'How you actually work' })}
                      blurb={t('v4.radarBanner.blurb', {
                        defaultValue:
                          'Your operating profile across five dimensions, built from the assessment and pressure-tested by your coach.',
                      })}
                      meta={t('v4.radarBanner.meta', {
                        count: radarAxes.length,
                        defaultValue: '{{count}} axes',
                      })}
                      stat={radarLeadStat ?? undefined}
                      chart={<V4PersonalityRadarSVG axes={radarAxes} lang={lang} />}
                    />
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Saved coaching responses from the "about you" chapter, tucked under
            its report sections. Renders nothing if none saved. */}
        <V4SavedResponses reportId={reportId} chapter="about-you" responses={savedResponses} />

        {/* ─── Career suggestions — single container, accordion left, map right ─── */}
        {careerRows.length > 0 && (
          <section style={{ marginBottom: 16 }}>
            <div
              style={{
                background: 'rgba(18, 46, 59, 0.62)',
                backdropFilter: 'blur(16px)',
                WebkitBackdropFilter: 'blur(16px)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: 24,
                overflow: 'hidden',
                boxShadow: '0 30px 60px -24px rgba(0,0,0,0.5)',
                display: 'grid',
                gridTemplateColumns:
                  careerMapPoints.length > 0 && !mobile ? 'minmax(0, 1.4fr) minmax(280px, 1fr)' : '1fr',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    padding: '22px 28px 16px',
                    borderBottom: '1px solid rgba(255,255,255,0.06)',
                    background: 'rgba(39,161,161,0.04)',
                  }}
                >
                  <Eyebrow>
                    {t('v4.reportHeader.careersEyebrow', {
                      count: careerRows.length,
                      defaultValue: 'CAREER SUGGESTIONS · {{count}} SECTIONS',
                    })}
                  </Eyebrow>
                </div>
                {careerRows.map((row, i) => (
                  <ReportAccordionRow
                    key={row.id}
                    row={row}
                    isOpen={openSection === row.id}
                    isLast={i === careerRows.length - 1}
                    onToggle={() => setOpenSection(openSection === row.id ? null : row.id)}
                    registerRef={(node) => {
                      accordionRowRefs.current[row.id] = node;
                    }}
                    dismissal={dismissal}
                    readOnly={readOnly}
                  />
                ))}
              </div>

              {careerMapPoints.length > 0 && (
                <div style={{ padding: 20, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                  <div style={{ position: 'sticky', top: 24 }}>
                    <V4ChartBanner
                      layout="vertical"
                      eyebrow={t('v4.mapBanner.eyebrow', { defaultValue: 'CAREER MAP' })}
                      icon={<MapIcon size={14} />}
                      title={t('v4.mapBanner.title', { defaultValue: 'Where the matches sit' })}
                      blurb={t('v4.mapBanner.blurb', {
                        defaultValue:
                          'Your top roles plotted by match strength against AI-exposure risk. Sweet spot is top-left; bottom-right is the walk-away zone.',
                      })}
                      stat={
                        sweetSpotCount > 0
                          ? {
                              value: String(sweetSpotCount),
                              label: t('v4.mapBanner.stat', {
                                count: sweetSpotCount,
                                defaultValue: 'top matches land in the safe-strong quadrant.',
                              }),
                            }
                          : undefined
                      }
                      legend={<V4CareerMapLegend points={careerMapPoints} lang={lang} />}
                      chart={<V4CareerMapSVG points={careerMapPoints} lang={lang} />}
                    />
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Saved coaching responses from the career chapter, under its report
            sections. Also carries the conversation-wide "Chat wrap-up summary"
            (the chat_highlights section) as a collapsed top row — shown here
            once, at the end of the report. Renders nothing if both are empty. */}
        <V4SavedResponses
          reportId={reportId}
          chapter="career"
          responses={savedResponses}
          wrapUpSummary={sections.find((s) => s.section_type === 'chat_highlights')?.content ?? null}
        />
      </div>
    </LakeBackground>
  );

  return coachOn ? <CoachLinkProvider>{page}</CoachLinkProvider> : page;
};

// ── Hero match (#1) ──────────────────────────────────────────
// Front-facing card with a permanent comparison radar in the bottom-right
// (no flip). Three actions stacked on the left: Why this fits / Find this
// role / Tailor CV to this role. "Tailor CV" gates on the resume feature flag
// and bounces to the invite modal when locked; "Find this role" never does —
// job search is open to everyone.
const HeroMatch: React.FC<{
  match: CareerMatch;
  resumeUnlocked: boolean;
  onOpenBreakdown: () => void;
  onFindRoles: (careerTitle?: string) => void;
  onTailorCV: (careerTitle?: string) => void;
  compareCareers: CompareCareer[];
  compareCareersRich: RadarCareer[];
  // Display language for the radar's axis labels/tooltips. Was referenced
  // here without being in scope at all — a runtime ReferenceError (Vite
  // builds don't typecheck) that crashed the dashboard for any report
  // with fit_scores on its top careers.
  lang: string;
}> = ({
  match,
  resumeUnlocked,
  onOpenBreakdown,
  onFindRoles,
  onTailorCV,
  compareCareers,
  compareCareersRich,
  lang,
}) => {
  // Only render the radar when there's something to compare against.
  const showRadar = compareCareers.length >= 2;
  // No hover on a phone, and the back face's 520px radar would not fit
  // anyway: the flip is desktop-only, the compact radar still shows.
  const mobile = useIsMobile();
  // Hovering the small radar panel flips the WHOLE Hero card to the detail
  // view on the back. The card stays flipped while the mouse is anywhere on
  // it; un-flips when the cursor leaves the card entirely. Scoping the flip
  // trigger to the radar (not the whole card) avoids accidental flips while
  // the user is just reading the alignment text or about to click a button.
  const [flipped, setFlipped] = useState(false);
  // Legend hover/tap → highlight that career's polygon in the big radar
  // (same interaction as the chat's comparison card).
  const [radarHighlight, setRadarHighlight] = useState<string | null>(null);
  const { t } = useTranslation('dashboard');
  return (
    <article
      onMouseLeave={() => setFlipped(false)}
      style={{
        position: 'relative',
        perspective: 1600,
      }}
    >
      <div
        style={{
          position: 'relative',
          display: 'grid',
          gridTemplateAreas: '"stack"',
          transformStyle: 'preserve-3d',
          transition: 'transform 650ms cubic-bezier(0.4, 0, 0.2, 1)',
          transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
        }}
      >
        {/* ── FRONT — the standard Hero card ── */}
        <div
          style={{
            gridArea: 'stack',
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
            position: 'relative',
            overflow: 'hidden',
            background: 'rgba(18, 46, 59, 0.62)',
            backdropFilter: 'blur(18px)',
            WebkitBackdropFilter: 'blur(18px)',
            border: '1px solid rgba(255, 255, 255, 0.10)',
            borderRadius: 28,
            padding: mobile ? 22 : 36,
            boxShadow: '0 40px 80px -28px rgba(0,0,0,0.55)',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          {/* Soft gold glow */}
          <div
            style={{
              position: 'absolute',
              top: -60,
              right: -60,
              width: 320,
              height: 320,
              background: 'radial-gradient(circle, rgba(212,160,36,0.20) 0%, rgba(212,160,36,0) 70%)',
              pointerEvents: 'none',
            }}
          />

          {/* Eyebrow */}
          <Eyebrow>{t('v4.hero.eyebrow', { defaultValue: 'STRONGEST MATCH · CAREER #1' })}</Eyebrow>

          {/* Title + shape */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <h2
              style={{
                fontFamily: FONT_DISPLAY,
                fontWeight: 700,
                fontSize: mobile ? 30 : 44,
                letterSpacing: '-0.03em',
                lineHeight: 1.05,
                color: '#fff',
                margin: 0,
              }}
            >
              {match.title}
            </h2>
            {match.shape && (
              <div style={{ fontFamily: FONT_BODY, fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,0.65)' }}>
                {match.shape}
              </div>
            )}
          </div>

          {/* Metric pills — Match · Readiness · AI risk, in one scannable row */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            {match.matchPct != null && <MatchPill pct={match.matchPct} />}
            {match.move && <MovePill level={match.move} careerTitle={match.title} />}
            {match.aiImpact && <AIImpactPill label={match.aiImpact} />}
            {match.salary && <SalaryPill range={match.salary} />}
          </div>

          {match.teaser && (
            <p
              style={{
                fontFamily: FONT_BODY,
                fontWeight: 500,
                fontSize: 15.5,
                lineHeight: 1.55,
                color: 'rgba(255,255,255,0.85)',
                margin: 0,
              }}
            >
              {match.teaser}
            </p>
          )}

          {(match.alignment || showRadar) && (
            <div
              style={{
                display: 'flex',
                gap: 24,
                alignItems: 'stretch',
                flexWrap: 'wrap',
                paddingTop: 4,
                marginTop: 'auto',
              }}
            >
              <div
                style={{
                  flex: '1 1 280px',
                  minWidth: 220,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 16,
                }}
              >
                {match.alignment && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <Eyebrow>
                      {t('v4.hero.alignment', { defaultValue: 'ALIGNMENT WITH YOUR AMBITIONS' })}
                    </Eyebrow>
                    <p
                      style={{
                        fontFamily: FONT_BODY,
                        fontWeight: 500,
                        fontSize: 14,
                        lineHeight: 1.55,
                        color: 'rgba(255,255,255,0.88)',
                        margin: '4px 0 0 0',
                      }}
                    >
                      {match.alignment}
                    </p>
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 'auto' }}>
                  <div>
                    <button
                      type="button"
                      onClick={onOpenBreakdown}
                      style={{
                        background: PALETTE.teal,
                        color: '#fff',
                        border: 'none',
                        padding: '12px 20px',
                        borderRadius: 9999,
                        fontFamily: FONT_BODY,
                        fontWeight: 700,
                        fontSize: 14,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        cursor: 'pointer',
                        boxShadow: '0 10px 24px -8px rgba(39,161,161,0.55)',
                      }}
                    >
                      {t('v4.hero.why', { defaultValue: 'Why this fits' })}{' '}
                      <ArrowRight size={16} />
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => onFindRoles(match.canonicalTitle)}
                      style={{
                        background: 'transparent',
                        color: '#fff',
                        border: '1px solid rgba(255,255,255,0.22)',
                        padding: '12px 18px',
                        borderRadius: 9999,
                        fontFamily: FONT_BODY,
                        fontWeight: 700,
                        fontSize: 13.5,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        cursor: 'pointer',
                      }}
                    >
                      <Briefcase size={14} />
                      {t('v4.hero.findRole', { defaultValue: 'Find this role' })}
                    </button>
                    <button
                      type="button"
                      onClick={() => onTailorCV(match.canonicalTitle)}
                      style={{
                        background: 'transparent',
                        color: '#fff',
                        border: '1px solid rgba(255,255,255,0.22)',
                        padding: '12px 18px',
                        borderRadius: 9999,
                        fontFamily: FONT_BODY,
                        fontWeight: 700,
                        fontSize: 13.5,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        cursor: 'pointer',
                      }}
                    >
                      {resumeUnlocked ? <FileText size={14} /> : <Lock size={14} />}
                      {resumeUnlocked
                        ? t('v4.hero.tailorCv', { defaultValue: 'Tailor CV to this role' })
                        : t('v4.hero.tailorCvLocked', { defaultValue: 'Tailor CV · locked' })}
                    </button>
                  </div>
                </div>
              </div>

              {showRadar && (
                <div
                  onMouseEnter={() => {
                    if (!mobile) setFlipped(true);
                  }}
                  style={{
                    flex: '1 1 280px',
                    minWidth: 240,
                    background:
                      'radial-gradient(circle at 85% 15%, rgba(39,161,161,0.10), transparent 60%),' +
                      'radial-gradient(circle at 12% 90%, rgba(212,160,36,0.08), transparent 55%),' +
                      '#ECE4D2',
                    border: '1px solid rgba(201, 182, 144, 0.5)',
                    borderRadius: 20,
                    padding: '14px 16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <span
                    style={{
                      fontFamily: FONT_DISPLAY,
                      fontWeight: 700,
                      fontSize: 10.5,
                      letterSpacing: '0.22em',
                      textTransform: 'uppercase',
                      color: PALETTE.tealDeep,
                    }}
                  >
                    {t('v4.hero.compare', { defaultValue: 'How it compares · hover for detail' })}
                  </span>
                  <V4CompareRadarSVG
                    careers={compareCareers}
                    focalRank={1}
                    variant="compact"
                    lang={lang}
                  />
                  <V4CompareLegend careers={compareCareers} focalRank={1} />
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── BACK — full detail view, cream paper, big interactive radar ── */}
        {showRadar && !mobile && (
          <div
            style={{
              gridArea: 'stack',
              backfaceVisibility: 'hidden',
              WebkitBackfaceVisibility: 'hidden',
              transform: 'rotateY(180deg)',
              background:
                'radial-gradient(circle at 85% 15%, rgba(39,161,161,0.10), transparent 60%),' +
                'radial-gradient(circle at 12% 90%, rgba(212,160,36,0.08), transparent 55%),' +
                '#ECE4D2',
              border: '1px solid rgba(201, 182, 144, 0.5)',
              borderRadius: 28,
              padding: 36,
              boxShadow: '0 40px 80px -28px rgba(0,0,0,0.55)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
              <span
                style={{
                  fontFamily: FONT_DISPLAY,
                  fontWeight: 700,
                  fontSize: 11,
                  letterSpacing: '0.22em',
                  textTransform: 'uppercase',
                  color: PALETTE.tealDeep,
                }}
              >
                {t('v4.hero.backEyebrow', {
                  defaultValue: 'HOW IT DIFFERS FROM YOUR OTHER TOP ROLES',
                })}
              </span>
              <span style={{ fontFamily: FONT_BODY, fontSize: 11, fontWeight: 700, color: PALETTE.inkSoft }}>
                {t('v4.hero.backHint', {
                  defaultValue: 'Hover an axis label to see what it measures',
                })}
              </span>
            </div>
            <p
              style={{
                fontFamily: FONT_BODY,
                fontSize: 13.5,
                fontWeight: 500,
                color: PALETTE.inkMuted,
                lineHeight: 1.55,
                margin: 0,
              }}
            >
              {t('v4.hero.backBlurb', {
                defaultValue:
                  'Five axes that shape day-to-day fit. The filled polygon is your strongest match; the outlined polygons are your other top roles. Distance from the centre is the score on each axis.',
              })}
            </p>
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: 320,
              }}
            >
              <CareerComparisonRadar
                careers={compareCareersRich}
                size={520}
                lang={lang}
                highlightedLabel={radarHighlight}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {compareCareersRich.map((c, i) => (
                <span
                  key={c.label}
                  onMouseEnter={() => setRadarHighlight(c.label)}
                  onMouseLeave={() => setRadarHighlight(null)}
                  onClick={() =>
                    setRadarHighlight((prev) => (prev === c.label ? null : c.label))
                  }
                  style={{
                    cursor: 'pointer',
                    width: 'fit-content',
                    opacity: radarHighlight && radarHighlight !== c.label ? 0.45 : 1,
                    transition: 'opacity 150ms ease',
                    fontFamily: FONT_BODY,
                    fontSize: 13.5,
                    fontWeight: 700,
                    color: c.color,
                  }}
                >
                  {i + 1}. {c.label}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </article>
  );
};

// ── Secondary match (#2 / #3) ─────────────────────────────────
const SecondaryMatch: React.FC<{
  match: CareerMatch;
  onOpen: () => void;
  onFindRoles: (careerTitle?: string) => void;
}> = ({ match, onOpen, onFindRoles }) => {
  const { t } = useTranslation('dashboard');
  return (
  <article
    style={{
      background: 'rgba(18, 46, 59, 0.55)',
      backdropFilter: 'blur(14px)',
      WebkitBackdropFilter: 'blur(14px)',
      border: '1px solid rgba(255, 255, 255, 0.08)',
      borderRadius: 20,
      padding: 22,
      display: 'flex',
      flexDirection: 'column',
      gap: 12,
      flex: 1,
      boxShadow: '0 24px 50px -22px rgba(0,0,0,0.4)',
    }}
  >
    <Eyebrow>
      {t('v4.secondary.eyebrow', { rank: match.rank, defaultValue: 'CAREER #{{rank}}' })}
    </Eyebrow>
    <h3
      style={{
        fontFamily: FONT_DISPLAY,
        fontWeight: 700,
        fontSize: 22,
        letterSpacing: '-0.018em',
        lineHeight: 1.18,
        color: '#fff',
        margin: 0,
      }}
    >
      {match.title}
    </h3>
    {match.shape && (
      <div style={{ fontFamily: FONT_BODY, fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,0.6)' }}>
        {match.shape}
      </div>
    )}
    {/* Metric pills — Match · Readiness · AI risk, in one scannable row */}
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      {match.matchPct != null && <MatchPill pct={match.matchPct} />}
      {match.move && <MovePill level={match.move} careerTitle={match.title} />}
      {match.aiImpact && <AIImpactPill label={match.aiImpact} />}
      {match.salary && <SalaryPill range={match.salary} />}
    </div>
    {match.teaser && (
      <p
        style={{
          fontFamily: FONT_BODY,
          fontWeight: 500,
          fontSize: 13.5,
          lineHeight: 1.5,
          color: 'rgba(255,255,255,0.78)',
          margin: 0,
        }}
      >
        {match.teaser}
      </p>
    )}
    <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
      <button
        type="button"
        onClick={onOpen}
        style={{
          flex: 1,
          background: 'rgba(39,161,161,0.16)',
          color: '#fff',
          border: '1px solid rgba(39,161,161,0.32)',
          padding: '8px 12px',
          borderRadius: 9999,
          fontFamily: FONT_BODY,
          fontWeight: 700,
          fontSize: 12.5,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          cursor: 'pointer',
        }}
      >
        {t('v4.secondary.open', { defaultValue: 'Open' })} <ArrowRight size={13} />
      </button>
      <button
        type="button"
        onClick={() => onFindRoles(match.canonicalTitle)}
        style={{
          flex: 1,
          background: 'transparent',
          color: '#fff',
          border: '1px solid rgba(255,255,255,0.18)',
          padding: '8px 12px',
          borderRadius: 9999,
          fontFamily: FONT_BODY,
          fontWeight: 700,
          fontSize: 12.5,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          cursor: 'pointer',
        }}
      >
        <Briefcase size={13} />
        {t('v4.secondary.findRoles', { defaultValue: 'Find roles' })}
      </button>
    </div>
  </article>
  );
};

// ── Paths tile ────────────────────────────────────────────────
const PathsTile: React.FC<{
  slot: CareerSlot;
  title: string;
  descriptor: string;
  accent: string;
  careers: string[];
  onOpen: () => void;
}> = ({ slot, title, descriptor, accent, careers, onOpen }) => {
  const { t } = useTranslation('dashboard');
  return (
  <article
    style={{
      background: 'rgba(18, 46, 59, 0.55)',
      backdropFilter: 'blur(14px)',
      WebkitBackdropFilter: 'blur(14px)',
      border: '1px solid rgba(255, 255, 255, 0.08)',
      borderRadius: 18,
      padding: 22,
      display: 'flex',
      flexDirection: 'column',
      gap: 14,
      boxShadow: '0 16px 32px -16px rgba(0,0,0,0.4)',
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
      <div
        style={{
          flexShrink: 0,
          width: 60,
          height: 60,
          borderRadius: 14,
          background: PALETTE.cream,
          border: `1px solid ${PALETTE.tan}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <CareerSlotIcon slot={slot} size={36} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
        <span
          style={{
            fontFamily: FONT_DISPLAY,
            fontWeight: 700,
            fontSize: 17,
            letterSpacing: '-0.01em',
            color: '#fff',
            lineHeight: 1.2,
          }}
        >
          {title}
        </span>
        <span
          style={{
            fontFamily: FONT_BODY,
            fontWeight: 500,
            fontSize: 13,
            lineHeight: 1.4,
            color: 'rgba(255,255,255,0.7)',
          }}
        >
          {descriptor}
        </span>
      </div>
    </div>

    {careers.length > 0 && (
      <ul
        style={{
          listStyle: 'none',
          padding: 0,
          margin: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          flex: 1,
        }}
      >
        {careers.map((c, i) => (
          <li
            key={`${c}-${i}`}
            style={{
              fontFamily: FONT_BODY,
              fontWeight: 500,
              fontSize: 13.5,
              lineHeight: 1.4,
              color: 'rgba(255,255,255,0.82)',
              display: 'flex',
              gap: 8,
              alignItems: 'flex-start',
            }}
          >
            <span style={{ color: accent, flexShrink: 0 }}>•</span>
            <span>{c}</span>
          </li>
        ))}
      </ul>
    )}

    <button
      type="button"
      onClick={onOpen}
      style={{
        background: 'transparent',
        border: 'none',
        color: accent,
        fontFamily: FONT_BODY,
        fontWeight: 700,
        fontSize: 13,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        cursor: 'pointer',
        padding: 0,
        marginTop: 4,
        alignSelf: 'flex-start',
      }}
    >
      {t('v4.paths.seeBreakdown', { defaultValue: 'See full breakdown' })}{' '}
      <ArrowRight size={14} />
    </button>
  </article>
  );
};

// ── Unlock toolkit ────────────────────────────────────────────
// Icons for the three tool steps (refund steps render a coins badge instead,
// handled inline below). The CTA label beside each icon is a translation key
// (`v4.step.cta.<featureKey>`), not a literal, so a new language picks it up.
const TOOL_ICON: Record<string, React.ReactNode> = {
  jobs: <Briefcase size={18} />,
  resume: <FileText size={18} />,
  'cover-letter': <FilePlus size={18} />,
};

// English defaults for the CTA labels, kept beside the icons so the fallback
// text lives next to what it labels.
const TOOL_CTA_EN: Record<string, string> = {
  jobs: 'Find open roles',
  resume: 'Tailor your resume',
  'cover-letter': 'Generate cover letters',
};

const UnlockToolkit: React.FC<{
  referralCode: string | null;
  referralCount: number;
  ladder: ResolvedUnlockStep[];
  /** Employer-paid seat: three tools only, no money-back pitch or row. The
   *  wording is the approved employee closing page of the PDF (PrintClosing). */
  sponsored?: boolean;
  onInvite: () => void;
  onNavigate: (route: string) => void;
  pulseStepKey?: 'jobs' | 'resume' | 'cover-letter';
}> = ({ referralCode, referralCount, ladder, sponsored = false, onInvite, onNavigate, pulseStepKey }) => {
  const { t } = useTranslation('dashboard');
  // Six steps for a buyer (three tools, three refunds); three for an employee.
  const steps = sponsored ? 3 : 6;
  const earned = Math.min(referralCount, steps);
  const fullyRefunded = referralCount >= steps;
  const mobile = useIsMobile();
  return (
    <section style={{ marginBottom: 28 }}>
      {/* data-demo-chrome: the referral pitch and the money-back row stay out
          of the hero recordings (scripts/demo-record-hero.mjs hides them), so
          the film works for practitioners and employers too. Visitors of the
          demo itself still see both. */}
      <div
        data-demo-chrome=""
        style={{
          background: 'linear-gradient(135deg, rgba(212,160,36,0.18) 0%, rgba(39,161,161,0.12) 100%)',
          border: '1px solid rgba(212,160,36,0.40)',
          borderRadius: 24,
          padding: mobile ? 18 : 28,
          marginBottom: 16,
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: -30,
            right: -30,
            width: 240,
            height: 240,
            background: 'radial-gradient(circle, rgba(212,160,36,0.22) 0%, rgba(212,160,36,0) 70%)',
            pointerEvents: 'none',
          }}
        />
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: mobile ? '1fr' : '1.4fr 1fr',
            gap: mobile ? 20 : 32,
            alignItems: 'center',
            position: 'relative',
          }}
        >
          <div>
            <Eyebrow>
              {sponsored
                ? t('v4.toolkit.sponsored.eyebrow', { defaultValue: 'ALSO ON YOUR ACCOUNT' })
                : t('v4.toolkit.eyebrow', {
                    defaultValue: 'JOB-HUNT TOOLKIT · EARN YOUR MONEY BACK',
                  })}
            </Eyebrow>
            <h3
              style={{
                fontFamily: FONT_DISPLAY,
                fontWeight: 700,
                fontSize: 28,
                letterSpacing: '-0.02em',
                color: '#fff',
                margin: '10px 0 8px 0',
              }}
            >
              {sponsored
                ? t('v4.toolkit.sponsored.title', { defaultValue: 'Three tools for your next step' })
                : t('v4.toolkit.title', {
                    defaultValue: 'Six friends, and your assessment paid for itself.',
                  })}
            </h3>
            <p
              style={{
                fontFamily: FONT_BODY,
                fontWeight: 500,
                fontSize: 14.5,
                lineHeight: 1.5,
                color: 'rgba(255,255,255,0.78)',
                margin: 0,
                maxWidth: 540,
              }}
            >
              {sponsored ? (
                t('v4.toolkit.sponsored.body', {
                  pct: REFERRAL_DISCOUNT_PERCENT,
                  defaultValue:
                    'Your account comes with three tools that open up as you invite people. Every friend who joins gets {{pct}}% off, and each one you bring opens the next tool.',
                })
              ) : (
                <>
                  {t('v4.toolkit.bodyBefore', {
                    defaultValue:
                      'Your first three friends unlock the job-hunt tools. The next three refund your purchase,',
                  })}{' '}
                  <em style={{ fontStyle: 'normal', color: PALETTE.goldBright, fontWeight: 700 }}>
                    {t('v4.toolkit.bodySplit', { defaultValue: '25% + 25% + 50%' })}
                  </em>
                  {t('v4.toolkit.bodyAfter', {
                    defaultValue: ', back to your card. They get clarity, you get paid back.',
                  })}
                </>
              )}
            </p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: mobile ? 0 : 280 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                fontFamily: FONT_BODY,
                fontSize: 12,
                fontWeight: 600,
                color: 'rgba(255,255,255,0.7)',
              }}
            >
              <span style={{ whiteSpace: 'nowrap' }}>
                {sponsored
                  ? t('v4.toolkit.sponsored.progress', {
                      count: earned,
                      defaultValue: '{{count}} of 3 friends joined',
                    })
                  : t('v4.toolkit.progress', {
                      count: earned,
                      defaultValue: '{{count}} of 6 friends joined',
                    })}
              </span>
              <span style={{ flex: 1, height: 4, background: 'rgba(255,255,255,0.10)', borderRadius: 9999, overflow: 'hidden' }}>
                <span
                  style={{
                    display: 'block',
                    width: `${(earned / steps) * 100}%`,
                    height: '100%',
                    background: `linear-gradient(90deg, ${PALETTE.gold} 0%, ${PALETTE.goldBright} 100%)`,
                  }}
                />
              </span>
              {fullyRefunded && (
                <span
                  style={{
                    fontFamily: FONT_BODY,
                    fontSize: 10.5,
                    fontWeight: 700,
                    color: PALETTE.canvasDeep,
                    background: PALETTE.goldBright,
                    padding: '3px 9px',
                    borderRadius: 9999,
                    letterSpacing: '0.03em',
                    textTransform: 'uppercase',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {t('v4.toolkit.allUnlocked', { defaultValue: 'All unlocked 🎉' })}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <div
                style={{
                  background: 'rgba(0,0,0,0.20)',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: 9999,
                  padding: '12px 18px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  flex: 1,
                }}
              >
                <span
                  style={{
                    fontFamily: FONT_BODY,
                    fontSize: 10,
                    fontWeight: 700,
                    color: 'rgba(255,255,255,0.5)',
                    letterSpacing: '0.12em',
                    textTransform: 'uppercase',
                  }}
                >
                  {t('v4.toolkit.code', { defaultValue: 'Code' })}
                </span>
                <span
                  style={{
                    fontFamily: FONT_DISPLAY,
                    fontSize: 16,
                    fontWeight: 700,
                    color: PALETTE.goldBright,
                    letterSpacing: '0.12em',
                  }}
                >
                  {referralCode ?? '· · ·'}
                </span>
              </div>
              <button
                type="button"
                onClick={onInvite}
                style={{
                  background: PALETTE.gold,
                  color: PALETTE.canvasDeep,
                  border: 'none',
                  padding: '12px 22px',
                  borderRadius: 9999,
                  fontFamily: FONT_BODY,
                  fontWeight: 700,
                  fontSize: 13.5,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  cursor: 'pointer',
                  boxShadow: '0 10px 24px -8px rgba(212,160,36,0.5)',
                  whiteSpace: 'nowrap',
                }}
              >
                {t('v4.toolkit.invite', { defaultValue: 'Invite' })} <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Two compact rows: tools (1–3) on top, refunds (4–6) below. Each row
          flows left-to-right with arrows that light up as steps unlock. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <LadderRow
          label={t('v4.toolkit.rowTools', { defaultValue: 'Tools' })}
          items={ladder.slice(0, 3)}
          pulseStepKey={pulseStepKey}
          onInvite={onInvite}
          onNavigate={onNavigate}
        />
        {!sponsored && (
          <div data-demo-chrome="">
            <LadderRow
              label={t('v4.toolkit.rowMoneyBack', { defaultValue: 'Money back' })}
              items={ladder.slice(3, 6)}
              onInvite={onInvite}
              onNavigate={onNavigate}
            />
          </div>
        )}
      </div>
    </section>
  );
};

// One row of the unlock ladder (3 step cards + flow-arrows between them),
// with a small heading above. Cards stay flush with the rest of the dashboard
// width — the label sits above, not beside, so nothing shifts the grid.
const LadderRow: React.FC<{
  label: string;
  items: ResolvedUnlockStep[];
  onInvite: () => void;
  onNavigate: (route: string) => void;
  pulseStepKey?: 'jobs' | 'resume' | 'cover-letter';
}> = ({ label, items, onInvite, onNavigate, pulseStepKey }) => {
  // Phones stack the three cards; the arrows between them turn to point down.
  const mobile = useIsMobile();
  return (
  <div>
    <div
      style={{
        fontFamily: FONT_BODY,
        fontSize: 10,
        fontWeight: 700,
        letterSpacing: '0.16em',
        textTransform: 'uppercase',
        color: 'rgba(255,255,255,0.45)',
        marginBottom: 8,
        paddingLeft: 2,
      }}
    >
      {label}
    </div>
    <div style={{ display: 'flex', flexDirection: mobile ? 'column' : 'row', alignItems: 'stretch', gap: 0 }}>
      {items.map((item, i) => (
        <React.Fragment key={`${item.step.kind}-${item.step.requiredReferrals}`}>
          <div style={{ flex: 1, minWidth: 0, display: 'flex' }}>
            <StepCard
              item={item}
              onInvite={onInvite}
              onNavigate={onNavigate}
              pulse={item.step.kind === 'tool' && item.step.featureKey === pulseStepKey}
            />
          </div>
          {i < items.length - 1 && <FlowArrow lit={items[i + 1].unlocked} vertical={mobile} />}
        </React.Fragment>
      ))}
    </div>
  </div>
  );
};

// Gold flow-arrow between unlock cards. Lights up once the card to its RIGHT
// is unlocked, so the trail fills in left-to-right as the user refers friends.
const FlowArrow: React.FC<{ lit: boolean; vertical?: boolean }> = ({ lit, vertical = false }) => (
  <div
    style={{
      flexShrink: 0,
      width: vertical ? '100%' : 22,
      height: vertical ? 22 : undefined,
      transform: vertical ? 'rotate(90deg)' : undefined,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: lit ? PALETTE.goldBright : 'rgba(255,255,255,0.20)',
      transition: 'color 0.3s ease',
    }}
    aria-hidden
  >
    <ChevronRight size={20} strokeWidth={2.5} />
  </div>
);

const StepCard: React.FC<{
  item: ResolvedUnlockStep;
  onInvite: () => void;
  onNavigate: (route: string) => void;
  // Teal attention ring until the card is first clicked (demo nudge).
  pulse?: boolean;
}> = ({ item, onInvite, onNavigate, pulse = false }) => {
  const { t } = useTranslation('dashboard');
  const { step, unlocked } = item;
  const [pulseSeen, setPulseSeen] = useState(false);
  const pulsing = pulse && !pulseSeen;
  const isTool = step.kind === 'tool';
  const builtYet = isTool ? step.builtYet : true;
  const route = isTool ? step.route : undefined;
  // `jobs` is the odd step out: the tool is already open to everyone (4 free
  // searches per report) and the referral removes the cap, so this card never
  // wears a padlock and never bounces to the invite modal. It presents as
  // available; the status line says which tier the user is on. `resume` and
  // `cover-letter` are real unlock gates and keep the locked treatment, so
  // every `unlocked` below that drives a TOOL's lock treatment reads
  // `toolOpen` instead. Refund cards still read `unlocked` directly.
  const isJobs = isTool && step.featureKey === 'jobs';
  const toolOpen = isTool && (unlocked || isJobs);
  const actionable = toolOpen && builtYet && !!route;

  // Step title + blurb live in useReferralStatus as English literals (that
  // catalogue is also read by the Jobs gate). Translate at the display layer,
  // with the catalogue's own English as the defaultValue so EN is unchanged.
  const stepKey = isTool ? `tool.${step.featureKey}` : `refund.${step.requiredReferrals}`;
  const stepTitle = t(`v4.unlock.${stepKey}.title`, { defaultValue: step.title });
  const stepDescription = t(`v4.unlock.${stepKey}.description`, {
    defaultValue: step.description,
  });

  // Per-tool activity badge (teal, clickable): a simple count + noun that
  // links to where that work lives. All hooks are called unconditionally
  // (rules of hooks) but only the matching one is surfaced for this card.
  const { data: savedResumes } = useCustomResumeList();
  const { savedJobs } = useSavedJobs();
  const { data: coverLetters } = useCoverLetterList();

  let summaryCount = 0;
  let summaryNoun = '';
  let summaryRoute: string | null = null;
  if (toolOpen && builtYet) {
    if (step.featureKey === 'resume') {
      summaryCount = savedResumes?.length ?? 0;
      summaryNoun = t('v4.step.noun.resume', {
        count: summaryCount,
        defaultValue: 'optimized resumes',
      });
      summaryRoute = '/custom-resume';
    } else if (step.featureKey === 'jobs') {
      summaryCount = savedJobs?.length ?? 0;
      summaryNoun = t('v4.step.noun.jobs', {
        count: summaryCount,
        defaultValue: 'saved jobs',
      });
      summaryRoute = '/jobs?mode=saved';
    } else if (step.featureKey === 'cover-letter') {
      summaryCount = coverLetters?.length ?? 0;
      summaryNoun = t('v4.step.noun.coverLetter', {
        count: summaryCount,
        defaultValue: 'custom cover letters',
      });
      summaryRoute = '/jobs?mode=saved';
    }
  }
  const showSummary = summaryCount > 0 && !!summaryRoute;

  // Status line under the title.
  // Jobs names the tier instead: "Unlocked!" would be a lie to a capped user
  // and "Friend #1" would imply they can't search yet, which they can.
  const statusText = isJobs
    ? unlocked
      ? t('v4.step.jobsUnlimited', { defaultValue: 'Unlimited!' })
      : t('v4.step.jobsFree', {
          n: FREE_SEARCH_LIMIT,
          defaultValue: '{{n}} free searches',
        })
    : unlocked
      ? builtYet
        ? t('v4.step.unlocked', { defaultValue: 'Unlocked!' })
        : t('v4.step.unlockedSoon', { defaultValue: 'Unlocked · soon' })
      : t('v4.step.friend', {
          n: step.requiredReferrals,
          defaultValue: 'Friend #{{n}}',
        });

  // Refund cards get a prominent gold outline + glow so the money tier draws
  // the eye, locked or not. Tool cards keep the quieter teal/tan treatment.
  const isRefund = step.kind === 'refund';
  const border = isRefund
    ? `1.5px solid ${PALETTE.goldBright}`
    : `1px solid ${toolOpen ? 'rgba(39,161,161,0.35)' : PALETTE.tan}`;
  const boxShadow = isRefund
    ? '0 14px 28px -16px rgba(0,0,0,0.32), 0 0 0 3px rgba(212,160,36,0.16)'
    : '0 14px 28px -16px rgba(0,0,0,0.32)';

  // Refund cards pulse ONCE the first time they scroll into view, then settle
  // back to the static gold outline. IntersectionObserver fires the CSS class,
  // disconnects after the first trigger so it never repeats this session.
  const cardRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!isRefund) return;
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    // rootMargin pulls the bottom of the observation zone up by 67% of the
    // viewport, so the card only counts as "in view" once it reaches the top
    // third of the screen — by then the user is looking right at it.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          el.classList.add('refund-pulse');
          observer.disconnect();
        }
      },
      { threshold: 0, rootMargin: '0px 0px -67% 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isRefund]);

  return (
    <article
      ref={cardRef}
      className={pulsing ? 'animate-mic-hint-pulse' : undefined}
      onClickCapture={() => setPulseSeen(true)}
      style={{
        background: PALETTE.cream,
        borderRadius: 14,
        padding: '11px 12px',
        border,
        boxShadow,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        width: '100%',
        minWidth: 0,
        // Refund cards stay full-opacity even when locked — they're the carrot.
        opacity: isRefund ? 1 : toolOpen ? 1 : 0.92,
      }}
    >
      {/* Icon / % badge + title + status — single compact header row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
        <div
          style={{
            width: 32,
            height: 32,
            borderRadius: 9999,
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: FONT_DISPLAY,
            fontWeight: 700,
            fontSize: 12,
            // Tools: gold when unlocked, grey when locked. Refunds: always a
            // teal "money" tint when unlocked, soft gold-tint coin when locked.
            background: isTool
              ? toolOpen
                ? 'rgba(212,160,36,0.18)'
                : 'rgba(18,46,59,0.08)'
              : unlocked
                ? 'rgba(39,161,161,0.16)'
                : 'rgba(212,160,36,0.12)',
            color: isTool
              ? toolOpen
                ? PALETTE.gold
                : PALETTE.inkSoft
              : unlocked
                ? PALETTE.tealDeep
                : PALETTE.gold,
            border: `1px solid ${
              isTool
                ? toolOpen
                  ? 'rgba(212,160,36,0.45)'
                  : 'rgba(18,46,59,0.10)'
                : unlocked
                  ? 'rgba(39,161,161,0.32)'
                  : 'rgba(212,160,36,0.32)'
            }`,
            boxShadow: actionable ? '0 6px 16px -6px rgba(212,160,36,0.45)' : undefined,
          }}
        >
          {isTool ? (
            toolOpen ? TOOL_ICON[step.featureKey] : <Lock size={14} />
          ) : (
            // Refund steps: coins icon in both states (the % is in the title;
            // the lock lives in the button below, no need to double up).
            <Coins size={16} />
          )}
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div
            style={{
              fontFamily: FONT_DISPLAY,
              fontWeight: 700,
              fontSize: 13,
              color: PALETTE.canvasDeep,
              lineHeight: 1.15,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {stepTitle}
          </div>
          <div
            style={{
              fontFamily: FONT_BODY,
              fontWeight: 700,
              fontSize: 10,
              color: isTool
                ? toolOpen
                  ? PALETTE.gold
                  : PALETTE.inkMuted
                : unlocked
                  ? PALETTE.tealDeep
                  : PALETTE.inkMuted,
              marginTop: 1,
              letterSpacing: '0.03em',
              textTransform: 'uppercase',
            }}
          >
            {statusText}
          </div>
        </div>
      </div>

      {/* Short description — tool cards only; refund cards are self-evident
          and stay shorter to keep the money row tight. */}
      {isTool && (
        <p
          style={{
            fontFamily: FONT_BODY,
            fontWeight: 500,
            fontSize: 11.5,
            color: PALETTE.inkMuted,
            lineHeight: 1.4,
            margin: 0,
            flex: 1,
          }}
        >
          {stepDescription}
        </p>
      )}

      {/* Per-tool activity badge (teal, clickable) — simple count + noun */}
      {showSummary ? (
        <button
          type="button"
          onClick={() => onNavigate(summaryRoute!)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '5px 8px',
            background: 'rgba(39,161,161,0.10)',
            border: '1px solid rgba(39,161,161,0.28)',
            borderRadius: 9,
            minWidth: 0,
            cursor: 'pointer',
            textAlign: 'left',
            width: '100%',
          }}
          title={t('v4.step.viewYour', {
            count: summaryCount,
            noun: summaryNoun,
            defaultValue: 'View your {{count}} {{noun}}',
          })}
        >
          <BookOpen size={12} color={PALETTE.tealDeep} style={{ flexShrink: 0 }} />
          <span
            style={{
              fontFamily: FONT_BODY,
              fontSize: 11,
              fontWeight: 600,
              color: PALETTE.canvasDeep,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            <strong style={{ fontWeight: 700, color: PALETTE.tealDeep }}>{summaryCount}</strong> {summaryNoun}
          </span>
          <ChevronRight size={12} color={PALETTE.tealDeep} style={{ flexShrink: 0, marginLeft: 'auto' }} />
        </button>
      ) : null}

      {/* CTA — tools get an action / invite button; refunds show a quiet status */}
      {isTool ? (
        <button
          type="button"
          disabled={toolOpen && !builtYet}
          onClick={() => {
            if (actionable) onNavigate(route!);
            else if (!toolOpen) onInvite();
          }}
          style={{
            marginTop: 'auto',
            background: actionable ? PALETTE.gold : 'transparent',
            color: actionable
              ? PALETTE.canvasDeep
              : toolOpen && !builtYet
                ? PALETTE.inkSoft
                : PALETTE.tealDeep,
            border: actionable
              ? '1px solid transparent'
              : `1px solid ${toolOpen ? 'rgba(39, 161, 161, 0.45)' : PALETTE.teal}`,
            padding: '8px 10px',
            borderRadius: 9999,
            fontFamily: FONT_BODY,
            fontWeight: actionable ? 700 : 600,
            fontSize: 11.5,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            cursor: toolOpen && !builtYet ? 'default' : 'pointer',
            boxShadow: actionable ? '0 10px 24px -8px rgba(212,160,36,0.55)' : undefined,
            opacity: toolOpen && !builtYet ? 0.7 : 1,
          }}
        >
          {!toolOpen && <Lock size={12} />}
          {actionable
            ? t(`v4.step.cta.${step.featureKey}`, {
                defaultValue: TOOL_CTA_EN[step.featureKey],
              })
            : toolOpen
              ? t('v4.step.comingSoon', { defaultValue: 'Coming soon' })
              : t('v4.step.inviteToUnlock', { defaultValue: 'Invite to unlock' })}
          {actionable && <ArrowRight size={12} />}
        </button>
      ) : (
        <div
          style={{
            marginTop: 'auto',
            padding: '9px 10px',
            borderRadius: 9999,
            textAlign: 'center',
            fontFamily: FONT_BODY,
            fontWeight: 700,
            fontSize: 11.5,
            background: unlocked ? 'rgba(39,161,161,0.12)' : 'transparent',
            border: `1px solid ${unlocked ? 'rgba(39,161,161,0.40)' : 'rgba(18,46,59,0.14)'}`,
            color: unlocked ? PALETTE.tealDeep : PALETTE.inkSoft,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
          }}
        >
          {unlocked ? (
            t('v4.step.refundOnItsWay', { defaultValue: '✓ Refund on its way' })
          ) : (
            <>
              <Lock size={12} />{' '}
              {t('v4.step.referFriend', {
                n: step.requiredReferrals,
                defaultValue: 'Refer friend #{{n}}',
              })}
            </>
          )}
        </div>
      )}
    </article>
  );
};

// ── Share promo block ─────────────────────────────────────────
const SharePromoBlock: React.FC<{
  heroTitle: string;
  heroShape: string | null;
  heroPct: number;
  onGenerate: () => void;
}> = ({ heroTitle, heroShape, heroPct, onGenerate }) => {
  const { t } = useTranslation('dashboard');
  const mobile = useIsMobile();
  return (
  <section
    style={{
      marginBottom: 48,
      background: 'rgba(18, 46, 59, 0.55)',
      backdropFilter: 'blur(14px)',
      WebkitBackdropFilter: 'blur(14px)',
      borderRadius: 24,
      border: '1px solid rgba(255, 255, 255, 0.08)',
      boxShadow: '0 24px 50px -20px rgba(0,0,0,0.4)',
      overflow: 'hidden',
      display: 'grid',
      gridTemplateColumns: mobile ? '1fr' : '1.1fr 1fr',
    }}
  >
    <div
      style={{
        padding: mobile ? 22 : 32,
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        justifyContent: 'center',
        // Match the "share to unlock" toolkit element's gold-opacity background.
        background: 'linear-gradient(135deg, rgba(212,160,36,0.18) 0%, rgba(39,161,161,0.12) 100%)',
      }}
    >
      <span
        style={{
          fontFamily: FONT_DISPLAY,
          fontWeight: 700,
          fontSize: 11,
          letterSpacing: '0.24em',
          textTransform: 'uppercase',
          color: PALETTE.goldBright,
        }}
      >
        {t('v4.sharePromo.eyebrow', { defaultValue: 'SHAREABLE · LINKEDIN-READY' })}
      </span>
      <h3
        style={{
          fontFamily: FONT_DISPLAY,
          fontWeight: 700,
          fontSize: mobile ? 24 : 28,
          letterSpacing: '-0.025em',
          color: '#fff',
          margin: 0,
          lineHeight: 1.1,
        }}
      >
        {t('v4.sharePromo.title', {
          defaultValue: 'Share what surprised you, not what flattered you.',
        })}
      </h3>
      <p
        style={{
          fontFamily: FONT_BODY,
          fontSize: 14,
          fontWeight: 500,
          color: 'rgba(255,255,255,0.72)',
          margin: 0,
          lineHeight: 1.55,
        }}
      >
        {t('v4.sharePromo.body', {
          defaultValue:
            'A short, honest card with one line your coach wrote about you. Cairn metaphor intact. Brings more friends to find their path, and unlocks your toolkit.',
        })}
      </p>
      <div style={{ display: 'flex', gap: 10, marginTop: 6, flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={onGenerate}
          style={{
            background: PALETTE.teal,
            color: '#fff',
            border: 'none',
            padding: '12px 20px',
            borderRadius: 9999,
            fontFamily: FONT_BODY,
            fontWeight: 700,
            fontSize: 13.5,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            cursor: 'pointer',
            boxShadow: '0 10px 22px -8px rgba(39,161,161,0.5)',
          }}
        >
          <Sparkles size={14} />{' '}
          {t('v4.sharePromo.generate', { defaultValue: 'Generate share card' })}
        </button>
        <button
          type="button"
          onClick={onGenerate}
          style={{
            background: 'transparent',
            color: '#fff',
            border: '1px solid rgba(255,255,255,0.22)',
            padding: '12px 18px',
            borderRadius: 9999,
            fontFamily: FONT_BODY,
            fontWeight: 700,
            fontSize: 13.5,
            cursor: 'pointer',
          }}
        >
          {t('v4.sharePromo.customise', { defaultValue: 'Customise quote' })}
        </button>
      </div>
    </div>
    <div style={{ position: 'relative', minHeight: 280, background: PALETTE.canvasDeep }}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: 'url(/dashboard/cairn_trail_landscape.jpg)',
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          filter: 'saturate(0.88)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: `linear-gradient(180deg, rgba(18,46,59,0.55) 0%, rgba(18,46,59,0.92) 80%, ${PALETTE.canvasDeep} 100%)`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          inset: 0,
          padding: 28,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-end',
          color: '#fff',
        }}
      >
        <span
          style={{
            fontFamily: FONT_DISPLAY,
            fontWeight: 700,
            fontSize: 9,
            letterSpacing: '0.26em',
            textTransform: 'uppercase',
            color: PALETTE.goldBright,
          }}
        >
          {t('v4.sharePromo.cardEyebrow', {
            defaultValue: 'BEST-FIT CAREER · MY CAIRNLY MATCH',
          })}
        </span>
        <h4
          style={{
            fontFamily: FONT_DISPLAY,
            fontWeight: 700,
            fontSize: 22,
            letterSpacing: '-0.02em',
            lineHeight: 1.1,
            margin: '10px 0 8px 0',
            color: '#fff',
          }}
        >
          {heroTitle}
        </h4>
        {(heroShape || heroPct > 0) && (
          <div style={{ fontFamily: FONT_BODY, fontSize: 11.5, fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: 10 }}>
            {[
              heroShape,
              heroPct > 0
                ? t('v4.sharePromo.matchPct', { pct: heroPct, defaultValue: '{{pct}}% match' })
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        )}
        <div style={{ height: 5, background: 'rgba(255,255,255,0.12)', borderRadius: 9999, overflow: 'hidden' }}>
          <div
            style={{
              width: `${heroPct}%`,
              height: '100%',
              background: `linear-gradient(90deg, ${PALETTE.teal} 0%, ${PALETTE.goldBright} 100%)`,
            }}
          />
        </div>
      </div>
    </div>
  </section>
  );
};

// ── Executive summary status banner ──────────────────────────
// Surfaces the async WF7 exec-summary state at the top of the dashboard so a
// still-generating summary is never a silent gap. Renders nothing when the
// summary is already present (status null).
const ExecSummaryBanner: React.FC<{
  status: 'pending' | 'arrived' | 'timedout' | null | undefined;
  onOpen?: () => void;
}> = ({ status, onOpen }) => {
  const { t } = useTranslation('dashboard');
  if (!status) return null;

  const config = {
    pending: {
      icon: <Loader2 size={18} className="animate-spin" style={{ color: PALETTE.teal }} />,
      title: t('v4.execBanner.pendingTitle', {
        defaultValue: 'Putting together your executive summary…',
      }),
      body: t('v4.execBanner.pendingBody', {
        defaultValue:
          'The snapshot of your whole profile is generating now. It will appear here in a moment, no need to refresh.',
      }),
    },
    arrived: {
      icon: <CheckCircle2 size={18} style={{ color: PALETTE.teal }} />,
      title: t('v4.execBanner.arrivedTitle', {
        defaultValue: 'Your executive summary is ready.',
      }),
      body: t('v4.execBanner.arrivedBody', {
        defaultValue: 'The high-level read of your career profile is done.',
      }),
    },
    timedout: {
      icon: <Clock size={18} style={{ color: '#d4a024' }} />,
      title: t('v4.execBanner.timedoutTitle', {
        defaultValue: 'Your executive summary is taking a little longer than usual.',
      }),
      body: t('v4.execBanner.timedoutBody', {
        defaultValue:
          'It is still being generated behind the scenes. Check back in a few minutes. The rest of your report is ready below.',
      }),
    },
  }[status];

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 16,
        marginBottom: 24,
        padding: '16px 20px',
        background: 'rgba(18, 46, 59, 0.62)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        border: '1px solid rgba(255,255,255,0.1)',
        borderRadius: 16,
        boxShadow: '0 20px 40px -24px rgba(0,0,0,0.5)',
      }}
    >
      <div style={{ flexShrink: 0, display: 'flex' }}>{config.icon}</div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: 15, color: '#fff', marginBottom: 2 }}>
          {config.title}
        </div>
        <div style={{ fontFamily: FONT_BODY, fontSize: 13, fontWeight: 500, color: 'rgba(255,255,255,0.7)', lineHeight: 1.45 }}>
          {config.body}
        </div>
      </div>
      {status === 'arrived' && onOpen && (
        <button
          type="button"
          onClick={onOpen}
          style={{
            flexShrink: 0,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '10px 18px',
            background: PALETTE.teal,
            color: '#fff',
            border: 'none',
            borderRadius: 999,
            fontFamily: FONT_BODY,
            fontWeight: 600,
            fontSize: 14,
            cursor: 'pointer',
          }}
        >
          {t('v4.execBanner.open', { defaultValue: 'Open' })} <ArrowRight size={15} />
        </button>
      )}
    </div>
  );
};

// Placeholder shown as the first "About You" accordion row while the exec
// summary is still generating (or timed out), so the slot where it lands is
// never empty. Non-interactive — it swaps for the real row once WF7 writes it.
const ExecSummaryPlaceholderRow: React.FC<{ status: 'pending' | 'timedout' }> = ({ status }) => {
  const { t } = useTranslation('dashboard');
  const pending = status === 'pending';
  return (
    <div
      style={{
        borderBottom: '1px solid rgba(255,255,255,0.06)',
        padding: '20px 28px',
        display: 'flex',
        alignItems: 'center',
        gap: 14,
      }}
    >
      {pending ? (
        <Loader2 size={18} className="animate-spin" style={{ color: PALETTE.teal, flexShrink: 0 }} />
      ) : (
        <Clock size={18} style={{ color: '#d4a024', flexShrink: 0 }} />
      )}
      <div style={{ minWidth: 0 }}>
        <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: 15, color: 'rgba(255,255,255,0.92)' }}>
          {t('v4.execBanner.placeholderTitle', { defaultValue: 'Executive summary' })}
        </div>
        <div style={{ fontFamily: FONT_BODY, fontSize: 13, fontWeight: 500, color: 'rgba(255,255,255,0.55)', marginTop: 2 }}>
          {pending
            ? t('v4.execBanner.placeholderPending', {
                defaultValue: 'Generating your snapshot… this appears automatically.',
              })
            : t('v4.execBanner.placeholderTimedout', {
                defaultValue: 'Taking longer than usual. Check back shortly.',
              })}
        </div>
      </div>
    </div>
  );
};

// ── Report accordion row ──────────────────────────────────────
const ReportAccordionRow: React.FC<{
  row: ReportRow;
  isOpen: boolean;
  isLast: boolean;
  onToggle: () => void;
  registerRef: (node: HTMLDivElement | null) => void;
  dismissal: ReturnType<typeof useDismissedCareers>;
  /** Suppresses "Not for me" — see DashboardV4Props.readOnly. */
  readOnly?: boolean;
}> = ({ row, isOpen, isLast, onToggle, registerRef, dismissal, readOnly = false }) => {
  const { t } = useTranslation('dashboard');
  const photo = !row.careerSlot ? SECTION_VISUALS[row.visualKey || row.id] : null;
  // Inner-tabs state for multi-career rows (runners, outside, dream). Keyed by
  // section id rather than position: dismissing a career sinks it to the bottom
  // of its group, so row.careers re-orders under the tab strip and a positional
  // index would silently select a different career. findIndex returns -1 both
  // on first render (activeKey null) and when the key is no longer in the row;
  // Math.max collapses both to the first tab, which is the right fallback.
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const activeCareer = Math.max(
    0,
    row.careers?.findIndex((c) => c.sectionId === activeKey) ?? 0,
  );
  const mobile = useIsMobile();

  // Which career "Not for me" acts on: the selected tab for grouped rows
  // (runners / outside / dream), the row's own section for the top 3.
  const isGrouped = !!row.careers && row.careers.length > 0;
  const activeEntry = isGrouped ? row.careers![activeCareer] : undefined;
  const activeSectionId = isGrouped ? activeEntry?.sectionId : row.sectionId;
  const activeSectionType = isGrouped ? activeEntry?.sectionType : row.sectionType;
  const activeTitle = isGrouped ? activeEntry?.title : row.title;
  const dismissedRow = activeSectionId ? dismissal.bySectionId.get(activeSectionId) : undefined;
  const isDismissed = !!dismissedRow;

  return (
    <div
      ref={registerRef}
      style={{
        borderBottom: isLast ? 'none' : '1px solid rgba(255,255,255,0.06)',
        background: isOpen ? 'rgba(212,160,36,0.06)' : 'transparent',
        // A dismissed career is marked, never dimmed: opacity/grayscale on this
        // wrapper dropped the body prose to ~3.4:1 and the "Bring it back"
        // button to ~2.8:1 against the canvas, both under WCAG AA, and it
        // greyed the whole group (header, chevron, every sibling tab) because
        // isDismissed follows the active tab. The signal now lives in the slot
        // chip, the header pill and the tab marks below. A dismissal still
        // never removes a career or promotes another into its slot — the hero,
        // radar, map and comparison all keep reading the original ranking.
        transition: 'background 200ms ease',
        scrollMarginTop: 80,
      }}
    >
      <button
        type="button"
        onClick={onToggle}
        style={{
          width: '100%',
          textAlign: 'left',
          padding: mobile ? '16px 16px' : '20px 28px',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: mobile ? 12 : 20,
        }}
      >
        {row.careerSlot ? (
          <CareerSlotChip slot={row.careerSlot} dimmed={isDismissed} />
        ) : (
          <SectionPhoto src={photo?.src} position={photo?.position} hue={photo?.hue} size={mobile ? 52 : 72} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 4 }}>
            <div
              style={{
                fontFamily: FONT_DISPLAY,
                fontWeight: 700,
                fontSize: mobile ? 17 : 19,
                letterSpacing: '-0.01em',
                color: '#fff',
              }}
            >
              {row.title}
            </div>
            {/* Single-career rows only. On a grouped row the title is the group
                name, so this would read "Runner-up careers · Set aside" as if the
                whole group were dismissed; the per-tab marker carries it there. */}
            {isDismissed && !isGrouped && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  flexShrink: 0,
                  padding: '3px 10px',
                  borderRadius: 9999,
                  background: 'rgba(255,255,255,0.06)',
                  border: '1px solid rgba(255,255,255,0.16)',
                  color: 'rgba(255,255,255,0.75)',
                  fontFamily: FONT_BODY,
                  fontWeight: 600,
                  fontSize: 11,
                  letterSpacing: '0.02em',
                }}
              >
                <EyeOff size={11} aria-hidden="true" />
                {t('v4.notForMe.setAside', { defaultValue: 'Set aside' })}
              </span>
            )}
          </div>
          <div style={{ fontFamily: FONT_BODY, fontSize: 13.5, fontWeight: 500, color: 'rgba(255,255,255,0.6)', lineHeight: 1.4 }}>
            {row.oneLiner}
          </div>
        </div>
        <div
          style={{
            width: 36,
            height: 36,
            borderRadius: 9999,
            background: isOpen ? PALETTE.goldBright : 'rgba(255,255,255,0.06)',
            color: isOpen ? PALETTE.canvasDeep : 'rgba(255,255,255,0.7)',
            border: `1px solid ${isOpen ? PALETTE.goldBright : 'rgba(255,255,255,0.14)'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            transition: 'all 200ms ease',
            transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </div>
      </button>
      {isOpen && row.careers && row.careers.length > 0 && (
        <div className="cairnly-accordion-body" style={{ padding: mobile ? '0 16px 22px 16px' : '0 28px 28px 120px', maxWidth: 880 }}>
          <CareerTabs
            careers={row.careers}
            activeIndex={activeCareer}
            onSelect={(i) => setActiveKey(row.careers![i].sectionId)}
            isDismissed={(id) => dismissal.bySectionId.has(id)}
          />
          <CareerBodyHeader meta={row.careers[activeCareer].meta} title={row.careers[activeCareer].title} />
          <AccordionContent content={row.careers[activeCareer].content} />
          {row.careers[activeCareer].detail && (
            <CareerDetail key={row.careers[activeCareer].sectionId} content={row.careers[activeCareer].detail} />
          )}
        </div>
      )}
      {isOpen && row.content && !row.careers && (
        <div
          className="cairnly-accordion-body"
          style={{ padding: mobile ? '0 16px 22px 16px' : '0 28px 28px 120px', maxWidth: 880 }}
        >
          <CareerBodyHeader meta={row.meta} title={row.title} />
          <AccordionContent content={row.content} />
          {row.comparison && <CareerComparisonPanel comparison={row.comparison} />}
        </div>
      )}
      {/* Career rows only — careerSlot is undefined on About-You rows, which
          are not dismissible. Hidden entirely under readOnly (the public
          demo): there is no session to write the dismissal against. */}
      {isOpen && activeSectionId && row.careerSlot && !readOnly && (
        <div
          style={{
            // Same horizontal inset as the accordion body above, so the
            // control lines up with the prose rather than the card edge.
            margin: mobile ? '0 16px 22px 16px' : '0 28px 28px 120px',
            maxWidth: 880,
            paddingTop: 14,
            borderTop: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          <NotForMeControl
            isDismissed={isDismissed}
            reason={dismissedRow?.reason ?? null}
            busy={dismissal.isDismissing || dismissal.isRestoring}
            onDismiss={() => {
              dismissal.dismiss({
                sectionId: activeSectionId,
                sectionType: activeSectionType ?? '',
                careerTitle: activeTitle ?? '',
              });
            }}
            onRestore={() => {
              dismissal.restore(activeSectionId);
            }}
            onReason={(reason: DismissReason) =>
              dismissal.setReason({ sectionId: activeSectionId, reason })
            }
          />
          <CoachAskLinks careerTitle={activeTitle ?? null} dismissed={isDismissed} />
        </div>
      )}
    </div>
  );
};

// Cream paper panel wrapping the chat's CareerComparisonRadar — the radar's
// rings, spokes, and axis labels use light tones that need a cream surface
// behind them to read. Same component the chat uses, no theme overrides.
const CareerComparisonPanel: React.FC<{
  comparison: NonNullable<ReportRow['comparison']>;
}> = ({ comparison }) => {
  const { t, i18n } = useTranslation('dashboard');
  // Legend hover/tap → highlight that polygon (same as the chat's card).
  const [highlighted, setHighlighted] = useState<string | null>(null);
  // count is "how many OTHER top roles", so a 2-career radar compares against
  // exactly one other role.
  const heading = t('v4.comparison.heading', {
    count: comparison.careers.length - 1,
    defaultValue: 'How it differs from your other top roles',
  });
  return (
    <div
      style={{
        marginTop: 24,
        background: 'rgba(236, 228, 210, 0.94)',
        borderRadius: 20,
        padding: 24,
        border: '1px solid rgba(201, 182, 144, 0.5)',
        boxShadow: '0 18px 36px -16px rgba(0,0,0,0.35)',
      }}
    >
      <div
        style={{
          fontFamily: FONT_DISPLAY,
          fontWeight: 700,
          fontSize: 11,
          letterSpacing: '0.22em',
          textTransform: 'uppercase',
          color: PALETTE.tealDeep,
          marginBottom: 10,
        }}
      >
        {heading}
      </div>
      <p
        style={{
          fontFamily: FONT_BODY,
          fontSize: 14.5,
          fontWeight: 500,
          color: PALETTE.ink,
          lineHeight: 1.55,
          margin: '0 0 14px 0',
        }}
      >
        {comparison.headline}
      </p>
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
        <CareerComparisonRadar
          careers={comparison.careers}
          size={380}
          lang={i18n.language}
          highlightedLabel={highlighted}
        />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {comparison.careers.map((c, i) => (
          <span
            key={c.label}
            onMouseEnter={() => setHighlighted(c.label)}
            onMouseLeave={() => setHighlighted(null)}
            onClick={() => setHighlighted((prev) => (prev === c.label ? null : c.label))}
            style={{
              cursor: 'pointer',
              width: 'fit-content',
              opacity: highlighted && highlighted !== c.label ? 0.45 : 1,
              transition: 'opacity 150ms ease',
              fontFamily: FONT_BODY,
              fontSize: 13.5,
              fontWeight: 700,
              color: c.color,
            }}
          >
            {i + 1}. {c.label}
          </span>
        ))}
      </div>
    </div>
  );
};

// Cream chip carrying a cairn-glyph career icon — replaces the nature
// photograph for Career Suggestion rows.
// `dimmed` marks a set-aside career. Safe to desaturate here and nowhere else
// in the row: this tile is a decorative glyph with no text, so it carries no
// contrast obligation.
const CareerSlotChip: React.FC<{ slot: CareerSlot; dimmed?: boolean }> = ({ slot, dimmed }) => (
  <div
    style={{
      width: 72,
      height: 72,
      borderRadius: 12,
      flexShrink: 0,
      filter: dimmed ? 'grayscale(1)' : 'none',
      opacity: dimmed ? 0.55 : 1,
      transition: 'filter 200ms ease, opacity 200ms ease',
      background: PALETTE.cream,
      border: `1px solid ${PALETTE.tan}`,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      boxShadow: '0 4px 10px rgba(0,0,0,0.2), inset 0 0 0 1px rgba(255,255,255,0.4)',
    }}
  >
    <CareerSlotIcon slot={slot} size={44} />
  </div>
);

// Horizontal pill tabs shown inside the runner-up / outside-box / dream-jobs
// accordion rows. Each tab is one career.
const CareerTabs: React.FC<{
  careers: CareerEntry[];
  activeIndex: number;
  onSelect: (i: number) => void;
  // Marks a tab whose career has been set aside. Deliberately an icon plus a
  // strikethrough rather than reduced opacity: the label has to stay readable.
  isDismissed: (sectionId: string) => boolean;
}> = ({ careers, activeIndex, onSelect, isDismissed }) => (
  <div
    style={{
      display: 'flex',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 18,
      paddingBottom: 14,
      borderBottom: '1px solid rgba(255,255,255,0.08)',
    }}
  >
    {careers.map((c, i) => {
      const active = i === activeIndex;
      const dismissed = isDismissed(c.sectionId);
      return (
        <button
          key={i}
          type="button"
          onClick={() => onSelect(i)}
          style={{
            background: active ? PALETTE.goldBright : 'rgba(255,255,255,0.04)',
            color: active ? PALETTE.canvasDeep : 'rgba(255,255,255,0.78)',
            border: `1px solid ${active ? PALETTE.goldBright : 'rgba(255,255,255,0.12)'}`,
            padding: '7px 14px',
            borderRadius: 9999,
            fontFamily: FONT_BODY,
            fontWeight: 700,
            fontSize: 12.5,
            letterSpacing: '0.005em',
            cursor: 'pointer',
            transition: 'all 150ms ease',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <span
            style={{
              fontFamily: FONT_DISPLAY,
              fontWeight: 700,
              fontSize: 10,
              opacity: active ? 0.7 : 0.5,
            }}
          >
            {i + 1}
          </span>
          {dismissed && <EyeOff size={12} aria-hidden="true" />}
          <span style={{ textDecoration: dismissed ? 'line-through' : 'none' }}>{c.title}</span>
        </button>
      );
    })}
  </div>
);

// Render the section content the same way ExpandedSectionView used to —
// HTML → markdown → DOMPurify → react-markdown. Styled for the dark-glass
// accordion (white type on rgba(18,46,59) background).
//
// The layout mirrors the coach chat's career cards (ChatMessage's
// markdownComponents): Title Case sub-headers with a matching icon, generous
// prose rhythm, breathing room between blocks. Only the palette differs —
// gold-on-dark here, teal-on-cream there — so the same report reads the same
// way in both places. See src/components/chat/subsectionIcons.ts for the
// header → icon dictionary (EN + NL), shared with the chat.

// Bold a short leading "Label:" at the start of a paragraph or bullet
// ("Money: €65k–90k…"). Ported from the chat's renderer so identical prose
// gets identical emphasis in both surfaces. Only fires on short labels
// (≤4 words, ≤44 chars) so ordinary sentences containing a colon are left
// alone; paragraphs that already start with **bold** are untouched.
function boldLeadLabel(children: React.ReactNode): React.ReactNode {
  const arr = React.Children.toArray(children);
  const first = arr[0];
  if (typeof first !== 'string') return children;
  const match = first.match(/^([^:\n]{1,44}):(\s|$)/);
  if (!match) return children;
  const label = match[1].trim();
  if (label.split(/\s+/).length > 4) return children;
  const after = first.slice(match[1].length + 1);
  return [
    <strong key="lead-label" style={{ color: '#fff', fontWeight: 700 }}>{`${label}:`}</strong>,
    after,
    ...arr.slice(1),
  ];
}

const ACCORDION_MD_COMPONENTS = {
  h3: ({ children, ...p }: any) => (
    <h3
      {...p}
      style={{
        fontFamily: FONT_DISPLAY,
        fontWeight: 700,
        fontSize: 21,
        letterSpacing: '-0.018em',
        lineHeight: 1.2,
        color: '#fff',
        margin: '28px 0 10px 0',
      }}
    >
      {children}
    </h3>
  ),
  h4: ({ children, ...p }: any) => (
    // The generators use #### only for the company size/type line under a
    // career title. Small, quiet, gold — same role the chat gives it.
    <h4
      {...p}
      style={{
        fontFamily: FONT_BODY,
        fontWeight: 600,
        fontSize: 12.5,
        letterSpacing: '0.01em',
        color: PALETTE.goldWarm,
        margin: '2px 0 14px 0',
      }}
    >
      {children}
    </h4>
  ),
  h5: ({ children, ...p }: any) => {
    // ##### carries the standardized sub-headers ("Overview", "Why this role
    // fits you", "The Reality Check"…). These are what the reader actually
    // navigates by, so they get real presence: Title Case at 17px with the
    // matching icon, not an 11px uppercase label.
    const text = React.Children.toArray(children)
      .map((c) => (typeof c === 'string' ? c : ''))
      .join('')
      .trim();
    const Icon = iconForSubsection(text);
    return (
      <h5
        {...p}
        style={{
          fontFamily: FONT_DISPLAY,
          fontWeight: 600,
          fontSize: 17,
          letterSpacing: '-0.005em',
          lineHeight: 1.3,
          color: PALETTE.goldBright,
          margin: '30px 0 12px 0',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
        }}
      >
        {Icon && <Icon size={19} strokeWidth={2.25} style={{ flexShrink: 0 }} aria-hidden="true" />}
        <span>{children}</span>
      </h5>
    );
  },
  p: ({ children, ...p }: any) => (
    <p
      {...p}
      style={{
        fontFamily: FONT_BODY,
        fontSize: 15.5,
        fontWeight: 400,
        lineHeight: 1.7,
        color: 'rgba(255,255,255,0.86)',
        margin: '0 0 14px 0',
      }}
    >
      {boldLeadLabel(children)}
    </p>
  ),
  ul: ({ children, ...p }: any) => (
    <ul
      {...p}
      style={{
        paddingLeft: 20,
        margin: '10px 0 18px 0',
        listStyleType: 'disc',
        listStylePosition: 'outside',
      }}
    >
      {children}
    </ul>
  ),
  ol: ({ children, ...p }: any) => (
    <ol
      {...p}
      style={{
        paddingLeft: 20,
        margin: '10px 0 18px 0',
        listStyleType: 'decimal',
        listStylePosition: 'outside',
      }}
    >
      {children}
    </ol>
  ),
  li: ({ children, ...p }: any) => (
    <li
      {...p}
      style={{
        fontFamily: FONT_BODY,
        fontSize: 15,
        fontWeight: 400,
        lineHeight: 1.65,
        color: 'rgba(255,255,255,0.86)',
        marginBottom: 10,
        paddingLeft: 4,
      }}
    >
      {boldLeadLabel(children)}
    </li>
  ),
  strong: ({ children, ...p }: any) => (
    <strong {...p} style={{ color: '#fff', fontWeight: 700 }}>
      {children}
    </strong>
  ),
  em: ({ children, ...p }: any) => (
    <em {...p} style={{ color: 'rgba(255,255,255,0.9)' }}>
      {children}
    </em>
  ),
  a: ({ children, href, ...p }: any) => (
    <a
      {...p}
      href={href}
      target={href?.startsWith('http') ? '_blank' : undefined}
      rel={href?.startsWith('http') ? 'noopener noreferrer' : undefined}
      style={{ color: PALETTE.goldBright, textDecoration: 'underline' }}
    >
      {children}
    </a>
  ),
  hr: () => (
    <hr
      style={{
        border: 'none',
        borderTop: '1px solid rgba(255,255,255,0.10)',
        margin: '24px 0',
      }}
    />
  ),
};

// Scoped CSS the inline style prop can't express: the first sub-header in a
// body shouldn't push a 30px gap against the card padding, and list bullets
// read better in gold than in the body's white.
const ACCORDION_BODY_CSS = `
.cairnly-accordion-body > *:first-child { margin-top: 0 !important; }
.cairnly-career-meta + * { margin-top: 0 !important; }
.cairnly-accordion-body li::marker { color: ${PALETTE.goldWarm}; }
`;

// At-a-glance strip above a career's prose: company shape, the metric pills,
// and the alternate titles — the same three lines the coach chat shows at the
// top of a career card. Renders nothing when a section carries none of them
// (dream jobs and older outside-the-box rows), so the prose still starts flush.
const CareerBodyHeader: React.FC<{ meta?: CareerBodyMeta; title?: string | null }> = ({ meta, title }) => {
  const { t } = useTranslation('dashboard');
  if (!meta) return null;
  const hasPills =
    meta.matchPct != null || !!meta.move || !!meta.aiImpact || !!meta.salary;
  if (!hasPills && !meta.shape && !meta.altTitles) return null;
  return (
    <div
      className="cairnly-career-meta"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        paddingBottom: 18,
        marginBottom: 20,
        borderBottom: '1px solid rgba(255,255,255,0.08)',
      }}
    >
      {meta.shape && (
        <div
          style={{
            fontFamily: FONT_BODY,
            fontWeight: 600,
            fontSize: 12.5,
            color: PALETTE.goldWarm,
          }}
        >
          {meta.shape}
        </div>
      )}
      {hasPills && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          {meta.matchPct != null && <MatchPill pct={meta.matchPct} />}
          {meta.move && <MovePill level={meta.move} careerTitle={title} />}
          {meta.aiImpact && <AIImpactPill label={meta.aiImpact} />}
          {meta.salary && <SalaryPill range={meta.salary} />}
        </div>
      )}
      {meta.altTitles && (
        <div
          style={{
            fontFamily: FONT_BODY,
            fontSize: 13.5,
            fontWeight: 400,
            lineHeight: 1.55,
            color: 'rgba(255,255,255,0.7)',
          }}
        >
          <strong style={{ color: 'rgba(255,255,255,0.9)', fontWeight: 700 }}>
            {t('v4.career.alternateTitles', { defaultValue: 'Alternate titles' })}:
          </strong>{' '}
          {meta.altTitles}
        </div>
      )}
    </div>
  );
};

// "Tell me more" under an outside-the-box career: closed until asked for.
const CareerDetail: React.FC<{ content: string }> = ({ content }) => {
  const { t } = useTranslation('dashboard');
  const [open, setOpen] = useState(false);
  return (
    <div style={{ marginTop: 12 }}>
      {open && <AccordionContent content={content} />}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        style={{
          background: 'none',
          border: 'none',
          padding: '6px 0',
          cursor: 'pointer',
          fontFamily: FONT_BODY,
          fontWeight: 600,
          fontSize: 14,
          color: PALETTE.goldBright,
        }}
      >
        {open
          ? t('v4.careerDetail.less', { defaultValue: 'Show less' })
          : t('v4.careerDetail.more', { defaultValue: 'Tell me more' })}
      </button>
    </div>
  );
};

const AccordionContent: React.FC<{ content: string }> = ({ content }) => (
  <ReactMarkdown remarkPlugins={[remarkGfm]} components={ACCORDION_MD_COMPONENTS}>
    {DOMPurify.sanitize(htmlToMarkdown(content))}
  </ReactMarkdown>
);
