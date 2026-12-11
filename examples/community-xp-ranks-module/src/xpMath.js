/**
 * Pure XP progression & progress-bar helpers for the community-xp-ranks module.
 */

export function xpForLevel(level) {
  if (level <= 0) return 0;
  return 100 * level * level;
}

export function levelFromXp(totalXp) {
  const safeXp = Math.max(0, Math.floor(totalXp));
  return Math.floor(Math.sqrt(safeXp / 100));
}

export function describeProgress(totalXp) {
  const level = levelFromXp(totalXp);
  const currentFloor = xpForLevel(level);
  const nextCeiling = xpForLevel(level + 1);
  const intoLevel = Math.max(0, totalXp - currentFloor);
  const span = Math.max(1, nextCeiling - currentFloor);
  const ratio = Math.min(1, intoLevel / span);
  const filled = Math.round(ratio * 12);
  const bar = `${"█".repeat(filled)}${"░".repeat(12 - filled)}`;
  return {
    level,
    totalXp,
    intoLevel,
    neededForNext: span,
    percent: Math.round(ratio * 100),
    bar,
  };
}

export function sortLeaderboard(entries) {
  return [...entries].sort((a, b) => b.xp - a.xp || a.userId.localeCompare(b.userId));
}
