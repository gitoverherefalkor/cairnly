import { describe, expect, it } from 'vitest';
import { attachDeepDetails, deepDetailMarkdown, deepDetailText, type DeepDetail } from './deepDetail';

interface Row {
  section_type: string;
  title: string | null;
  content: string | null;
  content_i18n?: unknown;
  deep_detail?: DeepDetail | null;
}

const row = (
  section_type: string,
  title: string,
  content: string,
  extra: { content_i18n?: unknown; metadata?: unknown } = {},
): Row => ({
  section_type,
  title: `<h3><strong>${title}</strong></h3>`,
  content,
  ...extra,
});

describe('attachDeepDetails', () => {
  it('leaves reports without long texts untouched', () => {
    const s = [row('outside_box', 'Oral historian', 'card')];
    expect(attachDeepDetails(s)).toBe(s);
  });

  it('attaches by title and removes the detail rows from the list', () => {
    const out = attachDeepDetails([
      row('outside_box', 'Oral historian', 'card 1'),
      row('outside_box', 'Boat builder', 'card 2'),
      row('outside_box_detail', 'Boat builder', 'long 2'),
      row('outside_box_detail', 'Oral historian', 'long 1'),
    ]);
    expect(out.map((s) => s.section_type)).toEqual(['outside_box', 'outside_box']);
    expect(out.map((s) => deepDetailText(s, 'en'))).toEqual(['long 1', 'long 2']);
  });

  it('drops the long text when the coach replaced the direction', () => {
    const [card] = attachDeepDetails([
      row('outside_box', 'Garden guide', 'new card', { metadata: { origin: 'chat_replacement' } }),
      row('outside_box_detail', 'Oral historian', 'long 1'),
    ]);
    expect(deepDetailText(card, 'en')).toBe('');
  });

  it('still matches a card title that WF3P shortened', () => {
    const [card] = attachDeepDetails([
      row('outside_box', 'Volunteer guide', 'card'),
      row('outside_box_detail', 'Volunteer guide for a regional heritage railway', 'long'),
    ]);
    expect(deepDetailText(card, 'en')).toBe('long');
  });

  it('never attaches to a runner-up with the same title', () => {
    const [card] = attachDeepDetails([
      row('runner_ups', 'Oral historian', 'card'),
      row('outside_box_detail', 'Oral historian', 'long'),
    ]);
    expect(deepDetailText(card, 'en')).toBe('');
  });

  it('uses a stored translation when there is one', () => {
    const [card] = attachDeepDetails([
      row('outside_box', 'Oral historian', 'card'),
      row('outside_box_detail', 'Oral historian', 'long', { content_i18n: { nl: { content: 'lang' } } }),
    ]);
    expect(deepDetailText(card, 'nl')).toBe('lang');
    expect(deepDetailText(card, 'en')).toBe('long');
  });
});

it('turns the stored markup into markdown', () => {
  expect(deepDetailMarkdown('<h5>Your first test</h5>\n\n- <strong>Call:</strong> someone')).toBe(
    '##### Your first test\n\n- **Call:** someone',
  );
});
