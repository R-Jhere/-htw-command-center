import { db } from "./db";
import { parseWorkbook, type Snapshot } from "../../../scripts/import/parse";
import { normalizeTaskPriority } from "../../../packages/shared/domain";
const modelMap: Record<string, string> = {
  departments: "department",
  tasks: "task",
  budget: "budgetCategory",
  inventory: "inventoryItem",
  prizes: "prizeAward",
  approvals: "approval",
  packages: "sponsorPackage",
  volunteers: "volunteer",
  sponsors: "sponsor",
};
const error = (message: string, status = 400) =>
  Object.assign(new Error(message), { status });
function parse(snapshot: Snapshot) {
  try {
    return parseWorkbook(snapshot);
  } catch (e) {
    throw error("Invalid workbook snapshot: " + (e as Error).message);
  }
}
export async function previewImport(snapshot: Snapshot, eventId?: string) {
  const parsed = parse(snapshot);
  const errors = [...parsed.errors];
  const existingByModule: Record<string, Set<string>> = {};
  if (eventId) {
    for (const [module, model] of Object.entries(modelMap)) {
      const existing = await (db as any)[model].findMany({
        where: { eventId, archived: false },
      });
      existingByModule[module] = new Set(
        existing.map((item: any) => String(item.name || item.title || "")),
      );
      if (existing.length && parsed.records.some((r) => r.module === module))
        errors.push(
          `${module}: existing live records (${existing.length}) must be reconciled or rolled back before importing`,
        );
    }
  }
  const batch = await db.importBatch.findFirst({
    where: { checksum: parsed.checksum, status: "Imported" },
  });
  if (batch) errors.push("This snapshot has already been imported");
  const event = eventId
    ? await db.event.findUniqueOrThrow({ where: { id: eventId } })
    : null;
  const eventFields = [
    "name",
    "description",
    "theme",
    "format",
    "venue",
    "startDate",
    "endDate",
    "durationHours",
    "status",
    "finalistTeams",
    "teamSize",
    "feePaise",
    "universityPaise",
    "sponsorshipTargetPaise",
    "contingencyBps",
    "prizeOption",
  ] as const;
  const eventChanges = event
    ? eventFields
        .map((field) => ({
          field,
          current: (event as any)[field] ?? null,
          proposed: (parsed.event as any)[field] ?? null,
          changed:
            ((event as any)[field] ?? null) !==
            ((parsed.event as any)[field] ?? null),
        }))
        .filter((c) => c.changed)
    : [];
  const records = parsed.records.map((r) => {
    const label = String(r.data.name || r.data.title || "");
    const existingSet = existingByModule[r.module];
    const hasModuleRecords = (existingSet?.size || 0) > 0;
    const matchesExisting = existingSet?.has(label) || false;
    const action: "add" | "unchanged" | "conflict" = !eventId
      ? "add"
      : matchesExisting
        ? "conflict"
        : hasModuleRecords
          ? "conflict"
          : "add";
    return {
      module: r.module,
      worksheet: r.worksheet,
      range: r.range,
      name: label,
      status: r.data.status || null,
      action,
    };
  });
  const summary = {
    additions: records.filter((r) => r.action === "add").length,
    updates: eventChanges.length,
    unchanged: event ? eventFields.length - eventChanges.length : 0,
    conflicts: records.filter((r) => r.action === "conflict").length,
  };
  return {
    workbook: snapshot.workbook,
    sourceId: snapshot.id,
    capturedAt: snapshot.capturedAt,
    checksum: parsed.checksum,
    version: event?.version,
    errors,
    reconciliation: parsed.reconciliation,
    summary,
    eventChanges,
    records,
  };
}
export async function commitImport(
  snapshot: Snapshot,
  options: {
    eventId?: string;
    actorId?: string;
    checksum?: string;
    version?: number;
    requestId?: string;
  } = {},
) {
  const parsed = parse(snapshot);
  if (parsed.errors.length) throw error(parsed.errors.join("; "));
  if (options.checksum && options.checksum !== parsed.checksum)
    throw error("Preview checksum does not match the source", 409);
  return db.$transaction(
    async (tx) => {
      if (
        await tx.importBatch.findFirst({
          where: { checksum: parsed.checksum, status: "Imported" },
        })
      )
        throw error("Snapshot already imported", 409);
      let event,
        beforeEvent: any = undefined;
      if (options.eventId) {
        beforeEvent = await tx.event.findUniqueOrThrow({
          where: { id: options.eventId },
        });
        if (beforeEvent.version !== options.version)
          throw error("Event changed since preview", 409);
        for (const model of Object.values(modelMap))
          if (
            await (tx as any)[model].count({
              where: { eventId: beforeEvent.id, archived: false },
            })
          )
            throw error("Import would overwrite existing live records", 409);
        event = await tx.event.update({
          where: { id: beforeEvent.id },
          data: { ...parsed.event, version: { increment: 1 } },
        });
      } else {
        if (await tx.event.count())
          throw error("Initial CLI import requires an empty event database");
        event = await tx.event.create({ data: parsed.event });
      }
      const batch = await tx.importBatch.create({
        data: {
          workbook: snapshot.workbook,
          sourceId: snapshot.id,
          eventId: event.id,
          checksum: parsed.checksum,
          status: "Imported",
          report: { ...parsed.reconciliation, eventVersion: event.version },
        },
      });
      await tx.importedRecord.create({
        data: {
          batchId: batch.id,
          module: "settings",
          recordId: event.id,
          worksheet: "Event Settings",
          range: "A4:D21",
          validationStatus: "Valid",
        },
      });
      const pendingAssignments: {
        id: string;
        department: string;
        data: any;
      }[] = [];
      for (const record of parsed.records) {
        const { assignment, ...data } = record.data;
        const item = await (tx as any)[modelMap[record.module]].create({
          data: {
            ...data,
            ...(record.module === "tasks"
              ? { priority: normalizeTaskPriority(data.priority) }
              : {}),
            eventId: event.id,
            createdBy: options.actorId,
            source: {
              ...data.source,
              batchId: batch.id,
              importedAt: new Date().toISOString(),
            },
            ...(record.module === "budget" && data.name.startsWith("Prize pool")
              ? { derivedFrom: "prizes" }
              : {}),
            ...(record.module === "budget" &&
            data.name === "Goodies and merchandise"
              ? { derivedFrom: "inventory" }
              : {}),
          },
        });
        if (assignment)
          pendingAssignments.push({
            id: item.id,
            department: assignment.department,
            data: assignment,
          });
        await tx.importedRecord.create({
          data: {
            batchId: batch.id,
            module: record.module,
            recordId: item.id,
            worksheet: record.worksheet,
            range: record.range,
            validationStatus: "Valid",
          },
        });
      }
      for (const entry of pendingAssignments) {
        const department = await tx.department.findFirst({
          where: { eventId: event.id, name: entry.department, archived: false },
        });
        if (!department)
          throw error("Unmapped volunteer department: " + entry.department);
        const { department: _, ...data } = entry.data;
        await tx.volunteerAssignment.create({
          data: { ...data, volunteerId: entry.id, departmentId: department.id },
        });
      }
      await tx.auditLog.create({
        data: {
          eventId: event.id,
          actorId: options.actorId,
          action: "source workbook imported",
          module: "imports",
          recordId: batch.id,
          before: beforeEvent
            ? {
                name: beforeEvent.name,
                startDate: beforeEvent.startDate,
                endDate: beforeEvent.endDate,
                version: beforeEvent.version,
              }
            : undefined,
          after: {
            workbook: snapshot.workbook,
            checksum: parsed.checksum,
            ...parsed.reconciliation,
          },
          requestId: options.requestId,
        },
      });
      return {
        eventId: event.id,
        batchId: batch.id,
        reconciliation: parsed.reconciliation,
      };
    },
    { isolationLevel: "Serializable", timeout: 30000 },
  );
}
async function rollbackCheck(tx: any, batchId: string, eventId: string) {
  const batch = await tx.importBatch.findFirst({
    where: {
      id: batchId,
      OR: [
        { eventId },
        { records: { some: { module: "settings", recordId: eventId } } },
      ],
    },
    include: { records: true },
  });
  if (!batch) throw error("Import batch not found", 404);
  const blockers: string[] = [];
  if (batch.status !== "Imported")
    blockers.push("Batch is not an active import");
  const event = await tx.event.findUniqueOrThrow({ where: { id: eventId } });
  if (event.version !== ((batch.report as any).eventVersion || 1))
    blockers.push("Event settings changed after import");
  for (const r of batch.records) {
    if (r.module === "settings") continue;
    const item = await tx[modelMap[r.module]].findUnique({
      where: { id: r.recordId },
    });
    if (!item || item.version !== 1 || item.archived)
      blockers.push(
        `${r.module}: ${item?.name || item?.title || r.recordId} was modified or archived after import`,
      );
  }
  const ids = (module: string) =>
    batch.records
      .filter((r: any) => r.module === module)
      .map((r: any) => r.recordId);
  const checks = [
    [
      "volunteer assignments",
      tx.volunteerAssignment.count({
        where: {
          departmentId: { in: ids("departments") },
          volunteerId: { notIn: ids("volunteers") },
        },
      }),
    ],
    [
      "expenses",
      tx.expense.count({ where: { categoryId: { in: ids("budget") } } }),
    ],
    [
      "inventory movements",
      tx.inventoryMovement.count({
        where: { itemId: { in: ids("inventory") } },
      }),
    ],
    [
      "inventory orders",
      tx.inventoryOrder.count({ where: { itemId: { in: ids("inventory") } } }),
    ],
    [
      "task comments",
      tx.taskComment.count({ where: { taskId: { in: ids("tasks") } } }),
    ],
    [
      "task dependencies",
      tx.taskDependency.count({
        where: {
          OR: [
            { taskId: { in: ids("tasks") } },
            { dependsOnId: { in: ids("tasks") } },
          ],
        },
      }),
    ],
    [
      "new department tasks",
      tx.task.count({
        where: {
          departmentId: { in: ids("departments") },
          id: { notIn: ids("tasks") },
        },
      }),
    ],
    [
      "approval decisions",
      tx.approvalDecision.count({
        where: { approvalId: { in: ids("approvals") } },
      }),
    ],
    [
      "sponsor receipts",
      tx.sponsorPayment.count({
        where: { sponsorId: { in: ids("sponsors") } },
      }),
    ],
    [
      "sponsor contacts",
      tx.sponsorContact.count({
        where: { sponsorId: { in: ids("sponsors") } },
      }),
    ],
    [
      "sponsorship opportunities",
      tx.sponsorshipOpportunity.count({
        where: { sponsorId: { in: ids("sponsors") } },
      }),
    ],
    [
      "sponsor activities",
      tx.sponsorActivity.count({
        where: { sponsorId: { in: ids("sponsors") } },
      }),
    ],
    [
      "sponsor deliverables",
      tx.sponsorDeliverable.count({
        where: { sponsorId: { in: ids("sponsors") } },
      }),
    ],
    [
      "linked documents",
      tx.documentLink.count({
        where: { recordId: { in: batch.records.map((r: any) => r.recordId) } },
      }),
    ],
  ] as const;
  for (const [label, promise] of checks)
    if (await promise)
      blockers.push(`Existing ${label} depend on imported records`);
  return {
    batch,
    blockers,
    records: batch.records.filter((r: any) => r.module !== "settings").length,
  };
}
export async function rollbackPreview(batchId: string, eventId: string) {
  const { blockers, records } = await rollbackCheck(db, batchId, eventId);
  return {
    allowed: !blockers.length,
    blockers,
    records,
    behavior:
      "Archive imported operational records. Retain event identity, settings, access and audit history.",
  };
}
export async function rollbackImport(
  batchId: string,
  eventId: string,
  actorId: string,
  requestId?: string,
) {
  return db.$transaction(
    async (tx) => {
      const { batch, blockers, records } = await rollbackCheck(
        tx,
        batchId,
        eventId,
      );
      if (blockers.length) throw error(blockers.join("; "), 409);
      for (const r of batch.records) {
        if (r.module === "settings") continue;
        await (tx as any)[modelMap[r.module]].update({
          where: { id: r.recordId },
          data: { archived: true, version: { increment: 1 } },
        });
        if (r.module === "volunteers")
          await tx.volunteerAssignment.updateMany({
            where: { volunteerId: r.recordId },
            data: { active: false },
          });
      }
      await tx.importBatch.update({
        where: { id: batchId },
        data: { status: "Rolled back", rollbackAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          eventId,
          actorId,
          action: "import rolled back",
          module: "imports",
          recordId: batchId,
          after: { workbook: batch.workbook, archivedRecords: records },
          requestId,
        },
      });
      return { ok: true, archivedRecords: records };
    },
    { isolationLevel: "Serializable", timeout: 30000 },
  );
}
