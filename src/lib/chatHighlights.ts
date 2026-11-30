// The chat_highlights section (written by wrap-up-save) used to carry a
// hardcoded English line when the user's chat had nothing substantive to
// summarise. It was never translated, so Dutch users saw English in the
// wrap-up card, on the dashboard and in the PDF. New rows leave the
// highlights empty instead; rows saved before that fix still contain one of
// these lines, so every reader strips them and hides the block when nothing
// else is left.
const PLACEHOLDER_LINE =
  /^[ \t]*[_*]*\(No (?:substantive discussion to highlight beyond the report sections themselves|highlights extracted — see your notes below)\.\)[_*]*[ \t]*$/gim;

/** The content with any legacy "no highlights" placeholder line removed. */
export function stripHighlightsPlaceholder(content: string | null | undefined): string {
  return (content ?? '').replace(PLACEHOLDER_LINE, '').replace(/^\s+/, '').trim();
}

/** True when a chat_highlights body has nothing worth showing. */
export function isEmptyHighlights(content: string | null | undefined): boolean {
  return stripHighlightsPlaceholder(content).length === 0;
}
