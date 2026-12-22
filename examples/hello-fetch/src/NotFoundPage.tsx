import Document from "./Document";

export default function NotFoundPage({ path }: { path: string }) {
  return (
    <Document title="Not found">
      <p>There is no page at {path}.</p>
    </Document>
  );
}
