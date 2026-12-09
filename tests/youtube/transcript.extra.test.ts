import { describe, expect, it } from 'vitest';
import {
  captionTracks, cleanVideoUrl, findTrack, formatTimestamp, languageName, listTracks, matchLanguage, parseJson3,
  parsePlayerResponse, parseTimestamp, pickTrack, preferLanguage, segmentsFromPanel, segmentsToMarkdown, findTranscriptButton, panelLanguages,
} from '@/src/youtube/transcript';

const tr = (languageCode: string, kind?: string, name?: string) => ({ baseUrl: `u/${languageCode}${kind ?? ''}`, languageCode, kind, name });

describe('parsePlayerResponse', () => {
  it('skips an earlier marker that is not JSON (null assignment, function body) and finds the real one', () => {
    const html = 'var ytInitialPlayerResponse = null; function f(){ return {a:1}; } ytInitialPlayerResponse = {"x":{"y":[1,2]},"s":"}{"};var z=1;';
    expect(parsePlayerResponse(html)).toEqual({ x: { y: [1, 2] }, s: '}{' });
  });
  it('handles escaped quotes and backslashes inside strings', () => {
    const html = 'ytInitialPlayerResponse = {"t":"he said \\"}\\" and \\\\","n":1};';
    expect(parsePlayerResponse(html)).toEqual({ t: 'he said "}" and \\', n: 1 });
  });
  it('truncated JSON (no closing brace) -> null, no infinite loop', () => {
    expect(parsePlayerResponse('ytInitialPlayerResponse = {"a":{"b":1}')).toBeNull();
  });
  it('marker with no brace afterwards -> null', () => {
    expect(parsePlayerResponse('ytInitialPlayerResponse')).toBeNull();
    expect(parsePlayerResponse('')).toBeNull();
  });
  it('unicode and huge-ish payloads', () => {
    const big = JSON.stringify({ t: 'Привет 😀'.repeat(5000), n: [1, { a: '}' }] });
    expect(parsePlayerResponse(`<script>var ytInitialPlayerResponse = ${big};</script>`)).toEqual(JSON.parse(big));
  });
});

describe('captionTracks', () => {
  it('reads name from simpleText or runs; tolerates missing structure', () => {
    const p = { captions: { playerCaptionsTracklistRenderer: { captionTracks: [
      { baseUrl: 'a', languageCode: 'en', name: { simpleText: 'English' } },
      { baseUrl: 'b', languageCode: 'ru', kind: 'asr', name: { runs: [{ text: 'Рус' }, { text: 'ский' }] } },
      { baseUrl: 'c', languageCode: 'de' },
    ] } } };
    expect(captionTracks(p).map((t) => t.name)).toEqual(['English', 'Русский', undefined]);
    expect(captionTracks(null)).toEqual([]);
    expect(captionTracks({})).toEqual([]);
    expect(captionTracks({ captions: {} })).toEqual([]);
  });
});

describe('pickTrack', () => {
  it('manual in preferred language beats auto in a more-preferred language only if listed earlier', () => {
    const tracks = [tr('ru', 'asr'), tr('en'), tr('de')];
    expect(pickTrack(tracks, ['ru', 'en'])!.languageCode).toBe('en');
  });
  it('falls to auto in a preferred language, then first manual, then anything; empty -> undefined', () => {
    expect(pickTrack([tr('ru', 'asr'), tr('de')], ['ru'])!.kind).toBe('asr');
    expect(pickTrack([tr('fr', 'asr'), tr('de')], ['ru'])!.languageCode).toBe('de');
    expect(pickTrack([tr('fr', 'asr')], ['ru'])!.languageCode).toBe('fr');
    expect(pickTrack([], ['ru'])).toBeUndefined();
  });
  it('regional variants match their base language', () => {
    expect(pickTrack([tr('pt-BR'), tr('en')], ['pt'])!.languageCode).toBe('pt-BR');
  });
  it('no preferences -> first manual', () => {
    expect(pickTrack([tr('fr', 'asr'), tr('de'), tr('en')], [])!.languageCode).toBe('de');
  });
});

describe('listTracks / findTrack / preferLanguage', () => {
  it('manual and asr of one language are two entries; duplicates collapse; labels capitalised', () => {
    const list = listTracks([tr('en', 'asr'), tr('en'), tr('en'), tr('ru')], 'ru', 'авто');
    expect(list.map((t) => [t.languageCode, t.kind ?? '', t.label])).toEqual([
      ['en', '', 'Английский'], ['ru', '', 'Русский'], ['en', 'asr', 'Английский (авто)'],
    ]);
  });
  it('invalid language code does not throw, label is the code', () => {
    expect(languageName('not a code!!', 'en')).toBe('not a code!!');
    expect(languageName('zz', 'en')).toBeTruthy();
  });
  it('findTrack distinguishes asr from manual and returns undefined for missing', () => {
    const tracks = [tr('en', 'asr'), tr('en')];
    expect(findTrack(tracks, { languageCode: 'en' })!.kind).toBeUndefined();
    expect(findTrack(tracks, { languageCode: 'en', kind: 'asr' })!.kind).toBe('asr');
    expect(findTrack([tr('en')], { languageCode: 'en', kind: 'asr' })).toBeUndefined();
    expect(findTrack(tracks, { languageCode: 'fr' })).toBeUndefined();
  });
  it('preferLanguage keeps relative order, does not mutate, ignores unknown language', () => {
    const list = [{ languageCode: 'de', label: 'de' }, { languageCode: 'ru', label: 'ru' }, { languageCode: 'ru', kind: 'asr', label: 'ru-auto' }, { languageCode: 'en', label: 'en' }];
    expect(preferLanguage(list, 'ru').map((t) => t.label)).toEqual(['ru', 'ru-auto', 'de', 'en']);
    expect(list[0]!.label).toBe('de');
    expect(preferLanguage(list, 'xx')).toBe(list);
    expect(preferLanguage(list, null)).toBe(list);
  });
});

describe('cleanVideoUrl', () => {
  it('drops list/t/index, encodes odd ids, keeps invalid input as is', () => {
    expect(cleanVideoUrl('https://www.youtube.com/watch?v=abc&list=PL1&t=30s&index=2')).toBe('https://www.youtube.com/watch?v=abc');
    expect(cleanVideoUrl('https://www.youtube.com/watch?v=a b&x=1')).toBe('https://www.youtube.com/watch?v=a%20b');
    expect(cleanVideoUrl('https://www.youtube.com/playlist?list=1')).toBe('https://www.youtube.com/playlist?list=1');
    expect(cleanVideoUrl('garbage')).toBe('garbage');
  });
});

describe('json3 and timestamps', () => {
  it('parseJson3: skips events without segs / blank text, normalises whitespace, tolerates junk', () => {
    const out = parseJson3({ events: [
      { tStartMs: 1500, segs: [{ utf8: 'Hello\n' }, { utf8: ' world ' }] },
      { tStartMs: 2000 },
      { tStartMs: 3000, segs: [{ utf8: '\n' }] },
      { segs: [{ utf8: 'no start' }] },
      { tStartMs: 4000, segs: [{} as { utf8: string }, { utf8: 'x' }] },
    ] });
    expect(out).toEqual([{ start: 1.5, text: 'Hello world' }, { start: 0, text: 'no start' }, { start: 4, text: 'x' }]);
    expect(parseJson3(null)).toEqual([]);
    expect(parseJson3({})).toEqual([]);
  });
  it('parseTimestamp: h:mm:ss, mm:ss, ss, junk, whitespace', () => {
    expect(parseTimestamp('1:02:03')).toBe(3723);
    expect(parseTimestamp(' 12:34\n')).toBe(754);
    expect(parseTimestamp('45')).toBe(45);
    expect(parseTimestamp('')).toBe(0);
    expect(parseTimestamp('ab:cd')).toBe(0);
  });
  it('formatTimestamp boundaries', () => {
    expect(formatTimestamp(0)).toBe('0:00');
    expect(formatTimestamp(59.9)).toBe('0:59');
    expect(formatTimestamp(60)).toBe('1:00');
    expect(formatTimestamp(3599)).toBe('59:59');
    expect(formatTimestamp(3600)).toBe('1:00:00');
    expect(formatTimestamp(36000 + 61)).toBe('10:01:01');
  });
  it('format -> parse round trip for many values', () => {
    for (const s of [0, 1, 59, 60, 61, 3599, 3600, 3661, 86399]) expect(parseTimestamp(formatTimestamp(s))).toBe(s);
  });
});

describe('segmentsToMarkdown', () => {
  const url = 'https://www.youtube.com/watch?v=VID';
  it('starts a new paragraph exactly at the "every" boundary, not before', () => {
    const md = segmentsToMarkdown([{ start: 0, text: 'a' }, { start: 59, text: 'b' }, { start: 60, text: 'c' }], url);
    expect(md).toBe(`[0:00](${url}&t=0s) a b\n\n[1:00](${url}&t=60s) c`);
  });
  it('paragraph boundary is measured from the first segment of the paragraph, not the previous one', () => {
    const segs = [0, 30, 59, 61].map((start, i) => ({ start, text: `s${i}` }));
    expect(segmentsToMarkdown(segs, url).split('\n\n')).toHaveLength(2);
  });
  it('empty input -> empty string; fractional start floors in the link', () => {
    expect(segmentsToMarkdown([], url)).toBe('');
    expect(segmentsToMarkdown([{ start: 5.9, text: 'x' }], url)).toContain('&t=5s)');
  });
  it('every <= 0 puts each segment in its own paragraph', () => {
    expect(segmentsToMarkdown([{ start: 0, text: 'a' }, { start: 0, text: 'b' }], url, 0).split('\n\n')).toHaveLength(2);
  });
  it('url without v= links to the plain url', () => {
    expect(segmentsToMarkdown([{ start: 3, text: 'x' }], 'https://www.youtube.com/')).toContain('](https://www.youtube.com/)');
  });
});

describe('panel DOM', () => {
  const root = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d; };
  it('new layout: skips empty captions, parses h:mm:ss, ignores the timestamp a11y label', () => {
    const d = root(`<ytd-engagement-panel-section-list-renderer>
      <transcript-segment-view-model><div class="ytwTranscriptSegmentViewModelTimestamp">1:01:05</div><div>1 hour, 1 minute</div><span role="text">  Привет \n мир </span></transcript-segment-view-model>
      <transcript-segment-view-model><div class="ytwTranscriptSegmentViewModelTimestamp">1:01:09</div><span role="text">   </span></transcript-segment-view-model>
      </ytd-engagement-panel-section-list-renderer>`);
    expect(segmentsFromPanel(d)).toEqual([{ start: 3665, text: 'Привет мир' }]);
  });
  it('segment without a timestamp node starts at 0', () => {
    const d = root('<ytd-engagement-panel-section-list-renderer><ytd-transcript-segment-renderer><div class="segment-text">t</div></ytd-transcript-segment-renderer></ytd-engagement-panel-section-list-renderer>');
    expect(segmentsFromPanel(d)).toEqual([{ start: 0, text: 't' }]);
  });
  it('segments outside any engagement panel are still read via their parent', () => {
    const d = root('<section><ytd-transcript-segment-renderer><div class="segment-timestamp">0:03</div><div class="segment-text">x</div></ytd-transcript-segment-renderer></section>');
    expect(segmentsFromPanel(d)).toEqual([{ start: 3, text: 'x' }]);
  });
  it('findTranscriptButton prefers the structural selector; none -> null', () => {
    const d = root('<button aria-label="Show transcript" id="b"></button><ytd-video-description-transcript-section-renderer><button id="s"></button></ytd-video-description-transcript-section-renderer>');
    expect(findTranscriptButton(d)!.id).toBe('s');
    expect(findTranscriptButton(root('<button>x</button>'))).toBeNull();
  });
  it('panelLanguages: dedupes, drops blank items, reads selection from aria-selected or iron-selected', () => {
    const d = root(`<ytd-transcript-footer-renderer>
      <tp-yt-paper-item aria-selected="true"> English </tp-yt-paper-item>
      <tp-yt-paper-item class="iron-selected">Русский</tp-yt-paper-item>
      <tp-yt-paper-item>   </tp-yt-paper-item>
      <tp-yt-paper-item aria-selected="false">Deutsch</tp-yt-paper-item></ytd-transcript-footer-renderer>`);
    expect(panelLanguages(d).map((l) => [l.label, l.selected])).toEqual([['English', true], ['Русский', true], ['Deutsch', false]]);
  });
  it('matchLanguage: case/whitespace-insensitive exact name; missing name -> -1', () => {
    expect(matchLanguage(['English', ' русский (авто) '], { languageCode: 'ru', name: 'Русский  (Авто)' })).toBe(1);
    expect(matchLanguage(['English', ' Русский '], { languageCode: 'ru', name: 'русский' })).toBe(1);
    expect(matchLanguage(['English'], { languageCode: 'en' })).toBe(-1);
  });
});
