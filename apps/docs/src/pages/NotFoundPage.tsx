import DocsLayout from "@/components/DocsLayout";
import Document from "@/components/Document";
import { allDocs } from "@/content/navigation";
import { SITE_NAME } from "@/lib/site-name";

/** Below /hono or /fetch with the sidebar of those docs; elsewhere the choice between them is not known. */
export default function NotFoundPage({ path }: { path: string }) {
  const docs = allDocs.find((candidate) => path.startsWith(`${candidate.path}/`));
  const title = `Not found · ${SITE_NAME}`;
  const message = (
    <>
      <h1 className="text-2xl font-bold">Not found</h1>
      <p className="mt-4">
        There is no page at <code>{path}</code>. <a href={docs?.path ?? "/"} className="underline">Go to the start</a>.
      </p>
    </>
  );
  if (!docs) {
    return (
      <Document title={title}>
        <main className="mx-auto max-w-2xl px-4 py-16">{message}</main>
      </Document>
    );
  }
  return (
    <DocsLayout docs={docs} title={title} description="There is no page at this address." pathsByBase={{ hono: "/hono", fetch: "/fetch" }}>
      {message}
    </DocsLayout>
  );
}
