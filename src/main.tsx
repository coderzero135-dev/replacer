import React from "react";
import ReactDOM from "react-dom/client";
import { MotionConfig } from "motion/react";
import { App } from "./App";
import "./styles/tokens.css";

const rootEl = document.getElementById("root");
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <MotionConfig reducedMotion="user">
        <App />
      </MotionConfig>
    </React.StrictMode>
  );
}
