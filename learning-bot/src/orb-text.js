export const followUp = 'What do you wanna know about these files?';

export function dropSummary(results) {
  const learned = results.filter(({ read }) => read);
  const parts = [];
  if (learned.length) {
    const names = learned.slice(0, 3).map(({ name }) =>
      [...name.replace(/(?<=.)\.[^.]+$/, '').replace(/[._-]+/g, ' ')].slice(0, 45).join(''),
    ).join(', ');
    const more = learned.length > 3 ? ` and ${learned.length - 3} more` : '';
    parts.push(`I read ${names}${more}.`);
    const preview = learned.find((file) => file.preview)?.preview;
    if (preview) parts.push(`Here’s a little of what I found: ${preview}`);
  }
  if (learned.length !== results.length) {
    parts.push('I couldn’t read some of that. Try an unlocked copy with selectable text.');
  }
  return [...parts, followUp].join(' ');
}
