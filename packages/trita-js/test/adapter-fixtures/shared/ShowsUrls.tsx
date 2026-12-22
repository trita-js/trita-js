"use client";

import { useUrl } from "trita-js/client";
import RequestPath from "./RequestPath.tsx";

export default function ShowsUrls() {
  const { pathname } = useUrl();
  return (
    <>
      <RequestPath from="a client component" />
      <p>{`Path that follows changes: ${pathname}`}</p>
    </>
  );
}
