export const pages = true;
export function route() {
  const path = location.hash.slice(1);
  return new URL(/^\/(?![/\\])/.test(path) ? path : '/', location.origin);
}
export const hrefFor = (path) => '#' + path;
