"use client";

/** Bytes as a prop: React writes them to the payload as they are, not as text. */
export default function ShowsBytes({ bytes }: { bytes: Uint8Array }) {
  return <p>{`Bytes: ${bytes.join(" ")}`}</p>;
}
