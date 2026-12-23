import { CompanyDirectory } from "@tancrm/react";
import "@tancrm/react/styles.css";
import "./staff.css";
import { createFileRoute } from "@tanstack/react-router";
import { AdminShell } from "@tanstack/cms-ui-react/primitives";
import { useCmsAuth } from "@tanstack/cms-ui-react";

export const Route = createFileRoute("/staff/companies")({
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: CompaniesRoute,
});

function CompaniesRoute() {
  const session = useCmsAuth();
  return (
    <AdminShell>
      <CompanyDirectory key={session.user?.id} />
    </AdminShell>
  );
}
