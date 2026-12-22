"use client";

import { useState } from "react";

export default function LikeButton() {
  const [likes, setLikes] = useState(0);
  return (
    <button onClick={() => setLikes((likes) => likes + 1)}>
      Nice ({likes})
    </button>
  );
}
