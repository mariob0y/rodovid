import { expect, it } from 'vitest';
import { formatDate, lifespan } from './dates';

it('форматує точні й неточні дати', () => {
  expect(formatDate({ date: { day: 1, month: 11, year: 1964 } }, true)).toBe('01.11.1964');
  expect(formatDate({ date: { day: 1, month: 11, year: 1964 } })).toBe('1964');
  expect(formatDate({ date: { qualifier: 'abt', year: 1835 } })).toBe('бл. 1835');
  expect(formatDate({ dateRange: { to: { year: 1910 } } })).toBe('до 1910');
  expect(formatDate({ dateRange: { from: { year: 1905 } } })).toBe('після 1905');
  expect(formatDate({ dateRange: { from: { year: 1838 }, to: { year: 1842 } } })).toBe('1838–1842');
  expect(formatDate(undefined)).toBe('');
});
it('складає роки життя', () => {
  expect(lifespan({ date: { year: 1892 } }, { date: { year: 1964 } })).toBe('1892 – 1964');
  expect(lifespan({ date: { year: 1980 } })).toBe('* 1980');
  expect(lifespan({ date: { qualifier: 'abt', year: 1835 } }, { date: { year: 1901 } })).toBe('* бл. 1835 † 1901');
});
