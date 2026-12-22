import type { ReactNode } from "react";
import { formatPrice } from "@/lib/format-price";
import type { Product } from "@/lib/products";

export default function ProductList({
  products,
  renderForm,
}: {
  products: Product[];
  renderForm: (product: Product) => ReactNode;
}) {
  return (
    <ul className="product-list">
      {products.map((product) => (
        <li key={product.id}>
          <a href={`/products/${product.id}`}>
            <img
              src={`/images/${product.id}.svg`}
              alt=""
              width={240}
              height={180}
            />
            <span>{product.name}</span>
            <span className="price">{formatPrice(product.priceInCents)}</span>
          </a>
          {renderForm(product)}
        </li>
      ))}
    </ul>
  );
}
