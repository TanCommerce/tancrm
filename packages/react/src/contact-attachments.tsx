import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post, RequestError } from "./api.ts";

const maxBytes = 2 * 1024 * 1024;
const types = ["application/pdf", "image/png", "image/jpeg", "text/plain"] as const;
const file = z.object({
  id: z.uuid(),
  contactId: z.uuid(),
  filename: z.string(),
  contentType: z.enum(types),
  size: z.int().positive(),
  checksum: z.string(),
  actor: z.string(),
  createdAt: z.string(),
});
const page = z.object({ items: z.array(file), hasMore: z.boolean() });
const download = file.extend({ data: z.string() });
type Upload = {
  contactId: string;
  uploadKey: string;
  filename: string;
  contentType: (typeof types)[number];
  data: string;
};
const byExtension: Record<string, (typeof types)[number]> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  txt: "text/plain",
};
function readFile(input: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result.split(",")[1] : undefined;
      if (result) {
        resolve(result);
      } else {
        reject(new Error("Could not read file."));
      }
    };
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(input);
  });
}

export function ContactAttachments({
  contactId,
  canWrite,
  onDenied,
}: {
  contactId: string;
  canWrite: boolean;
  onDenied: () => void;
}) {
  const [items, setItems] = useState<Array<z.infer<typeof file>>>([]);
  const [hasMore, setHasMore] = useState(false);
  const [selected, setSelected] = useState<File>();
  const [pending, setPending] = useState<Upload>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setItems([]);
    setError("");
    post("ListContactAttachments", { contactId, offset: 0, limit: 25 }, page, onDenied)
      .then((result) => {
        if (active) {
          setItems(result.items);
          setHasMore(result.hasMore);
        }
      })
      .catch(() => {
        if (active) {
          setError("Could not load attachments.");
        }
      });
    return () => {
      active = false;
    };
  }, [contactId, reload, onDenied]);

  async function upload(input: Upload) {
    if (busy) {
      return;
    }
    setBusy(true);
    setPending(input);
    setError("");
    try {
      await post("UploadContactAttachment", input, file, onDenied);
      setPending(undefined);
      setSelected(undefined);
      setReload((n) => n + 1);
    } catch (error_) {
      if (error_ instanceof RequestError && (error_.status === 401 || error_.status === 403)) {
        return;
      }
      if (error_ instanceof RequestError && error_.status < 500) {
        setPending(undefined);
        setError("Upload rejected. Check the file type and size.");
      } else {
        setError("Upload result is uncertain. Retry the same upload safely.");
      }
    } finally {
      setBusy(false);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!selected || busy || pending) {
      return;
    }
    const contentType = byExtension[selected.name.split(".").at(-1)?.toLowerCase() ?? ""];
    if (!contentType || !selected.size || selected.size > maxBytes) {
      setError("Choose a PDF, PNG, JPEG or text file up to 2 MiB.");
      return;
    }
    try {
      const data = await readFile(selected);
      await upload({
        contactId,
        uploadKey: crypto.randomUUID(),
        filename: selected.name,
        contentType,
        data,
      });
    } catch {
      setError("Could not read the file.");
    }
  }
  async function fetchFile(id: string) {
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await post("GetContactAttachment", { contactId, id }, download, onDenied);
      const binary = atob(result.data);
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = result.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error_) {
      if (!(error_ instanceof RequestError && (error_.status === 401 || error_.status === 403))) {
        setError("Download failed. Reload attachments and try again.");
      }
    } finally {
      setBusy(false);
    }
  }
  async function more() {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const result = await post(
        "ListContactAttachments",
        { contactId, offset: items.length, limit: 25 },
        page,
        onDenied,
      );
      setItems((old) => [...old, ...result.items]);
      setHasMore(result.hasMore);
    } catch {
      setError("Could not load more attachments.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Contact attachments">
      <h3>Contact attachments</h3>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            {item.filename} · {item.size} bytes
            {item.contactId !== contactId ? " · Merged contact " + item.contactId : ""}{" "}
            <button type="button" disabled={busy} onClick={() => void fetchFile(item.id)}>
              Download {item.filename}
            </button>
          </li>
        ))}
      </ul>
      {hasMore && (
        <button type="button" disabled={busy} onClick={() => void more()}>
          More attachments
        </button>
      )}
      {canWrite && (
        <form className="tc-editor" onSubmit={(e) => void submit(e)}>
          <label>
            Attachment file
            <input
              key={reload}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.txt"
              disabled={busy || Boolean(pending)}
              onChange={(e) => setSelected(e.target.files?.[0])}
            />
          </label>
          <button type="submit" disabled={!selected || busy || Boolean(pending)}>
            Upload attachment
          </button>
        </form>
      )}
      {error && (
        <p role="alert">
          {error}
          {pending ? (
            <button type="button" disabled={busy} onClick={() => void upload(pending)}>
              Retry same upload
            </button>
          ) : (
            <button type="button" onClick={() => setReload((n) => n + 1)}>
              Reload attachments
            </button>
          )}
        </p>
      )}
    </section>
  );
}
