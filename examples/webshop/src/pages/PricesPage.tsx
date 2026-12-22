import { reportCachePrivate } from "trita-js/server";
import Document from "@/components/Document";
import PriceForm from "@/components/PriceForm";
import { getProducts } from "@/lib/products";

export default async function PricesPage() {
  reportCachePrivate();
  const products = await getProducts(null);
  return (
    <Document>
      <title>Prices · Waymark</title>
      <h1>Prices</h1>
      <p>A new price is in the shop right away, although the shop is cached.</p>
      <ul className="prices">
        {products.map(({ id, name, priceInCents }) => (
          <li key={id}>
            <PriceForm
              productId={id}
              productName={name}
              price={(priceInCents / 100).toFixed(2)}
            />
          </li>
        ))}
      </ul>
    </Document>
  );
}
