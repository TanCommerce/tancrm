import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { post, RequestError } from "./api.ts";

const targetSchema = z.object({ type: z.enum(["contact", "company"]), id: z.uuid() });
const taskSchema = z.object({
  id: z.uuid(),
  target: targetSchema,
  currentTarget: targetSchema,
  title: z.string(),
  description: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  timeZone: z.string(),
  assigneeId: z.string().nullable(),
  state: z.enum(["open", "completed"]),
  revision: z.int().positive(),
  completedBy: z.string().optional(),
  completedAt: z.string().optional(),
});
const pageSchema = z.object({ items: z.array(taskSchema), hasMore: z.boolean() });
type Task = z.infer<typeof taskSchema>;
type Target = z.infer<typeof targetSchema>;
type Draft = {
  title: string;
  description: string;
  start: string;
  end: string;
  assignee: string;
  clear: boolean;
};
const pad = (n: number) => String(n).padStart(2, "0");
function day(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function local(date: Date) {
  return `${day(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function instant(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || local(date) !== value) {
    throw new Error("Choose a valid local time.");
  }
  return date.toISOString();
}
function bounds(date: string) {
  const start = new Date(date + "T00:00");
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { from: start.toISOString(), to: end.toISOString() };
}
export function WorkTasks({
  remindersAvailable = false,
  target,
  canWrite,
  onDenied,
}: {
  target: Target;
  remindersAvailable?: boolean;
  canWrite: boolean;
  onDenied: () => void;
}) {
  const [date, setDate] = useState(() => day(new Date()));
  const [state, setState] = useState<"all" | "open" | "completed">("all");
  const [items, setItems] = useState<Array<Task>>([]);
  const [hasMore, setHasMore] = useState(false);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Task>();
  const [draft, setDraft] = useState<Draft>({
    title: "",
    description: "",
    start: "",
    end: "",
    assignee: "",
    clear: false,
  });
  const [pending, setPending] = useState<Record<string, unknown>>();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const targetType = target.type;
  const targetId = target.id;
  useEffect(() => {
    let active = true;
    setItems([]);
    setHasMore(false);
    setError("");
    if (date) {
      post(
        "ListWorkTasks",
        {
          ...bounds(date),
          target: { type: targetType, id: targetId },
          state,
          offset: 0,
          limit: 25,
        },
        pageSchema,
        onDenied,
      )
        .then((p) => {
          if (active) {
            setItems(p.items);
            setHasMore(p.hasMore);
          }
        })
        .catch(() => {
          if (active) {
            setError("Could not load tasks.");
          }
        });
    }
    return () => {
      active = false;
    };
  }, [date, state, targetType, targetId, reload, onDenied]);
  function startEdit(task?: Task) {
    setEditing(task);
    setError("");
    setDraft(
      task
        ? {
            title: task.title,
            description: task.description,
            start: local(new Date(task.startsAt)),
            end: local(new Date(task.endsAt)),
            assignee: "",
            clear: false,
          }
        : {
            title: "",
            description: "",
            start: date + "T09:00",
            end: date + "T09:30",
            assignee: "",
            clear: false,
          },
    );
  }
  async function save(input: Record<string, unknown>) {
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await post("SaveWorkTask", input, taskSchema, onDenied);
      setPending(undefined);
      setEditing(undefined);
      setDraft({ title: "", description: "", start: "", end: "", assignee: "", clear: false });
      setReload((n) => n + 1);
    } catch (error_) {
      if (error_ instanceof RequestError && (error_.status === 401 || error_.status === 403)) {
        return;
      }
      if (error_ instanceof RequestError && error_.status < 500) {
        setPending(undefined);
        setError("Task was rejected. Reload before editing.");
      } else {
        setPending(input);
        setError("Task result is uncertain. Retry the same request or reload.");
      }
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || pending) {
      return;
    }
    try {
      const start =
        editing && draft.start === local(new Date(editing.startsAt))
          ? editing.startsAt
          : instant(draft.start);
      const end =
        editing && draft.end === local(new Date(editing.endsAt))
          ? editing.endsAt
          : instant(draft.end);
      if (start >= end) {
        throw new Error("End must be after start.");
      }
      const input = {
        ...(editing
          ? { id: editing.id, revision: editing.revision }
          : { taskKey: crypto.randomUUID() }),
        target: editing?.target ?? target,
        title: draft.title.trim(),
        description: draft.description.trim(),
        startsAt: start,
        endsAt: end,
        timeZone:
          editing &&
          draft.start === local(new Date(editing.startsAt)) &&
          draft.end === local(new Date(editing.endsAt))
            ? editing.timeZone
            : zone,
        ...(draft.assignee.trim()
          ? { assigneeRef: draft.assignee.trim() }
          : draft.clear || !editing
            ? { assigneeRef: null }
            : {}),
      };
      void save(input);
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : "Invalid task time.");
    }
  }
  async function complete(task: Task) {
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await post(
        "CompleteWorkTask",
        { id: task.id, revision: task.revision },
        taskSchema,
        onDenied,
      );
      setReload((n) => n + 1);
    } catch (error_) {
      if (!(error_ instanceof RequestError && (error_.status === 401 || error_.status === 403))) {
        setError("Completion could not be confirmed. Reload tasks.");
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
      const p = await post(
        "ListWorkTasks",
        { ...bounds(date), target, state, offset: items.length, limit: 25 },
        pageSchema,
        onDenied,
      );
      setItems((prior) => [
        ...prior,
        ...p.items.filter((item) => !prior.some((old) => old.id === item.id)),
      ]);
      setHasMore(p.hasMore);
    } catch {
      setError("Could not load more tasks.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Work tasks">
      <h3>Work tasks</h3>
      <div className="tc-editor">
        <label>
          Task date
          <input
            type="date"
            disabled={busy || Boolean(pending)}
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setEditing(undefined);
              setDraft({
                title: "",
                description: "",
                start: "",
                end: "",
                assignee: "",
                clear: false,
              });
            }}
          />
        </label>
        <label>
          Completion
          <select value={state} onChange={(e) => setState(e.target.value as typeof state)}>
            <option value="all">All</option>
            <option value="open">Open</option>
            <option value="completed">Completed</option>
          </select>
        </label>
        <p>Times shown in {zone}.</p>
        {canWrite && !draft.start && (
          <button type="button" disabled={!date || busy} onClick={() => startEdit()}>
            Schedule task
          </button>
        )}
        {canWrite && draft.start && (
          <form className="tc-editor" onSubmit={submit}>
            <label>
              Task title
              <input
                required
                maxLength={255}
                value={draft.title}
                disabled={busy || Boolean(pending)}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            </label>
            <label>
              Description
              <textarea
                maxLength={4000}
                value={draft.description}
                disabled={busy || Boolean(pending)}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </label>
            <label>
              Starts
              <input
                required
                type="datetime-local"
                value={draft.start}
                disabled={busy || Boolean(pending)}
                onChange={(e) => setDraft({ ...draft, start: e.target.value })}
              />
            </label>
            <label>
              Ends
              <input
                required
                type="datetime-local"
                value={draft.end}
                disabled={busy || Boolean(pending)}
                onChange={(e) => setDraft({ ...draft, end: e.target.value })}
              />
            </label>
            <label>
              Staff assignee reference
              <input
                maxLength={128}
                value={draft.assignee}
                disabled={busy || Boolean(pending)}
                onChange={(e) => setDraft({ ...draft, assignee: e.target.value, clear: false })}
              />
            </label>
            {editing && (
              <label>
                <input
                  type="checkbox"
                  checked={draft.clear}
                  disabled={busy || Boolean(pending)}
                  onChange={(e) => setDraft({ ...draft, clear: e.target.checked, assignee: "" })}
                />
                Clear assignment
              </label>
            )}
            <button type="submit" disabled={busy || Boolean(pending)}>
              Save task
            </button>
            <button
              type="button"
              disabled={busy || Boolean(pending)}
              onClick={() => {
                setEditing(undefined);
                setDraft({
                  title: "",
                  description: "",
                  start: "",
                  end: "",
                  assignee: "",
                  clear: false,
                });
              }}
            >
              Cancel
            </button>
          </form>
        )}
      </div>
      {error && (
        <p role="alert">
          {error}{" "}
          {pending && !("id" in pending) ? (
            <button type="button" disabled={busy} onClick={() => void save(pending)}>
              Retry same task
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setPending(undefined);
                setEditing(undefined);
                setDraft({
                  title: "",
                  description: "",
                  start: "",
                  end: "",
                  assignee: "",
                  clear: false,
                });
                setReload((n) => n + 1);
              }}
            >
              Reload tasks
            </button>
          )}
        </p>
      )}
      <ul>
        {items.map((task) => (
          <li key={task.id}>
            <p>
              {task.title} · {task.state} · {new Date(task.startsAt).toLocaleString()} ·{" "}
              {task.assigneeId ?? "Unassigned"}
            </p>
            {task.description && <p>{task.description}</p>}
            {remindersAvailable && (
              <TaskReminders task={task} canWrite={canWrite} onDenied={onDenied} />
            )}
            {canWrite && task.state === "open" && (
              <>
                <button
                  type="button"
                  disabled={busy || Boolean(pending)}
                  onClick={() => startEdit(task)}
                >
                  Edit task
                </button>
                <button
                  type="button"
                  disabled={busy || Boolean(pending)}
                  onClick={() => void complete(task)}
                >
                  Complete task
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      {hasMore && (
        <button type="button" disabled={busy} onClick={() => void more()}>
          More tasks
        </button>
      )}
    </section>
  );
}

const reminder = z.object({
  id: z.uuid(),
  taskId: z.uuid(),
  taskRevision: z.int().positive(),
  dueAt: z.string(),
  state: z.enum([
    "pending",
    "processing",
    "retry",
    "uncertain",
    "accepted",
    "delivered",
    "failed",
    "skipped",
  ]),
  attempts: z.int().nonnegative(),
  reason: z.string().optional(),
});
const reminders = z.object({ items: z.array(reminder) });
function TaskReminders({
  task,
  canWrite,
  onDenied,
}: {
  task: Task;
  canWrite: boolean;
  onDenied: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Array<z.infer<typeof reminder>>>([]);
  const [due, setDue] = useState(() => local(new Date(Date.parse(task.startsAt) - 15 * 60_000)));
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) {
      return;
    }
    let active = true;
    setItems([]);
    setError("");
    post("ListTaskReminders", { taskId: task.id }, reminders, onDenied)
      .then((result) => {
        if (active) {
          setItems(result.items);
        }
      })
      .catch(() => {
        if (active) {
          setError("Could not load reminder status.");
        }
      });
    return () => {
      active = false;
    };
  }, [open, task.id, reload, onDenied]);
  async function schedule(event: FormEvent) {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await post(
        "ScheduleTaskReminder",
        { taskId: task.id, taskRevision: task.revision, dueAt: instant(due) },
        reminder,
        onDenied,
      );
      setReload((n) => n + 1);
    } catch (error_) {
      if (error_ instanceof RequestError && (error_.status === 401 || error_.status === 403)) {
        return;
      }
      setError("Reminder could not be confirmed. Reload status before retrying.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        Reminders
      </button>
      {open && (
        <section aria-label="Task reminders">
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                {new Date(item.dueAt).toLocaleString()} · {item.state} · revision{" "}
                {item.taskRevision}
              </li>
            ))}
          </ul>
          {canWrite &&
            task.state === "open" &&
            task.assigneeId &&
            !items.some((item) => item.taskRevision === task.revision) && (
              <form className="tc-editor" onSubmit={(event) => void schedule(event)}>
                <label>
                  Remind at
                  <input
                    type="datetime-local"
                    required
                    value={due}
                    disabled={busy}
                    onChange={(e) => setDue(e.target.value)}
                  />
                </label>
                <button type="submit" disabled={busy}>
                  Schedule reminder
                </button>
              </form>
            )}
          {error && <p role="alert">{error}</p>}
          <button type="button" disabled={busy} onClick={() => setReload((n) => n + 1)}>
            Reload reminder status
          </button>
        </section>
      )}
    </div>
  );
}
