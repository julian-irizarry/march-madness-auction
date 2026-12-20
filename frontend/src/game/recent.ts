// The games this browser has a seat in, newest first, so home can offer a way back.
const KEY = "mma:games";
const KEEP = 5;

export function recentGames(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(value)
      ? value.filter((c) => typeof c === "string")
      : [];
  } catch {
    return [];
  }
}

export function rememberGame(code: string): void {
  try {
    const games = [code, ...recentGames().filter((c) => c !== code)];
    localStorage.setItem(KEY, JSON.stringify(games.slice(0, KEEP)));
  } catch {
    // Private mode and the like: nothing to remember with.
  }
}

export function forgetGame(code: string): void {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify(recentGames().filter((c) => c !== code)),
    );
  } catch {
    // Nothing was remembered either.
  }
}
