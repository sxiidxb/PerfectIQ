import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { StudioProvider } from "./lib/studio";
import { AuthProvider } from "./lib/auth-context";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider>
      <StudioProvider>
        <App />
      </StudioProvider>
    </AuthProvider>
  </StrictMode>
);
