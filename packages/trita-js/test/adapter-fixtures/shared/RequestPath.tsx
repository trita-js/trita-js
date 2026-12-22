import { getRequestUrl } from "trita-js/url";

/** Without "use client": for server components and client components. */
export default function RequestPath({ from }: { from: string }) {
  return <p>{`Request path in ${from}: ${getRequestUrl().pathname}`}</p>;
}
