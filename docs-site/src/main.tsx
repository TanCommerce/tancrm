import { createRoot, hydrateRoot } from "react-dom/client";
import { Site } from "./site.tsx";
import "./style.css";

const root = document.getElementById("root");
if (root) {
  if (root.childElementCount) {
    hydrateRoot(root, <Site />);
  } else {
    createRoot(root).render(<Site />);
  }
}
