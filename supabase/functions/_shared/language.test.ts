import { describe, expect, it } from 'vitest';
import { withLang } from './language.ts';

describe('withLang', () => {
  it('adds lang to a bare link', () => {
    expect(withLang('https://cairnly.io/chat', 'nl')).toBe('https://cairnly.io/chat?lang=nl');
  });

  it('keeps existing params (share, flavor) and hash, replaces an old lang', () => {
    expect(withLang('https://cairnly.io/dashboard?share=1&flavor=encore&lang=en#x', 'nl')).toBe(
      'https://cairnly.io/dashboard?share=1&flavor=encore&lang=nl#x',
    );
  });

  it('normalises unknown languages to en and leaves bad URLs alone', () => {
    expect(withLang('https://cairnly.io/auth', 'nl-NL')).toBe('https://cairnly.io/auth?lang=nl');
    expect(withLang('https://cairnly.io/auth', null)).toBe('https://cairnly.io/auth?lang=en');
    expect(withLang('not a url', 'nl')).toBe('not a url');
  });
});
