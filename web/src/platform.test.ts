import { describe, expect, it } from 'vitest';
import { bluefyLink, platformOf } from './platform';

describe('platformOf', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';
  it.each([
    ['ios', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', maxTouchPoints: 5 }],
    ['ios', { userAgent: mac, maxTouchPoints: 5 }], // iPads report a Mac user agent
    ['android', { userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:130.0) Firefox/130.0', maxTouchPoints: 5 }],
    ['computer', { userAgent: mac, maxTouchPoints: 0 }],
  ])('%s', (expected, nav) => expect(platformOf(nav)).toBe(expected));
});

it('bluefyLink encodes the page address', () =>
  expect(bluefyLink('https://blinds.example.com/')).toBe('bluefy://open?url=https%3A%2F%2Fblinds.example.com%2F'));
