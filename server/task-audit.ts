import { withPlan } from "./planning";
import { randomUUID } from "node:crypto";
import type {
  DatabaseShape,
  Task,
  TaskAuditAction,
  TaskAuditChange,
  TaskAuditEvent,
  TaskAuditField,
} from "./types";

const AUDITED_FIELDS: TaskAuditField[] = ["title", "details", "date", "priority", "status", "plan"];

export function taskChanges(before: Task, after: Task): TaskAuditChange[] {
  const a = withPlan(before),
    b = withPlan(after);
  return AUDITED_FIELDS.flatMap((field) =>
    a[field] === b[field]
      ? []
      : [
          {
            field,
            before: a[field],
            after: b[field],
          },
        ],
  );
}

export function appendTaskAudit(
  database: DatabaseShape,
  task: Task,
  actorId: string,
  action: TaskAuditAction,
  changes: TaskAuditChange[] = [],
  createdAt = new Date().toISOString(),
): TaskAuditEvent {
  const event: TaskAuditEvent = {
    id: randomUUID(),
    taskId: task.id,
    userId: task.userId,
    actorId,
    action,
    changes,
    snapshot: structuredClone(task),
    createdAt,
  };
  database.taskAuditEvents.push(event);
  return event;
}
