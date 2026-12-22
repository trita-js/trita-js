import { memoizePerRequest } from "trita-js/server";
import Document from "./Document";
import LikeButton from "./LikeButton";

// An ordinary async function: a fetch to an API or a database works too.
const getQuote = memoizePerRequest(async () => {
  await new Promise((resolve) => setTimeout(resolve, 50));
  return {
    quote: "Simplicity is the ultimate sophistication.",
    author: "unknown",
  };
});

export default async function HomePage() {
  const { quote, author } = await getQuote();
  return (
    <Document title="My app">
      <blockquote>
        {quote} <cite>{author}</cite>
      </blockquote>
      <LikeButton />
    </Document>
  );
}
