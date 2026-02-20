import * as React from "react";

import { cn } from "@/lib/utils";

function InputGroup({ className, ...props }) {
  return (
    <div
      data-slot="input-group"
      className={cn(
        "border-input dark:bg-input/30 flex h-9 w-full items-center rounded-md border bg-transparent shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-ring/50 focus-within:ring-[3px] has-[:disabled]:pointer-events-none has-[:disabled]:opacity-50",
        className
      )}
      {...props}
    />
  );
}

function InputGroupAddon({ className, align = "inline-start", ...props }) {
  return (
    <div
      data-slot="input-group-addon"
      data-align={align}
      className={cn(
        "text-muted-foreground flex h-full items-center px-3",
        align === "inline-end" ? "ml-auto" : "",
        className
      )}
      {...props}
    />
  );
}

const InputGroupInput = React.forwardRef(function InputGroupInput(
  { className, type = "text", ...props },
  ref
) {
  return (
    <input
      ref={ref}
      type={type}
      data-slot="input-group-input"
      className={cn(
        "placeholder:text-muted-foreground flex h-full min-w-0 flex-1 bg-transparent px-3 py-1 text-base outline-none md:text-sm",
        className
      )}
      {...props}
    />
  );
});

export { InputGroup, InputGroupAddon, InputGroupInput };
