export function formatExportSize(bytes) {
  if (!bytes) return '0 KB';
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return value < 0.01 ? '<0.01 KB' : `${Number(value.toFixed(2))} ${units[unit]}`;
}

export function exportPathLabel(item) {
  return `${item.folder}/${item.dest_name}${item.collision_renamed ? ' (collision-safe)' : ''}`;
}
