import { ContactDirectory } from "@tancrm/react";
import "@tancrm/react/styles.css";
import "./staff.css";
import { createFileRoute } from "@tanstack/react-router";
import { AdminShell } from "@tanstack/cms-ui-react/primitives";
import { useCmsAuth } from "@tanstack/cms-ui-react";

export const Route = createFileRoute("/staff/contacts")({
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: ContactsRoute,
});
function ContactsRoute() {
  const session = useCmsAuth();
  return (
    <AdminShell>
      <ContactDirectory key={session.user?.id} />
    </AdminShell>
  );
}
