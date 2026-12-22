import { createFileRoute } from "@tanstack/react-router";
import { ClientPortal } from "@tancrm/react";
import "@tancrm/react/styles.css";
export const Route = createFileRoute("/client-portal")({
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: Page,
});
function Page() {
  return (
    <main>
      <ClientPortal endpoint="/api/client-portal" />
    </main>
  );
}
