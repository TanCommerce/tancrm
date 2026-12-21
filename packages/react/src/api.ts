import { z } from "zod";

export const contact = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  status: z.enum(["lead", "customer"]),
  revision: z.int().positive(),
});
export type Contact = z.infer<typeof contact>;
export const results = z.object({ items: z.array(contact).max(25), hasMore: z.boolean() });
export const access = z.object({ canWrite: z.boolean() });

export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly reason?: string,
  ) {
    super("Contact request failed");
  }
}

// Check denial on every response, even if the UI has moved on to another request.
export async function post<T>(
  operation: string,
  input: object,
  schema: z.ZodType<T>,
  deny: () => void,
) {
  const response = await fetch("/api/cms/v1/ops/tancrm" + operation, {
    method: "POST",
    credentials: "same-origin",
    mode: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(20000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (response.status === 401 || response.status === 403) deny();
  if (response.status === 409) {
    const body: unknown = await response.json();
    const conflict = z
      .object({
        error: z.object({ code: z.literal("CONFLICT"), details: z.object({ reason: z.string() }) }),
      })
      .safeParse(body);
    throw new RequestError(409, conflict.data?.error.details.reason);
  }
  if (!response.ok) throw new RequestError(response.status);
  const body: unknown = await response.json();
  return z.object({ result: schema }).parse(body).result;
}
