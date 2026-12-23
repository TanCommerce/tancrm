import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post, RequestError } from "./api.ts";

const tag = z.object({
  id: z.uuid(),
  label: z.string(),
  state: z.enum(["active", "archived"]),
  revision: z.int().positive(),
});
const membership = z.object({ revision: z.int().nonnegative(), tags: z.array(tag) });
const saved = z.object({ revision: z.int().nonnegative() });

export function ContactTags({
  contactId,
  canWrite,
  onDenied,
}: {
  contactId: string;
  canWrite: boolean;
  onDenied: () => void;
}) {
  const [data, setData] = useState<{
    tags: Array<z.infer<typeof tag>>;
    membership: z.infer<typeof membership>;
  }>();
  const [selected, setSelected] = useState<Array<string>>([]);
  const [label, setLabel] = useState("");
  const [editing, setEditing] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setData(undefined);
    setError("");
    Promise.all([
      post("ListTags", {}, z.array(tag), onDenied),
      post("GetContactTags", { id: contactId }, membership, onDenied),
    ])
      .then(([tags, current]) => {
        if (!active) {
          return;
        }
        setData({ tags, membership: current });
        setSelected(current.tags.map((item) => item.id));
      })
      .catch(() => {
        if (active) {
          setError("Could not load tags. Try again.");
        }
      });
    return () => {
      active = false;
    };
  }, [contactId, reload, onDenied]);

  async function change(action: () => Promise<unknown>) {
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await action();
      setLabel("");
      setEditing(undefined);
      setReload((n) => n + 1);
    } catch (error_) {
      if (error_ instanceof RequestError && (error_.status === 401 || error_.status === 403)) {
        return;
      }
      setError(
        error_ instanceof RequestError && error_.status === 409
          ? "Tags changed or the label is already used. Reload before trying again."
          : "The result is uncertain. Reload tags before trying again.",
      );
    } finally {
      setBusy(false);
    }
  }
  function saveLabel(event: FormEvent) {
    event.preventDefault();
    const current = data?.tags.find((item) => item.id === editing);
    if (!label.trim()) {
      return;
    }
    void change(() =>
      post(
        "SaveContactTag",
        {
          label: label.trim(),
          revision: current?.revision ?? 0,
          ...(current ? { id: current.id } : null),
        },
        tag,
        onDenied,
      ),
    );
  }
  const activeTags = data?.tags.filter((item) => item.state === "active") ?? [];
  return (
    <section aria-label="Contact tags">
      <h3>Contact tags</h3>
      {data && (
        <>
          {canWrite ? (
            <>
              <fieldset disabled={busy || Boolean(error)}>
                <legend>Assign tags</legend>
                {activeTags.map((item) => (
                  <label className="tc-check" key={item.id}>
                    <input
                      type="checkbox"
                      checked={selected.includes(item.id)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setSelected((ids) =>
                          checked ? [...ids, item.id] : ids.filter((id) => id !== item.id),
                        );
                      }}
                    />
                    {item.label}
                  </label>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    void change(() =>
                      post(
                        "SetContactTags",
                        {
                          contactId,
                          revision: data.membership.revision,
                          tagIds: selected,
                        },
                        saved,
                        onDenied,
                      ),
                    )
                  }
                >
                  Save tags
                </button>
              </fieldset>
              <form className="tc-editor" onSubmit={saveLabel}>
                <fieldset disabled={busy || Boolean(error)}>
                  <legend>Manage shared tags</legend>
                  <label>
                    Tag to edit
                    <select
                      value={editing ?? ""}
                      onChange={(event) => {
                        const id = event.target.value;
                        setEditing(id || undefined);
                        setLabel(activeTags.find((item) => item.id === id)?.label ?? "");
                      }}
                    >
                      <option value="">New tag</option>
                      {activeTags.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Tag label
                    <input
                      value={label}
                      maxLength={80}
                      onChange={(event) => setLabel(event.target.value)}
                    />
                  </label>
                  <button type="submit" disabled={!label.trim()}>
                    Save tag
                  </button>
                  {editing && (
                    <button
                      type="button"
                      onClick={() => {
                        const current = activeTags.find((item) => item.id === editing);
                        if (current) {
                          void change(() =>
                            post(
                              "SaveContactTag",
                              {
                                id: current.id,
                                label: current.label,
                                revision: current.revision,
                                state: "archived",
                              },
                              tag,
                              onDenied,
                            ),
                          );
                        }
                      }}
                    >
                      Archive tag
                    </button>
                  )}
                </fieldset>
              </form>
            </>
          ) : (
            <p>{data.membership.tags.map((item) => item.label).join(", ") || "No tags"}</p>
          )}
        </>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={() => setReload((n) => n + 1)}>
            Reload tags
          </button>
        </p>
      )}
    </section>
  );
}
