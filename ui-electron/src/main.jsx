import React from "react";
import { createRoot } from "react-dom/client";

import { ThemeProvider } from "@/components/theme-provider";
import App from "./App.jsx";
import "./index.css";

createRoot(document.getElementById("app")).render(
  <React.StrictMode>
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      storageKey="theme"
    >
      <App />
    </ThemeProvider>
  </React.StrictMode>
);
