// Demo identities are only authorized in the local development server.
export function demoGrant(development: boolean, userId: string, action: string): boolean {
  return (
    development &&
    (userId === "admin-1" || userId === "editor-1") &&
    (action === "read" || action === "write")
  );
}
