import { describe, expect, it } from 'vitest';
import { isEmptyHighlights, stripHighlightsPlaceholder } from './chatHighlights';

const OLD_SKIP = '_(No substantive discussion to highlight beyond the report sections themselves.)_';
const OLD_NOTES = '_(No highlights extracted — see your notes below.)_';

describe('chat highlights placeholder', () => {
  it('treats empty and legacy placeholder rows as empty', () => {
    expect(isEmptyHighlights('')).toBe(true);
    expect(isEmptyHighlights(null)).toBe(true);
    expect(isEmptyHighlights(OLD_SKIP)).toBe(true);
    expect(isEmptyHighlights(`  ${OLD_SKIP}\n`)).toBe(true);
    expect(isEmptyHighlights(OLD_NOTES)).toBe(true);
  });

  it('keeps saved responses and notes that follow the placeholder', () => {
    const content = `${OLD_SKIP}\n\n##### Bewaarde antwoorden\n\n**Bewaard antwoord 1**\n\nTekst`;
    expect(isEmptyHighlights(content)).toBe(false);
    expect(stripHighlightsPlaceholder(content)).toBe(
      '##### Bewaarde antwoorden\n\n**Bewaard antwoord 1**\n\nTekst',
    );
  });

  it('leaves real highlights untouched', () => {
    const bullets = '- **Lead.** Sentence.';
    expect(stripHighlightsPlaceholder(bullets)).toBe(bullets);
  });
});
