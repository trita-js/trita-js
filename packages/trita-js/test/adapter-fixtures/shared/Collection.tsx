"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

const RegisteredItems = createContext<string[]>([]);

function RegisteredList({ items }: { items: string[] }) {
  return (
    <ul>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

/** Builds its list from its children, as the collections of some component libraries do: they register themselves first. */
export function Collection({ children }: { children: ReactNode }) {
  const [items] = useState<string[]>(() => []);
  return (
    <>
      <template>
        <RegisteredItems value={items}>{children}</RegisteredItems>
      </template>
      <RegisteredList items={items} />
    </>
  );
}

export function CollectionItem({ text }: { text: string }) {
  const items = useContext(RegisteredItems);
  if (!items.includes(text)) items.push(text);
  return null;
}
