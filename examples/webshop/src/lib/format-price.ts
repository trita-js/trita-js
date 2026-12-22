const euros = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "EUR",
});

export const formatPrice = (cents: number): string =>
  euros.format(cents / 100);
