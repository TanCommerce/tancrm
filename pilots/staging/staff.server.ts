import { createHash, timingSafeEqual } from "node:crypto";

type Staff = { id: string; site: string; grant: "read" | "write"; sha256: string };

export function stagingStaff(config: string) {
  const records: Staff[] = JSON.parse(config);
  if (
    !Array.isArray(records) ||
    !records.length ||
    records.some(
      (staff) =>
        !staff ||
        typeof staff.id !== "string" ||
        !/^[a-z0-9-]+$/.test(staff.id) ||
        typeof staff.site !== "string" ||
        !/^[a-z0-9-]+$/.test(staff.site) ||
        !["read", "write"].includes(staff.grant) ||
        typeof staff.sha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(staff.sha256),
    ) ||
    new Set(records.map(({ id }) => id)).size !== records.length
  ) {
    throw new Error("Invalid staging staff configuration.");
  }
  const staffById = new Map(records.map((staff) => [staff.id, staff]));

  function authenticate(request: Request) {
    const header = request.headers.get("authorization");
    if (!header?.startsWith("Basic ") || header.length > 512) return null;
    const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
    const separator = decoded.indexOf(":");
    if (separator < 1) return null;
    const staff = staffById.get(decoded.slice(0, separator));
    const token = decoded.slice(separator + 1);
    if (!staff || !/^[0-9a-f]{64}$/.test(token)) return null;
    const digest = createHash("sha256").update(token).digest();
    return timingSafeEqual(digest, Buffer.from(staff.sha256, "hex")) ? staff : null;
  }

  return {
    authenticate,
    site: (id: string) => staffById.get(id)?.site,
    allows(id: string, action: string) {
      const staff = staffById.get(id);
      return !!staff && (action === "read" || (action === "write" && staff.grant === "write"));
    },
  };
}
