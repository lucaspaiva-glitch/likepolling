export const defaultName = 'Mochi';

export function parseName(value) {
  const name = value.trim();
  return name && Array.from(name).length <= 24 ? name : null;
}

export function nameError(value) {
  if (!value.trim()) return 'Enter a name for your bot.';
  return parseName(value) ? '' : 'Names can be up to 24 characters.';
}
