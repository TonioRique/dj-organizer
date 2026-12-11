import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/archivo/wdth.css";
import "./styles/app.css";
import { httpApi } from "./api/http";
import { App } from "./App";
import { createDemoApi, resetDemo } from "./demo/api";

const demo = import.meta.env.MODE === "demo";

const demoFooter = (
  <p>
    Demo with fictional tracks. Changes stay in this browser.{" "}
    <button
      type="button"
      className="link-button"
      onClick={() => {
        resetDemo();
        window.location.reload();
      }}
    >
      Restore the demo library
    </button>
  </p>
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App api={demo ? createDemoApi() : httpApi} footer={demo ? demoFooter : undefined} />
  </StrictMode>,
);
