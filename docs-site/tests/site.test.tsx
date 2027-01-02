import { renderToString } from "react-dom/server";
import { expect, it } from "vite-plus/test";
import { Site } from "../src/site.tsx";

it("renders navigable documentation and the npm creator instructions", () => {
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
  expect(html).toContain("npm create @tancrm@0.1.1 my-crm");
  expect(html).toContain("Production denies CRM access");
});
