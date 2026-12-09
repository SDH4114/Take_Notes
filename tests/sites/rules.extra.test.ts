import { describe, expect, it } from 'vitest';
import { siteOf, normalizeSite, isBlocked, isActiveOn, addSite, unblockUrl } from '@/src/sites/rules';

describe('site rules edge cases', () => {
  it('siteOf: schemes, case, trailing dot, www, ports, userinfo', () => {
    expect(siteOf('https://WWW.Example.COM./x')).toBe('example.com');
    expect(siteOf('http://example.com:8080/x')).toBe('example.com');
    expect(siteOf('https://user:pw@example.com/')).toBe('example.com');
    expect(siteOf('ftp://example.com')).toBeNull();
    expect(siteOf('about:blank')).toBeNull();
    expect(siteOf('moz-extension://abc/x.html')).toBeNull();
    expect(siteOf('')).toBeNull();
    expect(siteOf(undefined)).toBeNull();
    expect(siteOf('http://192.168.0.1/x')).toBe('192.168.0.1');
  });
  it('siteOf: only a leading www. is stripped', () => {
    expect(siteOf('https://awww.example.com')).toBe('awww.example.com');
    expect(siteOf('https://www.www.example.com')).toBe('www.example.com');
  });
  it('normalizeSite: accepts urls, wildcards, uppercase; rejects junk', () => {
    expect(normalizeSite(' HTTPS://www.Example.com/path?q=1 ')).toBe('example.com');
    expect(normalizeSite('*.example.com')).toBe('example.com');
    expect(normalizeSite('example.com')).toBe('example.com');
    expect(normalizeSite('localhost')).toBe('localhost');
    expect(normalizeSite('')).toBeNull();
    expect(normalizeSite('   ')).toBeNull();
    expect(normalizeSite('exa mple.com')).toBeNull();
    expect(normalizeSite('ftp://example.com')).toBeNull();
    expect(normalizeSite('*')).toBeNull();
  });
  it('normalizeSite: IDN host is punycoded by URL and accepted', () => {
    expect(normalizeSite('пример.рф')).toBe('xn--e1afmkfd.xn--p1ai');
  });
  it('isBlocked: suffix match requires a dot boundary', () => {
    expect(isBlocked('https://notexample.com', ['example.com'])).toBe(false);
    expect(isBlocked('https://docs.example.com', ['example.com'])).toBe(true);
    expect(isBlocked('https://example.com.evil.io', ['example.com'])).toBe(false);
    expect(isBlocked('https://www.example.com', ['example.com'])).toBe(true);
    expect(isBlocked('https://example.com', ['docs.example.com'])).toBe(false);
  });
  it('isBlocked: non-http urls are never blocked', () => {
    expect(isBlocked('about:blank', ['about'])).toBe(false);
    expect(isBlocked(undefined, ['x.com'])).toBe(false);
  });
  it('isActiveOn: global switch wins', () => {
    expect(isActiveOn('https://a.com', { enabled: false, blockedSites: [] })).toBe(false);
    expect(isActiveOn('https://a.com', { enabled: true, blockedSites: ['a.com'] })).toBe(false);
    expect(isActiveOn(undefined, { enabled: true, blockedSites: ['a.com'] })).toBe(true);
  });
  it('addSite: dedup, sort, invalid input leaves list, does not mutate', () => {
    const list = ['b.com'];
    const out = addSite(list, 'https://www.A.com/x');
    expect(out).toEqual(['a.com', 'b.com']);
    expect(list).toEqual(['b.com']);
    expect(addSite(out, 'a.com')).toEqual(['a.com', 'b.com']);
    expect(addSite(out, 'not valid!')).toEqual(['a.com', 'b.com']);
  });
  it('unblockUrl removes exact and parent entries but not sibling or child entries', () => {
    expect(unblockUrl(['example.com', 'docs.example.com', 'other.com'], 'https://docs.example.com/x')).toEqual(['other.com']);
    expect(unblockUrl(['example.com', 'docs.example.com'], 'https://example.com')).toEqual(['docs.example.com']);
    expect(unblockUrl(['a.com'], 'about:blank')).toEqual(['a.com']);
  });
});
