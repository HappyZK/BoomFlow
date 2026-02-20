import { cn } from "@/lib/utils";

function Kbd({ className, ...props }) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "bg-muted text-muted-foreground inline-flex h-5 min-w-5 items-center justify-center rounded border px-1.5 text-[11px] font-medium",
        className
      )}
      {...props}
    />
  );
}

export { Kbd };
