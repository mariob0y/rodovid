import type { KinScope } from './layout/familyLayout';

const KEY = 'rodovid-kin-scope';

/** Яку рідню дерево показувало останнього разу на цьому пристрої; спершу – близьку. */
export function storedKinScope(): KinScope {
  try { return localStorage.getItem(KEY) === 'all' ? 'all' : 'near'; } catch { return 'near'; }
}

export function rememberKinScope(scope: KinScope): void {
  try { localStorage.setItem(KEY, scope); } catch { /* не запам'ятаємо, але перемкнемо */ }
}
