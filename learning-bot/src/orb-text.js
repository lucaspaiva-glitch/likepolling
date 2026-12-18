export const followUp = 'What do you wanna know about these files?';

export function introduction(name) {
  return [
    `I’m ${name}, your Like Polling + Pocket Bot.`,
    'I learn only from files you give me, answer with citations, and open Like Polling sections.',
    '',
    '1. Drop files on me.',
    '2. Tap me to talk. Tap again to stop.',
    '3. Hover over me to type or pick a section.',
  ].join('\n');
}

export function describeBot(name, library) {
  const sources = library?.sources ?? [];
  const titles = sources.slice(0, 5).map(({ title }) => title).join(', ');
  const more = sources.length > 5 ? ` and ${sources.length - 5} more` : '';
  const files = sources.length ? `My files: ${titles}${more}.` : 'I don’t have any files yet. Drop one on me to get started.';
  return `I’m ${name}, your Like Polling + Pocket Bot. I’m at level ${library?.level ?? 1}.\n${files}`;
}

export function dropSummary(results) {
  const learned = results.filter(({ read }) => read);
  const parts = [];
  if (learned.length) {
    const names = learned.slice(0, 3).map(({ name }) =>
      [...name.replace(/(?<=.)\.[^.]+$/, '').replace(/[._-]+/g, ' ')].slice(0, 45).join(''),
    ).join(', ');
    const more = learned.length > 3 ? ` and ${learned.length - 3} more` : '';
    parts.push(`I read ${names}${more}.`);
    const audio = learned.filter((file) => file.audio);
    const preview = learned.find((file) => !file.audio && file.preview)?.preview;
    if (preview) parts.push(`Here’s a little of what I found: ${preview}`);
    for (const file of audio) parts.push(`\n\n${file.name}\n${file.preview}\n`);
  }
  if (learned.length !== results.length) {
    parts.push('I couldn’t read some of that. Try an unlocked copy with selectable text.');
  }
  return [...parts, followUp].join(' ');
}
