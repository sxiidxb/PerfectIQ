import { createRoot } from "react-dom/client";
import App from "../../../src/App";
import { StudioProvider } from "../../../src/lib/studio";
import "../../../src/styles.css";
import "../../../src/control-room.css";

function mount() {
  createRoot(document.getElementById("root")!).render(
    <StudioProvider>
      <App />
    </StudioProvider>
  );
}

try {
  chrome.storage.local.get(["lastChannel", "myChannel"], (items) => {
    const last = items.lastChannel;
    if (last && !localStorage.getItem("perfectiq.channel")) {
      localStorage.setItem("perfectiq.channel", String(last));
    }
    const mine = String(items.myChannel ?? "").trim();
    if (mine) localStorage.setItem("perfectiq.mychannel", mine);
    mount();
  });
} catch {
  mount();
}
