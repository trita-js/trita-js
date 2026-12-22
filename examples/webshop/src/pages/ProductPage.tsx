import { notFound } from "trita-js/server";
import AddToCart from "@/components/AddToCart";
import Document from "@/components/Document";
import { formatPrice } from "@/lib/format-price";
import { getProduct } from "@/lib/products";

export default async function ProductPage({ id }: { id: string }) {
  const product = await getProduct(id);
  if (!product) notFound();
  return (
    <Document>
      <title>{`${product.name} · Waymark`}</title>
      <meta name="description" content={product.description} />
      <article className="product">
        <img src={`/images/${id}.svg`} alt="" width={480} height={360} />
        <div>
          <h1>{product.name}</h1>
          <p className="price">{formatPrice(product.priceInCents)}</p>
          <p>{product.description}</p>
          <AddToCart productId={product.id} />
        </div>
      </article>
    </Document>
  );
}
