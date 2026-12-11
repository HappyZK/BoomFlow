import React from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";

import "@/i18n";
import { StyleProvider } from "@/components/style-provider";
import { ThemeProvider } from "@/components/theme-provider";
import { GlobalTooltipBridge } from "@/components/ui/global-tooltip-bridge";
import { Toaster } from "@/components/ui/sonner";
import App from "./App";
import "./index.css";

document.addEventListener("contextmenu", (e) => e.preventDefault());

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
      disableTransitionOnChange
      storageKey="theme"
    >
      <StyleProvider>
        <HashRouter>
          <App />
        </HashRouter>
        <Toaster
          position="top-center"
          closeButton
          offset={{ top: 68 }}
          mobileOffset={{ top: 68, left: 16, right: 16 }}
        />
        <GlobalTooltipBridge />
      </StyleProvider>
    </ThemeProvider>
  </React.StrictMode>
);
