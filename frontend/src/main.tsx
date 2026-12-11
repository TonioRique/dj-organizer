import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/hanken-grotesk/wght.css";
import "@fontsource/syne/600.css";
import "@fontsource/syne/700.css";
import "@fontsource/syne/800.css";
import "./styles/app.css";
import { httpApi } from "./api/http";
import { App } from "./App";
import { createDemoApi } from "./demo/api";
import { DemoFooter } from "./demo/Footer";
import { LanguageProvider } from "./i18n/I18n";

const demo = import.meta.env.MODE === "demo";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LanguageProvider>
      <App api={demo ? createDemoApi() : httpApi} footer={demo ? <DemoFooter /> : undefined} />
    </LanguageProvider>
  </StrictMode>,
);
