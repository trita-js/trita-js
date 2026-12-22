/** RFC 6265, 5.4. The pair is as it was sent. */
export function cookiesOf(cookieHeader: string | null | undefined): { name: string; pair: string }[] {
  return (cookieHeader ?? "")
    .split(";")
    .map((pair) => pair.trim())
    .filter(Boolean)
    .map((pair) => ({ name: pair.split("=")[0]!.trim(), pair }));
}
