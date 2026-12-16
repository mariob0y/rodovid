import { describe, expect, it } from 'vitest';
import { photoChanged, photoUrl } from './photo';

describe('photoUrl', () => {
  it('відносний шлях веде в нашу папку media', () => {
    expect(photoUrl('I4.jpg')).toBe('/media/I4.jpg');
    expect(photoUrl('./media/Петренко/I4.jpg')).toBe('/media/' + encodeURIComponent('Петренко') + '/I4.jpg');
  });
  it('абсолютний шлях з іншого комп\'ютера зводить до імені файлу', () => {
    expect(photoUrl('C:\\Gramps\\media\\x.png')).toBe('/media/x.png');
    expect(photoUrl('/home/u/media/y.jpg')).toBe('/media/y.jpg');
  });
  it('не завантажує зовнішні адреси й не виходить за межі папки', () => {
    expect(photoUrl('https://example.com/a.jpg')).toBeUndefined();
    expect(photoUrl('//cdn.example.com/a.jpg')).toBeUndefined();
    expect(photoUrl('../secret.jpg')).toBeUndefined();
    expect(photoUrl('')).toBeUndefined();
  });
  it('замінене фото з тією ж назвою браузер бере наново', () => {
    expect(photoUrl('zamina.jpg')).toBe('/media/zamina.jpg');
    photoChanged('zamina.jpg');
    expect(photoUrl('zamina.jpg')).toMatch(/^\/media\/zamina\.jpg\?v=\d+$/);
    expect(photoUrl('./media/zamina.jpg')).toBe(photoUrl('zamina.jpg'));
    expect(photoUrl('insha.jpg')).toBe('/media/insha.jpg');
  });
});
