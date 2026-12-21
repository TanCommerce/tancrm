import { createFileRoute } from "@tanstack/react-router";
import { getPublicDocument } from "@tanstack/cms-api/start";
export const Route = createFileRoute("/")({
  loader: async () =>
    (await getPublicDocument({ data: { preferred: ["article"], slugOrId: "welcome" } }))?.doc.title,
  component: Article,
});
function Article() {
  const title = Route.useLoaderData();
  return (
    <article>
      <h1>{typeof title === "string" ? title : "Article unavailable"}</h1>
    </article>
  );
}
