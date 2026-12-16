import { describe, expect, it } from 'vitest';
import { translit } from './translit';

describe('translit', () => {
  // Приклади з таблиці постанови КМУ № 55.
  it.each([
    ['Алушта', 'Alushta'], ['Борщагівка', 'Borshchahivka'], ['Вінниця', 'Vinnytsia'], ['Гадяч', 'Hadiach'],
    ['Згорани', 'Zghorany'], ['Розгон', 'Rozghon'], ['Ґалаґан', 'Galagan'], ['Горґани', 'Horgany'],
    ['Дон', 'Don'], ['Рівне', 'Rivne'], ['Єнакієве', 'Yenakiieve'], ['Наєнко', 'Naienko'], ['Житомир', 'Zhytomyr'],
    ['Закарпаття', 'Zakarpattia'], ['Медвин', 'Medvyn'], ['Іршава', 'Irshava'], ['Їжакевич', 'Yizhakevych'],
    ['Кадиївка', 'Kadyivka'], ['Йосипівка', 'Yosypivka'], ['Стрий', 'Stryi'], ['Олексій', 'Oleksii'],
    ['Хуст', 'Khust'], ['Ціпки', 'Tsipky'], ['Чернівці', 'Chernivtsi'], ['Шостка', 'Shostka'],
    ['Гоща', 'Hoshcha'], ['Русь', 'Rus'], ['Юрій', 'Yurii'], ['Корюківка', 'Koriukivka'], ['Яготин', 'Yahotyn'],
    ['Ічня', 'Ichnia'], ["Знам'янка", 'Znamianka'], ['Знам’янка', 'Znamianka'], ['Короп’є', 'Koropie'],
  ])('%s → %s', (uk, en) => expect(translit(uk)).toBe(en));

  it('ім\'я, по батькові й прізвище', () => {
    expect(translit('Андрій Тарасович')).toBe('Andrii Tarasovych');
    expect(translit('Марія Костянтинівна Сєрова')).toBe('Mariia Kostiantynivna Sierova');
  });
  it('усе слово великими – латиницею теж великими', () => expect(translit('ЩУКА Юрій')).toBe('SHCHUKA Yurii'));
  it('решта тексту не змінюється', () => {
    expect(translit('Petrenko (бл. 1890?)')).toBe('Petrenko (bl. 1890?)');
    expect(translit('Петро-Іван')).toBe('Petro-Ivan');
  });
});
