import { renderToString } from "react-dom/server";
import { expect, it } from "vite-plus/test";
import { Site } from "../src/site.tsx";

it("renders navigable documentation and the local creator instructions", () => {
  const html = renderToString(<Site />);
  for (const id of [
    "getting-started",
    "contacts",
    "companies",
    "security",
    "integrations",
    "starter",
  ]) {
    expect(html).toContain('id="' + id + '"');
    expect(html).toContain('href="#' + id + '"');
  }
  expect(html).toContain("packages/create/dist/index.mjs");
  expect(html).toContain("Production denies CRM access");
});
