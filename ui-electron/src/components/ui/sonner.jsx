import { useTheme } from "@/components/theme-provider";
import { Toaster as Sonner } from "sonner";

function Toaster(props) {
  const { resolvedTheme } = useTheme();

  return (
    <Sonner
      theme={resolvedTheme === "dark" ? "dark" : "light"}
      position="top-center"
      richColors
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:border-border group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-muted-foreground",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
          info: "group-[.toaster]:border-blue-500/40 group-[.toaster]:bg-blue-500/10 group-[.toaster]:text-blue-700 dark:group-[.toaster]:text-blue-300",
          success:
            "group-[.toaster]:border-emerald-500/40 group-[.toaster]:bg-emerald-500/10 group-[.toaster]:text-emerald-700 dark:group-[.toaster]:text-emerald-300",
          warning:
            "group-[.toaster]:border-amber-500/40 group-[.toaster]:bg-amber-500/10 group-[.toaster]:text-amber-700 dark:group-[.toaster]:text-amber-300",
          error:
            "group-[.toaster]:border-rose-500/40 group-[.toaster]:bg-rose-500/10 group-[.toaster]:text-rose-700 dark:group-[.toaster]:text-rose-300"
        }
      }}
      {...props}
    />
  );
}

export { Toaster };
