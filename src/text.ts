/** A server address without slashes at its end, so a path can follow. */
export function withoutTrailingSlashes(url: string): string {
  let end = url.length;
  while (url[end - 1] === '/') end--;
  return url.slice(0, end);
}

/** Whether a line is only a test runner's row of progress dots, with or without a percentage after it. */
export function isProgressLine(line: string): boolean {
  const text = line.trim();
  let dots = 0;
  while (text[dots] === '.' || text[dots] === '․') dots++;
  if (dots < 5) return false;
  const rest = text.slice(dots).trim();
  return rest === '' || (rest.startsWith('[') && rest.endsWith('%]') && /^\d+$/.test(rest.slice(1, -2).trim()));
}
