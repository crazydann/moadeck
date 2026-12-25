import { metrics } from './visit.mjs';
import { surfaces } from './observe.mjs';

export const names = new Set([...metrics, ...Object.keys(surfaces).map(s => 'impression_' + s)]);
export const dayMs = 86400000;
export const korea = 9 * 3600000;
export const dayNumber = (now = Date.now()) => Math.floor((now + korea) / dayMs);
export const database = 'projects/moadeck-82064/databases/(default)/documents';
export const base = 'https://firestore.googleapis.com/v1/' + database;

export function writes(day, counts) {
  return Object.entries(counts).filter(([name,n]) =>
    names.has(name) && Number.isInteger(n) && n > 0 && n <= 100
  ).map(([name, n]) => ({
    transform: {
      document: database + '/dailyCounts/' + day + '/metrics/' + name,
      fieldTransforms: [{ fieldPath:'total', increment:{integerValue:String(n)} }],
    },
  }));
}
