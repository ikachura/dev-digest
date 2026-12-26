export function formatCount(n: number): string {
  return n < 1000 ? String(n) : `${(n / 1000).toFixed(1)}k`;
}

export async function repoStars(fullName: string): Promise<string> {
  const res = await fetch(`https://api.github.com/repos/${fullName}`);
  if (res.status === 404) return "unknown";
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const repo = (await res.json()) as { stargazers_count: number };
  return formatCount(repo.stargazers_count);
}
