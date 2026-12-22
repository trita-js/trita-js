import { expect, test } from "vitest";
import { createPagePayloadPiece, readPagePayloadPiece } from "../src/client/shared-with-server.ts";

const bytesOf = (text: string) => new TextEncoder().encode(text);

test("text stays text, and comes back as the same bytes", () => {
  const bytes = bytesOf('1:{"title":"Café ☕ </script>"}\n');
  expect(createPagePayloadPiece(bytes)).toBe('1:{"title":"Café ☕ </script>"}\n');
  expect(readPagePayloadPiece(createPagePayloadPiece(bytes))).toEqual(bytes);
});

test("bytes that are not UTF-8, as React writes a typed array: base64, and the same bytes back", () => {
  const bytes = new Uint8Array([...bytesOf("2:o3,"), 0xff, 0xfe, 0x80, ...bytesOf("\n")]);
  expect(createPagePayloadPiece(bytes)).toEqual({ base64: Buffer.from(bytes).toString("base64") });
  expect(readPagePayloadPiece(createPagePayloadPiece(bytes))).toEqual(bytes);
});

test("a character cut in two by the end of a chunk: both halves come back as they were", () => {
  const bytes = bytesOf("é");
  const halves = [bytes.slice(0, 1), bytes.slice(1)].map(createPagePayloadPiece);
  expect(halves.every((piece) => typeof piece !== "string")).toBe(true);
  expect(Buffer.concat(halves.map(readPagePayloadPiece))).toEqual(Buffer.from(bytes));
});

test("a piece that starts with U+FEFF keeps it", () => {
  const bytes = bytesOf("\uFEFFtext");
  expect(readPagePayloadPiece(createPagePayloadPiece(bytes))).toEqual(bytes);
});

test("every byte value survives", () => {
  const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
  expect(readPagePayloadPiece(createPagePayloadPiece(bytes))).toEqual(bytes);
});
