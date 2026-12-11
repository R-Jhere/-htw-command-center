import type { Router } from "express";
import { z } from "zod";
import { syncSponsor, allRecords } from "./services";
import { hash, token } from "./auth";
import { dispatchInvitationDelivery } from "./mail";
import { parseWorkbook } from "../../../scripts/import/parse";
import {
  scope,
  scopes,
  permissionSchema,
  roles,
  date,
  moneySchema,
  schemas,
  computeTaskBlocking,
} from "../../../packages/shared/domain";
import {
  previewImport,
  commitImport,
  rollbackPreview,
  rollbackImport,
} from "./imports";
import { enqueueOutboxEvent, scheduleOutboxKick } from "./notifications";
export function registerOperations(router: Router, c: any) {
  const {
    db,
    wrap,
    fail,
    audit,
    requireAccess,
    record,
    filter,
    models,
    includes,
    relations,
    serial,
    enrichTasksForEvent,
  } = c;
  const ensureVersion = (result: any) => {
    if (!result.count) fail("Record changed; refresh and retry", 409);
  };
  router.get(
    "/permissions",
    wrap(async (req: any, res: any) => {
      requireAccess(req, "users", "view");
      res.json({
        items: await db.accessRole.findMany({
          where: { eventId: req.eventId },
          orderBy: { name: "asc" },
        }),
      });
    }),
  );
  router.post(
    "/permissions",
    wrap(async (req: any, res: any) => {
      requireAccess(req, "users", "manage");
      const data = z
        .object({
          name: z.string().trim().min(1).max(100),
          permissions: z.array(permissionSchema).min(1),
        })
        .parse(req.body);
      if ((roles as readonly string[]).includes(data.name))
        fail("Use a distinct custom-role name");
      const role = await serial(async (tx: any) => {
        const result = await tx.accessRole.create({
          data: { ...data, eventId: req.eventId },
        });
        await audit(
          tx,
          req,
          "role created",
          "users",
          result.id,
          undefined,
          result,
        );
        return result;
      });
      res.status(201).json(role);
    }),
  );
  router.patch(
    "/permissions/:id",
    wrap(async (req: any, res: any) => {
      requireAccess(req, "users", "manage");
      const data = z
        .object({
          name: z.string().trim().min(1).max(100),
          permissions: z.array(permissionSchema).min(1),
          version: z.number().int(),
        })
        .parse(req.body);
      if ((roles as readonly string[]).includes(data.name))
        fail("Use a distinct custom-role name");
      res.json(
        await serial(async (tx: any) => {
          const before = await tx.accessRole.findFirstOrThrow({
            where: { id: req.params.id, eventId: req.eventId },
          });
          ensureVersion(
            await tx.accessRole.updateMany({
              where: { id: before.id, version: data.version },
              data: {
                name: data.name,
                permissions: data.permissions,
                version: { increment: 1 },
              },
            }),
          );
          const members = await tx.membership.findMany({
            where: { eventId: req.eventId, customRoleIds: { has: before.id } },
          });
          await tx.session.deleteMany({
            where: { userId: { in: members.map((m: any) => m.userId) } },
          });
          await audit(
            tx,
            req,
            "role updated",
            "users",
            before.id,
            before,
            data,
          );
          return { ok: true };
        }),
      );
    }),
  );
  router.get(
    "/invitations",
    wrap(async (req: any, res: any) => {
      requireAccess(req, "users", "view");
      const statusFilter = z
        .enum(["all", "pending", "accepted", "expired", "revoked"])
        .default("all")
        .parse(req.query.status);
      const rawItems = await db.invitation.findMany({
        where: { eventId: req.eventId },
        select: {
          id: true,
          name: true,
          email: true,
          roles: true,
          customRoleIds: true,
          departmentIds: true,
          kind: true,
          createdAt: true,
          expiresAt: true,
          acceptedAt: true,
          revokedAt: true,
          deliveryStatus: true,
          lastSentAt: true,
          sentCount: true,
          lastDeliveryError: true,
        },
        orderBy: { createdAt: "desc" },
      });
      const now = Date.now();
      const mapped = rawItems.map((inv: any) => {
        const isRevoked =
          Boolean(inv.revokedAt) ||
          (!inv.acceptedAt && new Date(inv.expiresAt).getTime() <= 86400000);
        const status = inv.acceptedAt
          ? "Accepted"
          : isRevoked
            ? "Revoked"
            : new Date(inv.expiresAt).getTime() <= now
              ? "Expired"
              : "Pending";
        return { ...inv, status };
      });
      res.json({
        items:
          statusFilter === "all"
            ? mapped
            : mapped.filter(
                (i: any) => i.status.toLowerCase() === statusFilter,
              ),
        requireInstitutionalInvites:
          process.env.REQUIRE_INSTITUTIONAL_INVITES === "true",
      });
    }),
  );
  router.post(
    "/invitations/:id/revoke",
    wrap(async (req: any, res: any) => {
      requireAccess(req, "users", "manage");
      await serial(async (tx: any) => {
        const invitation = await tx.invitation.findFirst({
          where: { id: req.params.id, eventId: req.eventId },
        });
        if (!invitation) fail("Invitation not found", 404);
        if (invitation.acceptedAt)
          fail("Accepted invitations cannot be revoked", 409);
        if (
          invitation.revokedAt ||
          new Date(invitation.expiresAt).getTime() <= 86400000
        )
          fail("Invitation already revoked", 409);
        const now = new Date();
        await tx.invitation.update({
          where: { id: invitation.id },
          data: { revokedAt: now, expiresAt: new Date(0) },
        });
        await audit(tx, req, "invitation revoked", "users", invitation.id);
      });
      res.json({ ok: true });
    }),
  );
  router.post(
    "/invitations/:id/resend",
    wrap(async (req: any, res: any) => {
      requireAccess(req, "users", "manage");
      const raw = token();
      const updated = await serial(async (tx: any) => {
        const invitation = await tx.invitation.findFirst({
          where: { id: req.params.id, eventId: req.eventId },
        });
        if (!invitation) fail("Invitation not found", 404);
        if (invitation.acceptedAt)
          fail("Accepted invitations cannot be resent", 409);
        if (
          invitation.revokedAt ||
          new Date(invitation.expiresAt).getTime() <= 86400000
        )
          fail("Revoked invitations cannot be resent; create a new invitation", 409);
        const nextExpiresAt = new Date(Date.now() + 48 * 3600000);
        const next = await tx.invitation.update({
          where: { id: invitation.id },
          data: {
            tokenHash: hash(raw),
            expiresAt: nextExpiresAt,
            deliveryStatus: "pending",
            lastDeliveryError: null,
          },
        });
        await audit(tx, req, "invitation resent", "users", invitation.id, undefined, {
          email: invitation.email,
          kind: invitation.kind,
        });
        return next;
      });
      const delivery = await dispatchInvitationDelivery({
        db,
        invitation: updated,
        rawToken: raw,
      });
      res.json({ ok: true, ...delivery });
    }),
  );
  router.get(
    "/timeline",
    wrap(async (req: any, res: any) => {
      const rows = await allRecords(db.task, {
        where: filter(req, "tasks"),
        include: includes.tasks,
      });
      res.json({
        items: await enrichTasksForEvent(req, rows),
      });
    }),
  );
  router.delete(
    "/tasks/:id/dependencies/:dependsOnId",
    wrap(async (req: any, res: any) => {
      if (["assigned", "own"].includes(String(scope(req.access, "tasks", "edit"))))
        fail("You may only update task progress", 403);
      let kickOutbox = false;
      await serial(async (tx: any) => {
        const task = await record(req, "tasks", req.params.id, "edit", tx);
        const wasDepBlocked = computeTaskBlocking(task).isDependencyBlocked;
        await tx.taskDependency.delete({
          where: {
            taskId_dependsOnId: {
              taskId: task.id,
              dependsOnId: req.params.dependsOnId,
            },
          },
        });
        const remaining = await tx.taskDependency.findMany({
          where: { taskId: task.id },
          include: includes.tasks.dependencies.include,
        });
        const stillDepBlocked = computeTaskBlocking({
          status: task.status,
          dependencies: remaining,
        }).isDependencyBlocked;
        const domainEvents =
          wasDepBlocked && !stillDepBlocked ? ["task_unblocked"] : [];
        const auditRow = await audit(
          tx,
          req,
          "dependency removed",
          "tasks",
          task.id,
          undefined,
          {
            dependsOnId: req.params.dependsOnId,
            ...(domainEvents.length ? { domainEvents } : {}),
          },
        );
        if (domainEvents.length) {
          kickOutbox = true;
          await enqueueOutboxEvent(tx, {
            eventId: req.eventId!,
            eventType: "task_domain_event",
            sourceAuditLogId: auditRow.id,
            payload: {
              taskId: task.id,
              actorUserId: req.user!.id,
              domainEvents,
              before: {
                assignedUserId: task.assignedUserId,
                priority: task.priority,
                deadline: task.deadline,
                status: task.status,
              },
            },
          });
        }
      });
      if (kickOutbox) scheduleOutboxKick(req.eventId!);
      res.json({ ok: true });
    }),
  );
  // Per-record details never bypass the same scoped filter as collection reads.
  router.get(
    "/:module/:id/context",
    wrap(async (req: any, res: any) => {
      const module = z
        .enum([
          "departments",
          "volunteers",
          "tasks",
          "sponsors",
          "budget",
          "expenses",
          "inventory",
          "prizes",
          "approvals",
          "funding",
          "vendors",
        ])
        .parse(req.params.module);
      const item = await record(req, module, req.params.id);
      let tasks: any[] = [];
      if (
        scope(req.access, "tasks", "view") &&
        ["departments", "volunteers"].includes(module)
      ) {
        const condition =
          module === "departments"
            ? { departmentId: item.id }
            : item.userId
              ? { assignedUserId: item.userId }
              : { id: "__none__" };
        const rawTasks = await db.task.findMany({
          where: { AND: [filter(req, "tasks"), condition] },
          include: includes.tasks,
          orderBy: { deadline: "asc" },
        });
        tasks = await enrichTasksForEvent(req, rawTasks);
      }
      const activity = await db.auditLog.findMany({
        where: { eventId: req.eventId, module, recordId: item.id },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, action: true, createdAt: true, actorId: true },
      });
      const documents = scope(req.access, "documents", "view")
        ? await db.document.findMany({
            where: {
              AND: [
                filter(req, "documents"),
                { links: { some: { module, recordId: item.id } } },
              ],
            },
            select: { id: true, name: true, category: true, mimeType: true },
          })
        : [];
      res.json({ tasks, activity, documents });
    }),
  );
  router.patch(
    "/documents/:id",
    wrap(async (req: any, res: any) => {
      const data = z
        .object({
          name: z.string().min(1).max(255),
          category: z.string().min(1).max(100),
          departmentId: z.string().nullable().optional(),
          version: z.number().int(),
        })
        .parse(req.body);
      res.json(
        await serial(async (tx: any) => {
          const doc = await record(req, "documents", req.params.id, "edit", tx);
          if (data.departmentId)
            await record(req, "departments", data.departmentId, "view", tx);
          if (
            scope(req.access, "documents", "edit") === "department" &&
            (!data.departmentId ||
              !req.access.departmentIds.includes(data.departmentId))
          )
            fail("Choose an assigned department", 403);
          ensureVersion(
            await tx.document.updateMany({
              where: { id: doc.id, version: data.version },
              data: {
                name: data.name,
                category: data.category,
                departmentId: data.departmentId,
                version: { increment: 1 },
              },
            }),
          );
          await audit(
            tx,
            req,
            "metadata updated",
            "documents",
            doc.id,
            { name: doc.name, category: doc.category },
            data,
          );
          return { ok: true };
        }),
      );
    }),
  );
  router.post(
    "/documents/:id/links",
    wrap(async (req: any, res: any) => {
      const data = z
        .object({
          module: z.enum([
            "tasks",
            "departments",
            "volunteers",
            "sponsors",
            "expenses",
            "inventory",
            "approvals",
            "funding",
            "vendors",
          ]),
          recordId: z.string(),
        })
        .parse(req.body);
      res.json(
        await serial(async (tx: any) => {
          const doc = await record(req, "documents", req.params.id, "edit", tx);
          await record(req, data.module, data.recordId, "view", tx);
          const link = await tx.documentLink.create({
            data: { ...data, documentId: doc.id },
          });
          await audit(
            tx,
            req,
            "document linked",
            "documents",
            doc.id,
            undefined,
            data,
          );
          return link;
        }),
      );
    }),
  );
  router.delete(
    "/documents/:id/links/:linkId",
    wrap(async (req: any, res: any) => {
      await serial(async (tx: any) => {
        const doc = await record(req, "documents", req.params.id, "edit", tx);
        const link = await tx.documentLink.findFirstOrThrow({
          where: { id: req.params.linkId, documentId: doc.id },
        });
        await tx.documentLink.delete({ where: { id: link.id } });
        await audit(tx, req, "document unlinked", "documents", doc.id, link);
      });
      res.json({ ok: true });
    }),
  );
  router.delete(
    "/documents/:id",
    wrap(async (req: any, res: any) => {
      await serial(async (tx: any) => {
        const doc = await record(
          req,
          "documents",
          req.params.id,
          "archive",
          tx,
        );
        await tx.document.update({
          where: { id: doc.id },
          data: { archived: true, version: { increment: 1 } },
        });
        await audit(tx, req, "archived", "documents", doc.id);
      });
      res.json({ ok: true });
    }),
  );
  const contactSchema = z.object({
    name: z.string().min(1).max(200),
    email: z.string().email().nullable().optional(),
    phone: z.string().max(100).nullable().optional(),
    position: z.string().max(200).nullable().optional(),
  });
  const opportunitySchema = z.object({
    name: z.string().min(1).max(200),
    package: z.string().max(200).nullable().optional(),
    requestedPaise: moneySchema,
    committedPaise: moneySchema,
    contributionType: z.enum(["Cash", "In-kind"]),
    stage: schemas.sponsors.shape.stage,
    nextFollowUp: date.nullable().optional(),
    notes: z.string().max(5000).default(""),
  });
  for (const [path, model, schema] of [
    ["contacts", "sponsorContact", contactSchema],
    ["opportunities", "sponsorshipOpportunity", opportunitySchema],
  ] as const) {
    router.post(
      "/sponsors/:id/" + path,
      wrap(async (req: any, res: any) => {
        const data = schema.parse(req.body);
        res.status(201).json(
          await serial(async (tx: any) => {
            const sponsor = await record(
              req,
              "sponsors",
              req.params.id,
              "edit",
              tx,
            );
            if (
              path === "opportunities" &&
              !sponsor.opportunities.length &&
              (sponsor.payments.length ||
                sponsor.committedPaise ||
                sponsor.requestedPaise)
            )
              fail(
                "Move the existing summary into an opportunity before adding opportunities: clear summary estimates first; existing receipts must retain their original model.",
              );
            const row = await tx[model].create({
              data: { ...data, sponsorId: sponsor.id },
            });
            if (path === "opportunities") await syncSponsor(tx, sponsor.id);
            await audit(
              tx,
              req,
              path + " created",
              "sponsors",
              sponsor.id,
              undefined,
              row,
            );
            return row;
          }),
        );
      }),
    );
    router.patch(
      "/sponsors/:id/" + path + "/:childId",
      wrap(async (req: any, res: any) => {
        const data = schema.parse(req.body),
          version = z.number().int().parse(req.body.version);
        res.json(
          await serial(async (tx: any) => {
            const sponsor = await record(
              req,
              "sponsors",
              req.params.id,
              "edit",
              tx,
            );
            const before = await tx[model].findFirstOrThrow({
              where: { id: req.params.childId, sponsorId: sponsor.id },
            });
            if (
              path === "opportunities" &&
              (data as any).contributionType !== before.contributionType &&
              (await tx.sponsorPayment.count({
                where: { opportunityId: before.id },
              }))
            )
              fail("Cannot change contribution type after receipts exist");
            ensureVersion(
              await tx[model].updateMany({
                where: { id: before.id, version },
                data: { ...data, version: { increment: 1 } },
              }),
            );
            if (path === "opportunities") await syncSponsor(tx, sponsor.id);
            await audit(
              tx,
              req,
              path + " updated",
              "sponsors",
              sponsor.id,
              before,
              data,
            );
            return { ok: true };
          }),
        );
      }),
    );
  }
  router.patch(
    "/sponsors/:id/deliverables/:childId",
    wrap(async (req: any, res: any) => {
      const data = z
        .object({
          title: z.string().min(1).max(300),
          status: z.enum(["Not started", "In progress", "Completed"]),
          dueDate: date.nullable().optional(),
        })
        .parse(req.body);
      res.json(
        await serial(async (tx: any) => {
          const sponsor = await record(
            req,
            "sponsors",
            req.params.id,
            "edit",
            tx,
          );
          const before = await tx.sponsorDeliverable.findFirstOrThrow({
            where: { id: req.params.childId, sponsorId: sponsor.id },
          });
          const row = await tx.sponsorDeliverable.update({
            where: { id: before.id },
            data,
          });
          await audit(
            tx,
            req,
            "deliverable updated",
            "sponsors",
            sponsor.id,
            before,
            row,
          );
          return row;
        }),
      );
    }),
  );
  router.post(
    "/funding/:id/receipts",
    wrap(async (req: any, res: any) => {
      const data = z
        .object({
          amountPaise: moneySchema.refine((n) => n > 0),
          receivedAt: date,
          reference: z.string().min(1).max(300),
          idempotencyKey: z.string().uuid(),
        })
        .parse(req.body);
      res.status(201).json(
        await serial(async (tx: any) => {
          const funding = await record(
            req,
            "funding",
            req.params.id,
            "edit",
            tx,
          );
          const prior = await tx.fundingReceipt.findUnique({
            where: { idempotencyKey: data.idempotencyKey },
          });
          if (prior) {
            if (
              prior.fundingId !== funding.id ||
              prior.amountPaise !== data.amountPaise ||
              prior.receivedAt !== data.receivedAt ||
              prior.reference !== data.reference
            )
              fail("Idempotency conflict", 409);
            return prior;
          }
          if (funding.receivedPaise + data.amountPaise > 2_000_000_000)
            fail("Funding total exceeds supported amount");
          const receipt = await tx.fundingReceipt.create({
            data: { ...data, fundingId: funding.id, recordedBy: req.user.id },
          });
          await tx.funding.update({
            where: { id: funding.id },
            data: {
              receivedPaise: { increment: data.amountPaise },
              version: { increment: 1 },
            },
          });
          await audit(
            tx,
            req,
            "funding receipt",
            "funding",
            funding.id,
            undefined,
            receipt,
          );
          return receipt;
        }),
      );
    }),
  );
  for (const [module, path, model, parentKey] of [
    ["sponsors", "payments", "sponsorPayment", "sponsorId"],
    ["funding", "receipts", "fundingReceipt", "fundingId"],
  ] as const) {
    router.post(
      "/" + module + "/:id/" + path + "/:receiptId/reverse",
      wrap(async (req: any, res: any) => {
        const input = z
          .object({
            reason: z.string().min(1).max(300),
            receivedAt: date,
            idempotencyKey: z.string().uuid(),
          })
          .parse(req.body);
        res.json(
          await serial(async (tx: any) => {
            const parent = await record(req, module, req.params.id, "edit", tx);
            const original = await tx[model].findFirstOrThrow({
              where: { id: req.params.receiptId, [parentKey]: parent.id },
            });
            if (original.amountPaise <= 0)
              fail("Only a positive receipt may be reversed");
            const prior = await tx[model].findUnique({
              where: { reversesId: original.id },
            });
            if (prior) {
              if (prior.idempotencyKey === input.idempotencyKey) return prior;
              fail("Receipt already reversed", 409);
            }
            const reversal = await tx[model].create({
              data: {
                [parentKey]: parent.id,
                ...(module === "sponsors"
                  ? { opportunityId: original.opportunityId }
                  : {}),
                amountPaise: -original.amountPaise,
                receivedAt: input.receivedAt,
                reference: input.reason,
                idempotencyKey: input.idempotencyKey,
                reversesId: original.id,
                recordedBy: req.user.id,
              },
            });
            if (module === "funding")
              await tx.funding.update({
                where: { id: parent.id },
                data: {
                  receivedPaise: { decrement: original.amountPaise },
                  version: { increment: 1 },
                },
              });
            await audit(
              tx,
              req,
              "receipt reversed",
              module,
              parent.id,
              original,
              reversal,
            );
            return reversal;
          }),
        );
      }),
    );
  }
  router.patch(
    "/inventory/:id/orders/:orderId",
    wrap(async (req: any, res: any) => {
      const data = z
        .object({
          quantity: z.number().int().positive().max(100000),
          supplier: z.string().min(1).max(200),
          vendorId: z.string().nullable().optional(),
          expectedDelivery: date.nullable().optional(),
          status: z.enum([
            "Ordered",
            "Confirmed",
            "Dispatched",
            "Delivered",
            "Cancelled",
          ]),
          version: z.number().int(),
        })
        .parse(req.body);
      res.json(
        await serial(async (tx: any) => {
          const item = await record(
            req,
            "inventory",
            req.params.id,
            "edit",
            tx,
          );
          const before = await tx.inventoryOrder.findFirstOrThrow({
            where: { id: req.params.orderId, itemId: item.id },
          });
          if (["Cancelled", "Delivered"].includes(before.status))
            fail("Closed orders cannot be changed");
          if (data.status === "Cancelled" && before.status === "Dispatched")
            fail(
              "Record delivery or resolve the dispatched order before cancellation",
            );
          if (data.vendorId)
            await record(req, "vendors", data.vendorId, "view", tx);
          const { version, ...values } = data;
          ensureVersion(
            await tx.inventoryOrder.updateMany({
              where: { id: before.id, version },
              data: { ...values, version: { increment: 1 } },
            }),
          );
          await audit(
            tx,
            req,
            "order updated",
            "inventory",
            item.id,
            before,
            data,
          );
          return { ok: true };
        }),
      );
    }),
  );
  router.get(
    "/imports",
    wrap(async (req: any, res: any) => {
      requireAccess(req, "imports", "view");
      const [items, audits] = await Promise.all([
        db.importBatch.findMany({
          where: {
            OR: [
              { eventId: req.eventId },
              {
                records: {
                  some: { module: "settings", recordId: req.eventId },
                },
              },
            ],
          },
          include: { records: true },
          orderBy: { importedAt: "desc" },
        }),
        db.auditLog.findMany({
          where: { eventId: req.eventId, module: "imports" },
          orderBy: { createdAt: "desc" },
          take: 50,
        }),
      ]);
      res.json({ items, audits });
    }),
  );
  router.post(
    "/imports/preview",
    wrap(async (req: any, res: any) => {
      requireAccess(req, "imports", "manage");
      res.json(await previewImport(req.body, req.eventId));
    }),
  );
  router.post(
    "/imports/confirm",
    wrap(async (req: any, res: any) => {
      requireAccess(req, "imports", "manage");
      const input = z
        .object({
          snapshot: z.any(),
          checksum: z.string().length(64),
          version: z.number().int(),
        })
        .parse(req.body);
      res.json(
        await commitImport(input.snapshot, {
          eventId: req.eventId,
          actorId: req.user.id,
          checksum: input.checksum,
          version: input.version,
          requestId: req.requestId,
        }),
      );
    }),
  );
  router.get(
    "/imports/:id/rollback-preview",
    wrap(async (req: any, res: any) => {
      requireAccess(req, "imports", "view");
      res.json(await rollbackPreview(req.params.id, req.eventId));
    }),
  );
  router.post(
    "/imports/:id/rollback",
    wrap(async (req: any, res: any) => {
      requireAccess(req, "imports", "manage");
      z.literal(true).parse(req.body.confirm);
      res.json(
        await rollbackImport(
          req.params.id,
          req.eventId,
          req.user.id,
          req.requestId,
        ),
      );
    }),
  );
}
