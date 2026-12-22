import { createFileRoute } from "@tanstack/react-router";
import { LeadForm } from "@tancrm/react";
import "@tancrm/react/styles.css";
export const Route = createFileRoute("/lead-form/$formId")({ component: Page });
function Page() {
  const { formId } = Route.useParams();
  return (
    <main>
      <LeadForm key={formId} endpoint={"/api/lead-forms/" + encodeURIComponent(formId)} />
    </main>
  );
}
