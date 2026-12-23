import { CustomFieldSettings } from "@tancrm/react";
import "@tancrm/react/styles.css";
import "./staff.css";
import { createFileRoute } from "@tanstack/react-router";
import { AdminShell } from "@tanstack/cms-ui-react/primitives";
import { useCmsAuth } from "@tanstack/cms-ui-react";
export const Route = createFileRoute("/staff/custom-fields")({
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: CustomFieldsRoute,
});
function CustomFieldsRoute() {
  const session = useCmsAuth();
  return (
    <AdminShell>
      <CustomFieldSettings key={session.user?.id} />
    </AdminShell>
  );
}
