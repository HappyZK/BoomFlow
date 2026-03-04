import React from "react";
import { createRoot } from "react-dom/client";

import { StyleProvider } from "@/components/style-provider";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import App from "./App";
import "./index.css";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element #root not found.");
}

createRoot(rootElement).render(
  <React.StrictMode>
    <ThemeProvider
      attribute="class"
      defaultTheme="light"
      enableSystem
      storageKey="theme"
    >
      <StyleProvider>
        <App />
        <Toaster position="top-center" />
      </StyleProvider>
    </ThemeProvider>
  </React.StrictMode>
);
