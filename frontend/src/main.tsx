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
import { createWebApi } from "./web/api";

const demo = import.meta.env.MODE === "demo";
// The website: the browser reads the person's own folder, with no program behind it.
const web = import.meta.env.MODE === "web";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LanguageProvider>
      <App
        api={web ? createWebApi() : demo ? createDemoApi() : httpApi}
        footer={demo ? <DemoFooter /> : undefined}
      />
    </LanguageProvider>
  </StrictMode>,
);
