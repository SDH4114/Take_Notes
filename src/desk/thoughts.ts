// Quick capture: thoughts of a day under its heading, the newest day at the end. Pure functions.
const two = (n: number) => String(n).padStart(2, '0');

export function addThought(markdown: string, text: string, now: Date): string {
  const day = `## ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const lines = text.trim().split(/\r?\n/).map((l, i) => (i && l.trim() ? `  ${l.trimEnd()}` : l.trimEnd()));
  const item = `- ${two(now.getHours())}:${two(now.getMinutes())} ${lines.join('\n')}`;
  const old = markdown.trimEnd();
  const last = old.split('\n').findLast((l) => l.startsWith('## '))?.trim();
  if (last === day) return `${old}\n${item}\n`;
  return `${old ? `${old}\n\n` : ''}${day}\n\n${item}\n`;
}
