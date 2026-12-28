import { readFileSync } from 'node:fs';
import { gedcomToModel } from 'topola/gedcom';
import { describe, expect, it } from 'vitest';
import { mediaFiles } from './gedPackage';
import { readExtras } from './gedcomExtras';
import { cleanRef, isMetricUrl, readMetrics, setMetric, type MetricRecord } from './metrics';

const demo = readFileSync('public/family-demo.ged', 'utf8');
const birth: MetricRecord = {
  kind: 'birth', ref: 'Вигаданий архів, спр. 2, арк. 3 зв., № 4', url: 'https://example.org/files/1/?p=3', image: 'metrics/I1-20260101-101010.jpg',
};
const add = (ged: string, id: string, r: MetricRecord) => setMetric(ged, id, null, r) as string;

describe('метричні записи', () => {
  it('дописує запис у картку людини стандартними полями й читає його назад', () => {
    const ged = add(demo, 'I1', birth);
    expect(ged).toContain([
      '1 FACT Вигаданий архів, спр. 2, арк. 3 зв., № 4', '2 TYPE Метричний запис про народження',
      '2 NOTE Посилання: https://example.org/files/1/?p=3', '2 OBJE', '3 FILE metrics/I1-20260101-101010.jpg', '4 FORM jpg',
    ].join(ged.includes('\r\n') ? '\r\n' : '\n'));
    expect([...readMetrics(ged)]).toEqual([['I1', [birth]]]);
    const before = readExtras(demo).get('I1')!, after = readExtras(ged).get('I1')!;
    expect(after).toEqual({ ...before, metrics: [birth] });
  });
  it('родинна річ – окремий вид із власною назвою у файлі, у примітки й факти картки не потрапляє', () => {
    const thing: MetricRecord = { kind: 'keepsake', ref: 'Вигадана ложка', url: '', image: 'metrics/spoon.jpg' };
    const ged = add(add(demo, 'I1', birth), 'I1', thing);
    expect(ged).toContain('2 TYPE Родинна річ');
    expect(readMetrics(ged).get('I1')).toEqual([birth, thing]);
    expect(readExtras(ged).get('I1')).toEqual({ ...readExtras(demo).get('I1')!, metrics: [birth, thing] });
    expect(mediaFiles(ged)).toContain(thing.image);
    expect(setMetric(setMetric(ged, 'I1', thing, null) as string, 'I1', birth, null)).toBe(demo);
  });
  it('скріншот не стає аватаркою, але йде в архів .zip і на телефон', () => {
    const ged = add(demo, 'I1', birth);
    const person = (text: string) => gedcomToModel(text).indis.find(i => i.id === 'I1');
    expect(person(ged)?.images).toEqual(person(demo)?.images);
    expect(person(ged)?.notes).toEqual(person(demo)?.notes);
    expect(mediaFiles(ged)).toContain(birth.image);
  });
  it('змінює й прибирає саме той запис, решту файлу лишає байт у байт', () => {
    const death: MetricRecord = { kind: 'death', ref: '', url: 'https://example.org/2', image: '' };
    const two = add(add(demo, 'I1', birth), 'I1', death);
    expect(readMetrics(two).get('I1')).toEqual([birth, death]);
    const changed = setMetric(two, 'I1', birth, { ...birth, kind: 'marriage', image: '' }) as string;
    expect(readMetrics(changed).get('I1')).toEqual([{ ...birth, kind: 'marriage', image: '' }, death]);
    expect(setMetric(setMetric(two, 'I1', birth, null) as string, 'I1', death, null)).toBe(demo);
    const crlf = demo.replace(/\r?\n/g, '\r\n');
    expect(setMetric(add(crlf, 'I2', birth), 'I2', birth, null)).toBe(crlf);
  });
  it('під час зміни зберігає джерело, дату й інші примітки, дописані в іншій програмі', () => {
    const ged = [
      '0 @I1@ INDI', '1 NAME Іван /Вигаданий/', '1 FACT спр. 2', '2 DATE 1 MAR 1896', '2 TYPE Метричний запис про народження',
      '2 SOUR @S1@', '3 PAGE арк. 5', '2 NOTE Посилання: https://example.org/1', '2 NOTE Хрещені: вигадані', '3 CONT і ще хтось',
      '2 OBJE', '3 FILE a.jpg', '2 OBJE', '3 FILE b.jpg', '1 SEX M', '0 TRLR',
    ].join('\n');
    const was = readMetrics(ged).get('I1')![0];
    expect(was).toEqual({ kind: 'birth', ref: 'спр. 2', url: 'https://example.org/1', image: 'a.jpg' });
    expect(setMetric(ged, 'I1', was, { ...was, ref: 'спр. 3', url: 'https://example.org/2' })).toBe([
      '0 @I1@ INDI', '1 NAME Іван /Вигаданий/', '1 FACT спр. 3', '2 TYPE Метричний запис про народження',
      '2 NOTE Посилання: https://example.org/2', '2 OBJE', '3 FILE a.jpg', '4 FORM jpg',
      '2 DATE 1 MAR 1896', '2 SOUR @S1@', '3 PAGE арк. 5', '2 NOTE Хрещені: вигадані', '3 CONT і ще хтось',
      '2 OBJE', '3 FILE b.jpg', '1 SEX M', '0 TRLR',
    ].join('\n'));
  });
  it('не чіпає файлу, якщо людини немає чи запис уже інший', () => {
    expect(setMetric(demo, 'I999', null, birth)).toBeNull();
    expect(setMetric(demo, 'I1\n0 TRLR', null, birth)).toBeNull();
    expect(setMetric(demo, 'I1', birth, null)).toBe('changed');
  });
  it('опис – завжди один рядок, посилання – лише http(s)', () => {
    expect(cleanRef(' спр. 2\r\n0 @I9@ INDI\t арк. 3 ')).toBe('спр. 2 0 @I9@ INDI арк. 3');
    expect(isMetricUrl('https://example.org/files/1/')).toBe(true);
    for (const bad of ['', 'example.org', 'javascript:alert(1)', 'https://', 'https://a.b/ c', 'https://a.b/\n1 NAME x']) expect(isMetricUrl(bad), bad).toBe(false);
  });
});
