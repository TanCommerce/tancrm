import { z } from "zod";
import { contactMailInput } from "./contact-mail-model.ts";

const events = {
  "contact-message": {
    fields: ["contact.name", "message.content"],
    subject: "Message for {{contact.name}}",
    body: "Hello {{contact.name}},\n\n{{message.content}}",
  },
  "task-reminder": {
    fields: ["contact.name", "task.title", "task.startsAt"],
    subject: "Reminder for {{task.title}}",
    body: "Hello {{contact.name}},\n\n{{task.title}} is scheduled for {{task.startsAt}}.",
  },
  "quote-sent": {
    fields: ["contact.name", "quote.number"],
    subject: "Quote {{quote.number}}",
    body: "Hello {{contact.name}},\n\nYour quote {{quote.number}} is ready.",
  },
  "quote-accepted": {
    fields: ["contact.name", "quote.number"],
    subject: "Quote {{quote.number}} accepted",
    body: "Hello {{contact.name}},\n\nQuote {{quote.number}} has been accepted.",
  },
  "invoice-sent": {
    fields: ["contact.name", "invoice.number"],
    subject: "Invoice {{invoice.number}}",
    body: "Hello {{contact.name}},\n\nYour invoice {{invoice.number}} is ready.",
  },
  "statement-sent": {
    fields: ["contact.name", "statement.reference"],
    subject: "Statement {{statement.reference}}",
    body: "Hello {{contact.name}},\n\nYour statement {{statement.reference}} is ready.",
  },
  "portal-invitation": {
    fields: ["contact.name", "portal.link"],
    subject: "Your client portal invitation",
    body: "Hello {{contact.name}},\n\nOpen your invitation at {{portal.link}}.",
  },
  "portal-password-reset": {
    fields: ["contact.name", "portal.link"],
    subject: "Your client portal password reset",
    body: "Hello {{contact.name}},\n\nReset your password at {{portal.link}}.",
  },
} as const;
export const mailEventSchema = z.enum([
  "contact-message",
  "task-reminder",
  "quote-sent",
  "quote-accepted",
  "invoice-sent",
  "statement-sent",
  "portal-invitation",
  "portal-password-reset",
]);
export type MailEvent = z.output<typeof mailEventSchema>;
export function eventMailFields(event: MailEvent): ReadonlyArray<string> {
  return [...events[mailEventSchema.parse(event)].fields];
}
export const eventTemplateSchema = z.strictObject({
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(32_768),
});
export function defaultEventMailTemplate(event: MailEvent) {
  const { subject, body } = events[mailEventSchema.parse(event)];
  return { subject, body };
}
function substitute(
  template: string,
  fields: ReadonlyArray<string>,
  context?: Record<string, string>,
) {
  const result = template.replaceAll(/\{\{([a-z][a-z0-9.]*)\}\}/g, (_match, field: string) => {
    if (!fields.includes(field)) {
      throw new Error("Placeholder is unavailable for this event.");
    }
    if (!context) {
      return "value";
    }
    const value = context[field];
    if (
      typeof value !== "string" ||
      !value.length ||
      value.includes("{{") ||
      value.includes("}}")
    ) {
      throw new Error("A required placeholder value is unavailable.");
    }
    return value;
  });
  if (result.includes("{{") || result.includes("}}")) {
    throw new Error("Malformed placeholder.");
  }
  return result;
}
export function validateEventMailTemplate(event: MailEvent, input: unknown) {
  const type = mailEventSchema.parse(event);
  const template = eventTemplateSchema.parse(input);
  if (
    type === "contact-message" &&
    (!template.body.includes("{{message.content}}") ||
      template.subject.includes("{{message.content}}"))
  ) {
    throw new Error("Contact message content belongs in the body.");
  }
  const fields: ReadonlyArray<string> = events[type].fields;
  contactMailInput.pick({ subject: true, body: true }).parse({
    subject: substitute(template.subject, fields),
    body: substitute(template.body, fields),
  });
  return template;
}
export function renderEventMail(event: MailEvent, input: unknown, values: Record<string, string>) {
  const type = mailEventSchema.parse(event);
  const template = validateEventMailTemplate(type, input);
  const fields: ReadonlyArray<string> = events[type].fields;
  for (const [field, value] of Object.entries(values)) {
    if (!fields.includes(field) || typeof value !== "string") {
      throw new Error("Unexpected event context.");
    }
  }
  return contactMailInput.pick({ subject: true, body: true }).parse({
    subject: substitute(template.subject, fields, values),
    body: substitute(template.body, fields, values),
  });
}
