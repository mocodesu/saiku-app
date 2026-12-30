const URL_PATTERN =
  /(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)+(?:\/\S*)?/i;

export function containsExternalLink(value: string): boolean {
  return URL_PATTERN.test(value);
}
