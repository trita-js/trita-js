import Document from "@/components/Document";
import { SITE_NAME } from "@/lib/site-name";

export default function ErrorPage() {
  return (
    <Document title={`Error · ${SITE_NAME}`}>
      <main className="mx-auto max-w-2xl px-4 py-16">
        <h1 className="text-2xl font-bold">Something went wrong</h1>
        <p className="mt-4">
          This page could not be made. <a href="/" className="underline">Go to the start</a>.
        </p>
      </main>
    </Document>
  );
}
