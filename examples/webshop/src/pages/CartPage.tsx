import { Suspense } from "react";
import { reportCachePrivate } from "trita-js/server";
import Document from "@/components/Document";
import ProductList from "@/components/ProductList";
import { getCartLines, type CartLine } from "@/lib/cart";
import { changeQuantity } from "@/lib/cart.functions";
import { formatPrice } from "@/lib/format-price";
import { getRecommendations } from "@/lib/products";

function CartRow({ product, quantity }: CartLine) {
  return (
    <li>
      <img
        src={`/images/${product.id}.svg`}
        alt=""
        width={96}
        height={72}
      />
      <a href={`/products/${product.id}`}>{product.name}</a>
      <form action={changeQuantity} className="quantity">
        <input type="hidden" name="productId" value={product.id} />
        <button
          name="quantity"
          value={quantity - 1}
          aria-label={`One ${product.name} less`}
        >
          −
        </button>
        <span>{quantity}</span>
        <button
          name="quantity"
          value={quantity + 1}
          disabled={quantity >= product.stock}
          aria-label={`One ${product.name} more`}
        >
          +
        </button>
      </form>
      <span className="price">
        {formatPrice(product.priceInCents * quantity)}
      </span>
    </li>
  );
}

/** None of these is in the cart yet, so adding one makes its quantity 1. */
async function Recommendations({ excludedIds }: { excludedIds: string[] }) {
  return (
    <ProductList
      products={await getRecommendations(excludedIds)}
      renderForm={({ id, name }) => (
        <form action={changeQuantity}>
          <input type="hidden" name="productId" value={id} />
          <input type="hidden" name="quantity" value={1} />
          <button aria-label={`Add ${name} to cart`}>Add to cart</button>
        </form>
      )}
    />
  );
}

export default async function CartPage() {
  reportCachePrivate();
  const lines = await getCartLines();
  const totalInCents = lines.reduce(
    (total, { product, quantity }) => total + product.priceInCents * quantity,
    0,
  );
  return (
    <Document>
      <title>Your cart · Waymark</title>
      <h1>Your cart</h1>
      {lines.length === 0 ? (
        <p>
          It is empty. <a href="/">Find something for the trail</a>
        </p>
      ) : (
        <>
          <ul className="cart">
            {lines.map((line) => (
              <CartRow key={line.product.id} {...line} />
            ))}
          </ul>
          <p className="total">
            Total <strong>{formatPrice(totalInCents)}</strong>
          </p>
        </>
      )}
      <section className="recommendations">
        <h2>You may also need</h2>
        <Suspense fallback={<p>Looking on the shelves…</p>}>
          <Recommendations
            excludedIds={lines.map(({ product }) => product.id)}
          />
        </Suspense>
      </section>
    </Document>
  );
}
