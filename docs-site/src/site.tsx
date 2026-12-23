import { useRef, useState } from "react";

const commands = [
  "pnpm --filter @tancrm/create build",
  "node packages/create/dist/index.mjs ./my-crm",
  "cd my-crm",
  "node scripts/prepare-cms.mjs",
  "pnpm install",
  "pnpm dev",
].join("\n");

const sections = [
  {
    id: "getting-started",
    title: "Getting started",
    description: "Scaffold a local staff workspace.",
  },
  { id: "contacts", title: "Contacts", description: "Manage private customer records." },
  { id: "companies", title: "Companies", description: "Organize company relationships." },
  {
    id: "security",
    title: "Access and security",
    description: "Connect your host identity and grants.",
  },
  { id: "integrations", title: "Integrations", description: "Configure trusted source adapters." },
];

function CodeBlock({ code }: { code: string }) {
  const [status, setStatus] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setStatus("Copied");
    } catch {
      setStatus("Copy unavailable");
    }
  }
  return (
    <div className="code-block">
      <button type="button" onClick={() => void copy()}>
        {status || "Copy"}
      </button>
      <pre>
        <code>{code}</code>
      </pre>
      <span className="sr-only" role="status">
        {status}
      </span>
    </div>
  );
}

function Preview() {
  return (
    <figure className="preview">
      <div className="window-bar">
        <i />
        <i />
        <i />
        <span>Staff workspace</span>
      </div>
      <div className="preview-body">
        <div className="preview-sidebar">
          <b>TanCRM</b>
          <span className="selected">Contacts</span>
          <span>Companies</span>
          <span>CRM fields</span>
        </div>
        <div className="preview-content">
          <div className="preview-heading">
            <strong>Contacts</strong>
            <span>+ Add contact</span>
          </div>
          <div className="preview-search">Search contacts</div>
          <div className="preview-row labels">
            <span>Name</span>
            <span>Status</span>
          </div>
          <div className="preview-row">
            <span>Sam Example</span>
            <small>Lead</small>
          </div>
          <div className="preview-row">
            <span>Jamie Sample</span>
            <small>Customer</small>
          </div>
          <div className="preview-row">
            <span>Alex Demo</span>
            <small>Lead</small>
          </div>
        </div>
      </div>
      <figcaption>Illustrative staff workspace</figcaption>
    </figure>
  );
}

function ContactScreenshot() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <figure>
      <a
        href="/screenshots/contacts.png"
        aria-label="Open the full contact directory screenshot"
        onClick={(event) => {
          if (
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            !dialog.current?.showModal
          ) {
            return;
          }
          event.preventDefault();
          dialog.current.showModal();
        }}
      >
        <img
          src="/screenshots/contacts.png"
          width="1280"
          height="800"
          alt="TanStack CMS contact directory with three synthetic contacts and status filters"
          loading="lazy"
        />
      </a>
      <figcaption>Local starter with synthetic demo contacts.</figcaption>
      <dialog
        ref={dialog}
        aria-label="Contact directory screenshot"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            dialog.current?.close();
          }
        }}
      >
        <button type="button" onClick={() => dialog.current?.close()}>
          Close screenshot
        </button>
        <img src="/screenshots/contacts.png" alt="Full contact directory screenshot" />
      </dialog>
    </figure>
  );
}

export function Site() {
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="header">
        <div className="wrap nav">
          <a className="brand" href="#top">
            <img src="/brand-mark.svg" alt="" width="38" height="38" /> TanCRM
          </a>
          <nav aria-label="Primary">
            <a href="#documentation">Documentation</a>
            <a href="#starter">Starter</a>
            <a href="#contribute">Contribute</a>
          </nav>
        </div>
      </header>
      <main id="main">
        <section className="hero wrap" id="top">
          <div>
            <p className="eyebrow">A TANSTACK CMS CRM PLUGIN</p>
            <h1>
              Customer workflows for <em>TanStack CMS.</em>
            </h1>
            <p className="lede">
              Manage private contacts, companies and staff workflows in your CMS. Start locally with
              a ready-to-configure workspace.
            </p>
            <div className="actions">
              <a className="primary" href="#getting-started">
                Read the documentation <span aria-hidden="true">→</span>
              </a>
              <a className="text-link" href="#starter">
                Explore the starter ↗
              </a>
            </div>
            <p className="status">
              <span /> Native CRM · Optional staff interface
            </p>
          </div>
          <Preview />
        </section>
        <section className="quick wrap" aria-label="Documentation sections">
          {sections.slice(0, 4).map((section, i) => (
            <a className="quick-card" href={"#" + section.id} key={section.id}>
              <b>0{i + 1}</b>
              <div>
                <strong>{section.title}</strong>
                <p>{section.description}</p>
              </div>
              <span aria-hidden="true">↗</span>
            </a>
          ))}
        </section>
        <section className="docs wrap" id="documentation">
          <div className="section-heading">
            <p className="eyebrow">DOCUMENTATION</p>
            <h2>Build with TanCRM</h2>
          </div>
          <div className="docs-grid">
            <aside>
              <nav aria-label="Documentation">
                {sections.map((s) => (
                  <a href={"#" + s.id} key={s.id}>
                    {s.title}
                  </a>
                ))}
              </nav>
            </aside>
            <div className="articles">
              <article id="getting-started">
                <h3>Getting started</h3>
                <p>
                  The creator is available in the repository workspace. Build it from a checkout,
                  then prepare the pinned CMS in the generated project.
                </p>
                <CodeBlock code={commands} />
                <p>
                  Git, tar, Node.js and pnpm are required. CMS preparation builds the pinned GitHub
                  revision. The creator currently remains private to the workspace. Its planned
                  public command is <code>npm create @tancrm@latest my-crm</code>.
                </p>
              </article>
              <article id="contacts">
                <h3>Contacts</h3>
                <p>
                  Register the definition and server runtime in your host. Grant read and write
                  access using the current authenticated staff identity.
                </p>
                <CodeBlock
                  code={
                    'import { tancrmDefinition } from "tancrm/definition";\nimport { tancrm } from "tancrm";\n\nconst plugin = tancrm({\n  authorize: ({ userId, action }) => checkStaffGrant(userId, action),\n  resolveSiteId: ({ userId, request }) => resolveStaffSite(userId, request),\n});'
                  }
                />
                <p>
                  The host supplies the two grant functions. See the{" "}
                  <a href="https://github.com/TanCommerce/tancrm#integrate-with-a-host">
                    host integration guide
                  </a>{" "}
                  for CMS registration and operations.
                </p>
              </article>
              <article id="companies">
                <h3>Companies</h3>
                <p>
                  The optional React package provides staff screens for contacts and companies.
                  Mount them inside authenticated CMS admin routes and include the stylesheet.
                </p>
                <CodeBlock
                  code={
                    'import { CompanyDirectory } from "@tancrm/react";\nimport "@tancrm/react/styles.css";\n\nexport function CompaniesPage() {\n  return <CompanyDirectory />;\n}'
                  }
                />
              </article>
              <article id="security">
                <h3>Access and security</h3>
                <p>
                  Resolve site membership and permissions on the server for every request. Contact
                  writes require both read and write grants. Email matches never grant portal access
                  or marketing consent.
                </p>
                <p>
                  The starter uses mock authentication on loopback in development. Production denies
                  CRM access until you configure a real host identity adapter and PostgreSQL
                  storage.
                </p>
              </article>
              <article id="integrations">
                <h3>Integrations</h3>
                <p>
                  Use the server-only entry for verified incoming sources. Authenticate the original
                  request, provide a stable subject and item key, and check source state on each
                  write.
                </p>
                <p>
                  <a href="https://github.com/TanCommerce/tancrm#receive-activity-from-a-configured-source">
                    Read the source adapter guide ↗
                  </a>
                </p>
              </article>
            </div>
          </div>
        </section>
        <section className="starter-section wrap" id="starter">
          <div>
            <p className="eyebrow">LOCAL STARTER</p>
            <h2>Explore the staff workspace</h2>
            <p>
              The starter includes contact and company directories, CRM field settings and a local
              CMS. Review its development authentication and deployment guidance before hosting.
            </p>
            <a
              className="primary"
              href="https://github.com/TanCommerce/tancrm/tree/main/packages/starter"
            >
              View starter source ↗
            </a>
          </div>
          <div className="starter-note">
            <strong>Included</strong>
            <ul>
              <li>TanStack Start and CMS</li>
              <li>Private staff screens</li>
              <li>Local PGlite storage</li>
              <li>Standalone project generator</li>
            </ul>
          </div>
        </section>
        <section className="screenshots wrap" aria-labelledby="screenshots-title">
          <p className="eyebrow">STARTER SCREENSHOT</p>
          <h2 id="screenshots-title">Contacts in the CMS</h2>
          <ContactScreenshot />
        </section>
        <section className="contribute wrap" id="contribute">
          <p className="eyebrow">CONTRIBUTE</p>
          <h2>Help shape TanCRM</h2>
          <p>
            Explore the code, report issues or contribute a focused change. TanCRM is an independent
            project in the TanStack ecosystem.
          </p>
          <a className="primary" href="https://github.com/TanCommerce/tancrm">
            Visit the repository ↗
          </a>
        </section>
      </main>
      <footer>
        <div className="wrap">
          <strong>TanCRM</strong>
          <span>Independent CRM for TanStack CMS.</span>
          <a href="https://github.com/TanStack/cms">Explore TanStack CMS ↗</a>
        </div>
      </footer>
    </>
  );
}
