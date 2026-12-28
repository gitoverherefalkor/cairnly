// The long text behind an outside-the-box card ("Tell me more").
//
// WF3D stores it as its own report_sections row (section_type
// 'outside_box_detail') so the card itself stays short. Everything in the app
// that loops over sections expects one row per career, so the detail rows are
// taken out of the list as soon as sections are loaded and attached to the card
// they belong to. No other code ever sees the extra section type.
import { sectionText } from '@/lib/sectionText';

export const DEEP_DETAIL_TYPE = 'outside_box_detail';

export interface DeepDetail {
  content: string | null;
  content_i18n?: unknown;
}

interface SectionLike {
  section_type: string;
  title: string | null;
  content?: string | null;
  content_i18n?: unknown;
  deep_detail?: DeepDetail | null;
}

const plainTitle = (title: string | null): string =>
  (title ?? '')
    .replace(/<[^>]+>/g, '')
    .replace(/\*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/**
 * Attach every detail row to the card with the same title. Matching on title
 * (not position) is deliberate: when the coach swaps a direction for another
 * one, the card gets a new title and the old long text disappears with it.
 * WF3P may shorten a long card title, so a card title that is the start of the
 * detail title also counts.
 */
export function attachDeepDetails<T extends SectionLike>(sections: T[]): T[] {
  const details = sections.filter((s) => s.section_type === DEEP_DETAIL_TYPE);
  if (details.length === 0) return sections;
  return sections
    .filter((s) => s.section_type !== DEEP_DETAIL_TYPE)
    .map((s) => {
      if (s.section_type !== 'outside_box') return s;
      const card = plainTitle(s.title);
      if (!card) return s;
      const match =
        details.find((d) => plainTitle(d.title) === card) ??
        details.find((d) => plainTitle(d.title).startsWith(`${card} `));
      if (!match?.content) return s;
      return {
        ...s,
        deep_detail: { content: match.content, content_i18n: match.content_i18n ?? null },
      };
    });
}

/** The long text in the display language, or '' when the card has none. */
export function deepDetailText(
  section: { deep_detail?: DeepDetail | null } | null | undefined,
  lang: string,
): string {
  return section?.deep_detail ? sectionText(section.deep_detail, lang) : '';
}

/** Stored text uses h5 subheads and strong labels; the chat renders markdown. */
export function deepDetailMarkdown(text: string): string {
  return text
    .replace(/<h5[^>]*>([\s\S]*?)<\/h5>/gi, '\n\n##### $1\n\n')
    .replace(/<strong>([\s\S]*?)<\/strong>/gi, '**$1**')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
