import { createFileRoute } from "@tanstack/react-router";
import "./welcome.css";

export const Route = createFileRoute("/")({ component: Welcome });

function Welcome() {
  return (
    <main className="welcome">
      <p className="label">TanCRM starter</p>
      <h1>Your customer workspace</h1>
      <p>Explore the local staff directory and manage private CRM records.</p>
      <nav aria-label="Staff workspace">
        <a href="/staff/contacts">Contacts</a>
        <a href="/staff/companies">Companies</a>
        <a href="/staff/custom-fields">CRM fields</a>
      </nav>
      <p className="hint">
        Local development uses demo staff authentication. Configure a real host identity provider
        before deployment.
      </p>
    </main>
  );
}
