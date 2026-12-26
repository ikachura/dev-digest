/** Links from the API are followed only when they lead to github.com. */
export function isGithubUrl(url: string | null | undefined): url is string {
  return !!url && url.startsWith("https://github.com/");
}
