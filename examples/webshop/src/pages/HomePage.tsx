import { notFound } from "trita-js/server";
import { getRequestUrl } from "trita-js/url";
import AddOneToCart from "@/components/AddOneToCart";
import Document from "@/components/Document";
import ProductList from "@/components/ProductList";
import { CATEGORIES, getProducts, isCategory } from "@/lib/products";

export default async function HomePage() {
  const category = getRequestUrl().searchParams.get("category");
  if (category !== null && !isCategory(category)) notFound();
  const products = await getProducts(category);
  return (
    <Document>
      <title>Waymark: everything for the trail</title>
      <h1>Everything for the trail</h1>
      <nav className="categories" aria-label="Categories">
        <a href="/" aria-current={category ? undefined : "page"}>
          all
        </a>
        {CATEGORIES.map((name) => (
          <a
            key={name}
            href={`/?category=${name}`}
            aria-current={name === category ? "page" : undefined}
          >
            {name}
          </a>
        ))}
      </nav>
      <ProductList
        products={products}
        renderForm={({ id, name }) => (
          <AddOneToCart productId={id} productName={name} />
        )}
      />
    </Document>
  );
}
