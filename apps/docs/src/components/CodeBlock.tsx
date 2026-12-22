import type { ComponentProps } from "react";
import CopyButton from "@/components/CopyButton";

/** A block of code from MDX (its <pre>), with a button that copies it. */
export default function CodeBlock(props: ComponentProps<"pre">) {
  return (
    <div className="group/code relative">
      <pre {...props} />
      <CopyButton />
    </div>
  );
}
