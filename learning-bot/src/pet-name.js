export const defaultName = 'Mochi';

export function parseName(value) {
  const name = value.trim();
  return name && Array.from(name).length <= 24 ? name : null;
}
