import { CmsError, getCmsConfig } from "@tanstack/cms-core";
import { exportContent } from "@tanstack/cms-core/server";

/** Export an explicit set of public host collections without CRM or workflow data. */
export async function exportPublicCmsContent(collections: Array<string>) {
  const configured = getCmsConfig().collections;
  if (
    collections.some(
      (name) => !configured[name] || configured[name].system || name.startsWith("tancrm_"),
    )
  ) {
    throw new CmsError("Only public host collections may be exported.", "FORBIDDEN");
  }
  return exportContent({ collections, media: false, revisions: false, workflow: false });
}
