import { beforeAll, afterAll, describe, it, expect } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { createSyntheticWorkbook } from "./e2e/synthetic-workbook";
import path from "node:path";
import { app } from "../apps/api/src/app";
import { db } from "../apps/api/src/db";
import { hash as sha256Hex } from "../apps/api/src/auth";
import {
  clearCapturedMail,
  getCapturedMail,
  setMailTransportForTests,
} from "../apps/api/src/mail";
import {
  evaluateDeadlineReminders,
  processNotificationOutbox,
  runNotificationWorkers,
  setOutboxHandlerForTests,
} from "../apps/api/src/notifications";
import { recoverSuperAdminPassword } from "../apps/api/src/admin-recovery";
const enabled = process.env.RUN_INTEGRATION === "1";
describe.skipIf(!enabled)(
  "API integration on an isolated test database",
  () => {
    let eventId: string,
      departmentId: string,
      otherDepartmentId: string,
      taskId: string,
      ownTaskId: string,
      categoryId: string,
      sponsorId: string,
      expenseId: string;
    let admin: any, volunteer: any, lead: any;
    let adminCsrf: string, volunteerCsrf: string, leadCsrf: string;
    const origin = "http://localhost:5173";
    const password = randomUUID() + "A!";
    const base = () => `/api/v1/events/${eventId}`;
    beforeAll(async () => {
      if (!process.env.DATABASE_URL?.includes("/htw_test"))
        throw new Error(
          "Integration tests require an isolated htw_test database",
        );
      process.env.APP_ORIGIN = origin;
      const event = await db.event.create({
        data: {
          name: "Integration test event",
          theme: "Test theme",
          format: "Offline",
          startDate: "2027-02-26",
          endDate: "2027-02-28",
        },
      });
      eventId = event.id;
      const department = await db.department.create({
        data: { eventId, name: "Test technical", plannedSlots: 4 },
      });
      departmentId = department.id;
      otherDepartmentId = (
        await db.department.create({ data: { eventId, name: "Test finance" } })
      ).id;
      const hash = await bcrypt.hash(password, 4);
      const users = [];
      for (const role of ["Super Admin", "Volunteer", "Department Lead"]) {
        const user = await db.user.create({
          data: {
            name: role,
            email: randomUUID() + "@example.invalid",
            passwordHash: hash,
            memberships: {
              create: {
                eventId,
                roles: [role],
                departmentIds: role === "Department Lead" ? [departmentId] : [],
              },
            },
          },
        });
        users.push(user);
      }
      taskId = (
        await db.task.create({
          data: {
            eventId,
            title: "Restricted task",
            departmentId: otherDepartmentId,
            status: "Not started",
          },
        })
      ).id;
      ownTaskId = (
        await db.task.create({
          data: {
            eventId,
            title: "Assigned task",
            departmentId,
            assignedUserId: users[1].id,
            status: "Not started",
            dateBasis: "Event start",
            offsetDays: -1,
            deadline: "2027-02-25",
          },
        })
      ).id;
      categoryId = (
        await db.budgetCategory.create({
          data: { eventId, name: "Test budget", projectedPaise: 100000 },
        })
      ).id;
      sponsorId = (
        await db.sponsor.create({
          data: { eventId, name: "Test sponsor", committedPaise: 10000 },
        })
      ).id;
      [admin, volunteer, lead] = [
        request.agent(app),
        request.agent(app),
        request.agent(app),
      ];
      const sessions = [];
      for (const [i, agent] of [admin, volunteer, lead].entries()) {
        const response = await agent
          .post("/api/v1/auth/login")
          .set("Origin", origin)
          .send({ email: users[i].email, password });
        expect(response.status).toBe(200);
        sessions.push(response.body.csrfToken);
      }
      [adminCsrf, volunteerCsrf, leadCsrf] = sessions;
    });
    afterAll(async () => {
      await db.$disconnect();
    });
    it("blocks anonymous access and missing CSRF or invalid origin", async () => {
      expect((await request(app).get(base() + "/tasks")).status).toBe(401);
      expect(
        (
          await admin
            .post(base() + "/tasks")
            .set("Origin", origin)
            .send({})
        ).status,
      ).toBe(403);
      expect(
        (
          await admin
            .post(base() + "/tasks")
            .set("Origin", "https://evil.invalid")
            .set("X-CSRF-Token", adminCsrf)
            .send({})
        ).status,
      ).toBe(403);
    });
    it("limits volunteer reads and prevents privilege escalation via direct API calls", async () => {
      const tasks = await volunteer.get(base() + "/tasks");
      expect(tasks.body.items.map((t: any) => t.id)).toEqual([ownTaskId]);
      expect((await volunteer.get(base() + "/volunteers")).status).toBe(403);
      expect(
        (
          await volunteer
            .patch(base() + "/tasks/" + taskId)
            .set("Origin", origin)
            .set("X-CSRF-Token", volunteerCsrf)
            .send({ version: 1, status: "Completed" })
        ).status,
      ).toBe(404);
      expect(
        (
          await volunteer
            .patch(base() + "/tasks/" + ownTaskId)
            .set("Origin", origin)
            .set("X-CSRF-Token", volunteerCsrf)
            .send({ version: 1, assignedUserId: "forged" })
        ).status,
      ).toBe(403);
      const done = await volunteer
        .patch(base() + "/tasks/" + ownTaskId)
        .set("Origin", origin)
        .set("X-CSRF-Token", volunteerCsrf)
        .send({ version: 1, status: "In progress" });
      expect(done.status).toBe(200);
    });
    it("scopes department leads and atomically assigns new volunteers", async () => {
      const response = await lead
        .post(base() + "/volunteers")
        .set("Origin", origin)
        .set("X-CSRF-Token", leadCsrf)
        .send({
          name: "Test volunteer",
          status: "Active",
          briefingStatus: "Not briefed",
          checkInStatus: "Not checked in",
          departmentId,
        });
      expect(response.status).toBe(201);
      expect(
        await db.volunteerAssignment.count({
          where: { volunteerId: response.body.id, departmentId },
        }),
      ).toBe(1);
      expect(
        (
          await lead
            .post(base() + "/volunteers/" + response.body.id + "/assignments")
            .set("Origin", origin)
            .set("X-CSRF-Token", leadCsrf)
            .send({ departmentId: otherDepartmentId, role: "Volunteer" })
        ).status,
      ).toBe(403);
      expect(
        (await lead.get(base() + "/tasks")).body.items.every(
          (t: any) => t.departmentId === departmentId,
        ),
      ).toBe(true);
    });
    it("records payments idempotently and rejects key reuse with changed values", async () => {
      const data = {
        amountPaise: 5000,
        reference: "TEST-RECEIPT",
        receivedAt: "2026-12-10",
        idempotencyKey: randomUUID(),
      };
      const send = (d: any) =>
        admin
          .post(base() + "/sponsors/" + sponsorId + "/payments")
          .set("Origin", origin)
          .set("X-CSRF-Token", adminCsrf)
          .send(d);
      expect((await send(data)).status).toBe(201);
      expect((await send(data)).status).toBe(201);
      expect((await send({ ...data, amountPaise: 9999 })).status).toBe(409);
      expect(await db.sponsorPayment.count({ where: { sponsorId } })).toBe(1);
    });
    it("enforces expense transitions, immutability and dashboard calculations", async () => {
      const expense = await admin
        .post(base() + "/expenses")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          description: "Integration expense",
          categoryId,
          amountPaise: 12500,
        });
      expect(expense.status).toBe(201);
      expenseId = expense.body.id;
      const transition = (status: string, paymentDate?: string) =>
        admin
          .post(base() + "/expenses/" + expenseId + "/transition")
          .set("Origin", origin)
          .set("X-CSRF-Token", adminCsrf)
          .send({ status, paymentDate });
      expect((await transition("Paid", "2026-12-10")).status).toBe(400);
      for (const status of ["Submitted", "Approved"])
        expect((await transition(status)).status).toBe(200);
      expect((await transition("Paid")).status).toBe(400);
      expect((await transition("Paid", "2026-12-10")).status).toBe(200);
      expect(
        (
          await admin
            .patch(base() + "/expenses/" + expenseId)
            .set("Origin", origin)
            .set("X-CSRF-Token", adminCsrf)
            .send({ version: 4, amountPaise: 1 })
        ).status,
      ).toBe(400);
      const dash = await admin.get(base() + "/dashboard");
      expect(dash.body.financial.actualExpenses).toBe(12500);
      expect(dash.body.financial.sponsorshipReceived).toBe(5000);
      expect(
        await db.auditLog.count({ where: { eventId, recordId: expenseId } }),
      ).toBe(4);
    });
    it("recalculates relative deadlines and rejects stale versions", async () => {
      const settings = await admin.get(base() + "/settings");
      const changed = {
        ...settings.body,
        startDate: "2027-03-01",
        endDate: "2027-03-03",
      };
      const response = await admin
        .patch(base() + "/settings")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send(changed);
      expect(response.status).toBe(200);
      expect(
        (await db.task.findUniqueOrThrow({ where: { id: ownTaskId } }))
          .deadline,
      ).toBe("2027-02-28");
      expect(
        (
          await admin
            .patch(base() + "/settings")
            .set("Origin", origin)
            .set("X-CSRF-Token", adminCsrf)
            .send(changed)
        ).status,
      ).toBe(409);
    });
    it("prevents cycles in task dependencies", async () => {
      const send = (id: string, dependsOnId: string) =>
        admin
          .post(base() + "/tasks/" + id + "/dependencies")
          .set("Origin", origin)
          .set("X-CSRF-Token", adminCsrf)
          .send({ dependsOnId });
      expect((await send(taskId, ownTaskId)).status).toBe(200);
      expect((await send(ownTaskId, taskId)).status).toBe(400);
    });
    it("rejects negative stock and keeps document downloads private", async () => {
      const item = await db.inventoryItem.create({
        data: { eventId, name: "Test kits" },
      });
      const response = await admin
        .post(base() + "/inventory/" + item.id + "/movements")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({ type: "Issued", quantity: 1, reference: "test" });
      expect(response.status).toBe(400);
      expect(
        await db.inventoryMovement.count({ where: { itemId: item.id } }),
      ).toBe(0);
      const upload = await admin
        .post(base() + "/documents")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .field("category", "Invoices")
        .attach("file", Buffer.from("%PDF-1.4\n%%EOF"), {
          filename: "test.pdf",
          contentType: "application/pdf",
        });
      expect(upload.status).toBe(201);
      expect(
        (
          await volunteer.get(
            base() + "/documents/" + upload.body.id + "/download",
          )
        ).status,
      ).toBe(403);
      expect(
        (await admin.get(base() + "/documents/" + upload.body.id + "/download"))
          .status,
      ).toBe(200);
      expect(
        (
          await volunteer
            .post(base() + "/documents")
            .set("Origin", origin)
            .set("X-CSRF-Token", volunteerCsrf)
            .field("category", "Invoices")
            .attach("file", Buffer.alloc(11 * 1024 * 1024, 0x25), {
              filename: "oversized.pdf",
              contentType: "application/pdf",
            })
        ).status,
      ).toBe(403);
    });
    it("enforces assignee, dependency, import, and volunteer contact protections", async () => {
      expect((await volunteer.get(base() + "/assignees")).status).toBe(403);
      expect(
        (
          await volunteer
            .post(base() + "/tasks/" + ownTaskId + "/dependencies")
            .set("Origin", origin)
            .set("X-CSRF-Token", volunteerCsrf)
            .send({ dependsOnId: taskId })
        ).status,
      ).toBe(403);

      const vRes = await lead
        .post(base() + "/volunteers")
        .set("Origin", origin)
        .set("X-CSRF-Token", leadCsrf)
        .send({
          name: "Contact protected volunteer",
          email: "private-volunteer@example.invalid",
          phone: "9876543210",
          status: "Active",
          briefingStatus: "Not briefed",
          checkInStatus: "Not checked in",
          departmentId,
        });
      expect(vRes.status).toBe(201);

      const viewerHash = await bcrypt.hash(password, 4);
      const viewerUser = await db.user.create({
        data: {
          name: "Read-only volunteer viewer",
          email: randomUUID() + "@example.invalid",
          passwordHash: viewerHash,
          memberships: {
            create: {
              eventId,
              roles: ["Viewer"],
              departmentIds: [],
              overrides: [
                { module: "volunteers", action: "view", scope: "all", effect: "allow" },
                { module: "volunteers", action: "export", scope: "all", effect: "allow" },
              ],
            },
          },
        },
      });
      const viewerAgent = request.agent(app);
      const vLogin = await viewerAgent
        .post("/api/v1/auth/login")
        .set("Origin", origin)
        .send({ email: viewerUser.email, password });
      expect(vLogin.status).toBe(200);

      const listForViewer = await viewerAgent.get(base() + "/volunteers");
      expect(listForViewer.status).toBe(200);
      const viewerRecord = listForViewer.body.items.find(
        (v: any) => v.id === vRes.body.id,
      );
      expect(viewerRecord.name).toBe("Contact protected volunteer");
      expect(viewerRecord.email).toBeNull();
      expect(viewerRecord.phone).toBeNull();

      const csvForViewer = await viewerAgent.get(base() + "/volunteers/export");
      expect(csvForViewer.status).toBe(200);
      expect(csvForViewer.text).not.toContain("private-volunteer@example.invalid");
      expect(csvForViewer.text).not.toContain("9876543210");

      const listForLead = await lead.get(base() + "/volunteers");
      expect(
        listForLead.body.items.find((v: any) => v.id === vRes.body.id).email,
      ).toBe("private-volunteer@example.invalid");

      const eventAdminUser = await db.user.create({
        data: {
          name: "Delegated Admin",
          email: randomUUID() + "@example.invalid",
          passwordHash: viewerHash,
          memberships: {
            create: { eventId, roles: ["Admin"], departmentIds: [] },
          },
        },
      });
      const eventAdmin = request.agent(app);
      const aLogin = await eventAdmin
        .post("/api/v1/auth/login")
        .set("Origin", origin)
        .send({ email: eventAdminUser.email, password });
      expect(aLogin.status).toBe(200);
      const aCsrf = aLogin.body.csrfToken;

      expect((await eventAdmin.get(base() + "/imports")).status).toBe(403);
      expect(
        (
          await eventAdmin
            .post(base() + "/imports/preview")
            .set("Origin", origin)
            .set("X-CSRF-Token", aCsrf)
            .send({})
        ).status,
      ).toBe(403);
      expect((await eventAdmin.get(base() + "/permissions")).status).toBe(403);
      expect((await eventAdmin.get(base() + "/invitations")).status).toBe(403);
    });
    it("manages custom roles, preserves customRoleIds on omitted PATCH, and revokes invitations", async () => {
      const badRole = await admin
        .post(base() + "/permissions")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          name: "Admin",
          permissions: [{ module: "budget", action: "view", scope: "all" }],
        });
      expect(badRole.status).toBe(400);

      const customRole = await admin
        .post(base() + "/permissions")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          name: "Logistics Liaison",
          permissions: [{ module: "inventory", action: "view", scope: "all" }],
        });
      expect(customRole.status).toBe(201);

      const targetHash = await bcrypt.hash(password, 4);
      const targetUser = await db.user.create({
        data: {
          name: "Custom Role Member",
          email: randomUUID() + "@example.invalid",
          passwordHash: targetHash,
          memberships: {
            create: {
              eventId,
              roles: ["Department Lead"],
              customRoleIds: [customRole.body.id],
              departmentIds: [departmentId],
              overrides: [
                { module: "sponsors", action: "view", scope: "all", effect: "allow" },
              ],
            },
          },
        },
      });

      const preservePatch = await admin
        .patch(base() + "/users/" + targetUser.id)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          roles: ["Department Lead"],
          departmentIds: [departmentId],
          status: "Active",
        });
      expect(preservePatch.status).toBe(200);

      const afterPreserve = await db.membership.findUniqueOrThrow({
        where: { eventId_userId: { eventId, userId: targetUser.id } },
      });
      expect(afterPreserve.customRoleIds).toEqual([customRole.body.id]);
      expect(afterPreserve.overrides).toEqual([
        { module: "sponsors", action: "view", scope: "all", effect: "allow" },
      ]);

      const clearCustomPatch = await admin
        .patch(base() + "/users/" + targetUser.id)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          roles: ["Department Lead"],
          customRoleIds: [],
          departmentIds: [departmentId],
          status: "Active",
          overrides: [],
        });
      expect(clearCustomPatch.status).toBe(200);
      const afterClear = await db.membership.findUniqueOrThrow({
        where: { eventId_userId: { eventId, userId: targetUser.id } },
      });
      expect(afterClear.customRoleIds).toEqual([]);

      const inv = await admin
        .post(base() + "/invitations")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          email: randomUUID() + "@example.invalid",
          name: "Revocable invite",
          roles: [],
          customRoleIds: [customRole.body.id],
          departmentIds: [],
        });
      expect(inv.status).toBe(201);
      const invToken = new URL(inv.body.url).searchParams.get("invite");

      const listInv = await admin.get(base() + "/invitations");
      expect(listInv.status).toBe(200);
      const createdInv = listInv.body.items.find(
        (i: any) => i.name === "Revocable invite",
      );
      expect(createdInv).toBeTruthy();
      expect(createdInv.tokenHash).toBeUndefined();

      const revoked = await admin
        .post(base() + "/invitations/" + createdInv.id + "/revoke")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({});
      expect(revoked.status).toBe(200);

      const acceptRevoked = await request(app)
        .post("/api/v1/invitations/accept")
        .set("Origin", origin)
        .send({ token: invToken, password });
      expect(acceptRevoked.status).toBe(400);
    });
    it("enforces import preview, duplicate detection, confirmation, rollback conflict blocking, and safe rollback", async () => {
      const baseSnapshot = createSyntheticWorkbook();
      const makeSnapshot = () => {
        const clone = structuredClone(baseSnapshot);
        clone.sheets.Departments.values[3][2] = `Integration import ${randomUUID()}`;
        return clone;
      };

      const badPreview = await admin
        .post(base() + "/imports/preview")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({});
      expect(badPreview.status).toBe(400);

      const conflictPreview = await admin
        .post(base() + "/imports/preview")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send(makeSnapshot());
      expect(conflictPreview.status).toBe(200);
      expect(conflictPreview.body.errors.length).toBeGreaterThan(0);
      expect(conflictPreview.body.summary.conflicts).toBeGreaterThan(0);

      const importEvent = await db.event.create({
        data: {
          name: "Import test event",
          theme: "Temp",
          format: "Online",
          startDate: "2027-02-26",
          endDate: "2027-02-28",
        },
      });
      const superAdminUser = await db.user.findFirstOrThrow({
        where: { memberships: { some: { eventId, roles: { has: "Super Admin" } } } },
      });
      await db.membership.create({
        data: {
          eventId: importEvent.id,
          userId: superAdminUser.id,
          roles: ["Super Admin"],
          departmentIds: [],
        },
      });
      const impBase = `/api/v1/events/${importEvent.id}`;
      const snapshot = makeSnapshot();

      const preview = await admin
        .post(impBase + "/imports/preview")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send(snapshot);
      expect(preview.status).toBe(200);
      expect(preview.body.errors).toEqual([]);
      expect(preview.body.summary.additions).toBe(66);
      expect(preview.body.summary.conflicts).toBe(0);
      expect(preview.body.reconciliation.budgetPaise).toBe(39506500);

      const badChecksum = await admin
        .post(impBase + "/imports/confirm")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          snapshot,
          checksum: "0".repeat(64),
          version: preview.body.version,
        });
      expect(badChecksum.status).toBe(409);

      const confirmed = await admin
        .post(impBase + "/imports/confirm")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          snapshot,
          checksum: preview.body.checksum,
          version: preview.body.version,
        });
      expect(confirmed.status).toBe(200);
      expect(confirmed.body.reconciliation.departments).toBe(10);
      expect(confirmed.body.reconciliation.tasks).toBe(16);

      const dupPreview = await admin
        .post(impBase + "/imports/preview")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send(snapshot);
      expect(dupPreview.status).toBe(200);
      expect(
        dupPreview.body.errors.some((e: string) =>
          e.includes("already been imported"),
        ),
      ).toBe(true);

      const history = await admin.get(impBase + "/imports");
      expect(history.status).toBe(200);
      expect(history.body.items).toHaveLength(1);
      expect(history.body.items[0].status).toBe("Imported");
      expect(history.body.audits.length).toBeGreaterThanOrEqual(1);

      const cleanRollbackPreview = await admin.get(
        `${impBase}/imports/${confirmed.body.batchId}/rollback-preview`,
      );
      expect(cleanRollbackPreview.status).toBe(200);
      expect(cleanRollbackPreview.body.allowed).toBe(true);
      expect(cleanRollbackPreview.body.records).toBe(66);

      const importedTask = await db.task.findFirstOrThrow({
        where: { eventId: importEvent.id },
      });
      await admin
        .post(`${impBase}/tasks/${importedTask.id}/comments`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({ content: "Edited after import" });

      const blockedRollbackPreview = await admin.get(
        `${impBase}/imports/${confirmed.body.batchId}/rollback-preview`,
      );
      expect(blockedRollbackPreview.status).toBe(200);
      expect(blockedRollbackPreview.body.allowed).toBe(false);
      expect(blockedRollbackPreview.body.blockers.length).toBeGreaterThan(0);

      const blockedRollback = await admin
        .post(`${impBase}/imports/${confirmed.body.batchId}/rollback`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({ confirm: true });
      expect(blockedRollback.status).toBe(409);

      const cleanEvent = await db.event.create({
        data: {
          name: "Clean rollback event",
          theme: "Temp",
          format: "Online",
          startDate: "2027-02-26",
          endDate: "2027-02-28",
        },
      });
      await db.membership.create({
        data: {
          eventId: cleanEvent.id,
          userId: superAdminUser.id,
          roles: ["Super Admin"],
          departmentIds: [],
        },
      });
      const cleanBase = `/api/v1/events/${cleanEvent.id}`;
      const snap2 = makeSnapshot();
      const prev2 = await admin
        .post(cleanBase + "/imports/preview")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send(snap2);
      const conf2 = await admin
        .post(cleanBase + "/imports/confirm")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          snapshot: snap2,
          checksum: prev2.body.checksum,
          version: prev2.body.version,
        });
      expect(conf2.status).toBe(200);

      const rb = await admin
        .post(`${cleanBase}/imports/${conf2.body.batchId}/rollback`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({ confirm: true });
      expect(rb.status).toBe(200);
      expect(rb.body.archivedRecords).toBe(66);
      expect(
        await db.department.count({
          where: { eventId: cleanEvent.id, archived: false },
        }),
      ).toBe(0);
      expect(
        await db.department.count({
          where: { eventId: cleanEvent.id, archived: true },
        }),
      ).toBe(10);

      const reimportPreview = await admin
        .post(cleanBase + "/imports/preview")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send(snap2);
      expect(reimportPreview.status).toBe(200);
      expect(reimportPreview.body.errors).toEqual([]);
    });
    it("computes dashboard & report financials accurately across expenses, opportunities, in-kind sponsors, and funding", async () => {
      const finEvent = await db.event.create({
        data: {
          name: "Financial analytics test event",
          theme: "Analytics",
          format: "Offline",
          startDate: "2027-02-26",
          endDate: "2027-02-28",
          finalistTeams: 50,
          teamSize: 4,
          feePaise: 50000,
          universityPaise: 15000000,
          sponsorshipTargetPaise: 25000000,
          contingencyBps: 1000,
        },
      });
      const superAdminUser = await db.user.findFirstOrThrow({
        where: {
          memberships: { some: { eventId, roles: { has: "Super Admin" } } },
        },
      });
      await db.membership.create({
        data: {
          eventId: finEvent.id,
          userId: superAdminUser.id,
          roles: ["Super Admin"],
          departmentIds: [],
        },
      });
      const fBase = `/api/v1/events/${finEvent.id}`;

      const cat = await admin
        .post(fBase + "/budget")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          name: "Food and refreshments",
          projectedPaise: 7500000,
          approvedPaise: 7000000,
          status: "Approved",
          notes: "",
        });
      expect(cat.status).toBe(201);

      const vendor = await admin
        .post(fBase + "/vendors")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({ name: "Dipmala Catering", notes: "" });
      expect(vendor.status).toBe(201);

      const paidExp = await admin
        .post(fBase + "/expenses")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          description: "Advance catering",
          categoryId: cat.body.id,
          amountPaise: 2000000,
          vendorId: vendor.body.id,
        });
      expect(paidExp.status).toBe(201);
      for (const s of ["Submitted", "Approved"]) {
        await admin
          .post(`${fBase}/expenses/${paidExp.body.id}/transition`)
          .set("Origin", origin)
          .set("X-CSRF-Token", adminCsrf)
          .send({ status: s });
      }
      await admin
        .post(`${fBase}/expenses/${paidExp.body.id}/transition`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({ status: "Paid", paymentDate: "2026-12-10" });

      const committedExp = await admin
        .post(fBase + "/expenses")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          description: "Final catering commitment",
          categoryId: cat.body.id,
          amountPaise: 1500000,
          vendorId: vendor.body.id,
        });
      for (const s of ["Submitted", "Approved"]) {
        await admin
          .post(`${fBase}/expenses/${committedExp.body.id}/transition`)
          .set("Origin", origin)
          .set("X-CSRF-Token", adminCsrf)
          .send({ status: s });
      }

      const expList = await admin.get(fBase + "/expenses");
      expect(expList.status).toBe(200);
      expect(expList.body.items[0].vendorRecord.name).toBe("Dipmala Catering");
      expect(expList.body.items[0].category.name).toBe("Food and refreshments");

      const cashSponsor = await admin
        .post(fBase + "/sponsors")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          name: "Acme Tech",
          requestedPaise: 0,
          committedPaise: 0,
          contributionType: "Cash",
          stage: "Agreement",
          notes: "",
        });
      expect(cashSponsor.status).toBe(201);

      const opp = await admin
        .post(`${fBase}/sponsors/${cashSponsor.body.id}/opportunities`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          name: "Gold Package",
          package: "Gold Sponsor",
          requestedPaise: 5000000,
          committedPaise: 5000000,
          contributionType: "Cash",
          stage: "Partially received",
          notes: "",
        });
      expect(opp.status).toBe(201);

      const pay1 = await admin
        .post(`${fBase}/sponsors/${cashSponsor.body.id}/payments`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          amountPaise: 1500000,
          receivedAt: "2026-12-10",
          reference: "UTR-1",
          opportunityId: opp.body.id,
          idempotencyKey: randomUUID(),
        });
      expect(pay1.status).toBe(201);
      const pay2 = await admin
        .post(`${fBase}/sponsors/${cashSponsor.body.id}/payments`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          amountPaise: 1000000,
          receivedAt: "2026-12-10",
          reference: "UTR-2",
          opportunityId: opp.body.id,
          idempotencyKey: randomUUID(),
        });
      expect(pay2.status).toBe(201);

      const inKindSponsor = await admin
        .post(fBase + "/sponsors")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          name: "Community Swag Partner",
          requestedPaise: 3000000,
          committedPaise: 3000000,
          contributionType: "In-kind",
          stage: "Agreement",
          notes: "Swag vouchers",
        });
      expect(inKindSponsor.status).toBe(201);

      const uniFunding = await admin
        .post(fBase + "/funding")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          name: "University Support",
          expectedPaise: 15000000,
          confirmedPaise: 10000000,
          status: "Confirmed",
        });
      expect(uniFunding.status).toBe(201);
      const receipt = await admin
        .post(`${fBase}/funding/${uniFunding.body.id}/receipts`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          amountPaise: 4000000,
          receivedAt: "2026-12-10",
          reference: "UNI-TRN-1",
          idempotencyKey: randomUUID(),
        });
      expect(receipt.status).toBe(201);

      const dash = await admin.get(fBase + "/dashboard");
      expect(dash.status).toBe(200);
      expect(dash.body.financial).toMatchObject({
        subtotal: 7500000,
        contingency: 750000,
        total: 8250000,
        approvedBudgetPaise: 7000000,
        actualExpenses: 2000000,
        committedExpenses: 1500000,
        remainingBudgetPaise: 4750000,
        sponsorshipRequested: 5000000,
        sponsorshipCommitted: 5000000,
        sponsorshipReceived: 2500000,
        sponsorshipPendingReceivables: 2500000,
        inKindCount: 1,
        inKindCommitted: 3000000,
        confirmedUniversityPaise: 10000000,
        receivedUniversityPaise: 4000000,
        confirmedRegistrationPaise: 0,
      });

      const budgetReport = await admin.get(
        fBase + "/reports/budget-summary?format=json",
      );
      expect(budgetReport.status).toBe(200);
      expect(budgetReport.body.items[0]).toMatchObject({
        category: "Food and refreshments",
        projectedPaise: 7500000,
        approvedPaise: 7000000,
        committedPaise: 1500000,
        actualPaise: 2000000,
        remainingPaise: 4000000,
        variancePaise: -5500000,
      });
    });
    it("supports optional date clearing, hydrated pickers, scoped audit logs, and role-based report exports", async () => {
      const createdTask = await admin
        .post(base() + "/tasks")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          title: "Clearable task",
          phase: "Setup",
          departmentId,
          dateBasis: "Fixed",
          fixedDate: "2027-02-20",
          status: "Not started",
        });
      expect(createdTask.status).toBe(201);
      expect(createdTask.body.deadline).toBe("2027-02-20");

      const clearedTask = await admin
        .patch(base() + "/tasks/" + createdTask.body.id)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({ version: createdTask.body.version, fixedDate: null });
      expect(clearedTask.status).toBe(200);
      expect(clearedTask.body.fixedDate).toBeNull();
      expect(clearedTask.body.deadline).toBeNull();

      const datedSponsor = await admin
        .post(base() + "/sponsors")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          name: "Nullable Date Sponsor",
          requestedPaise: 500000,
          committedPaise: 0,
          contributionType: "Cash",
          stage: "Lead identified",
          followUp: "2027-02-15",
        });
      expect(datedSponsor.status).toBe(201);
      const clearedSponsor = await admin
        .patch(base() + "/sponsors/" + datedSponsor.body.id)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({ version: datedSponsor.body.version, followUp: null });
      expect(clearedSponsor.status).toBe(200);
      expect(clearedSponsor.body.followUp).toBeNull();

      // Task dependencies include human-readable title and still reject self-reference.
      const depAdd = await admin
        .post(base() + "/tasks/" + createdTask.body.id + "/dependencies")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({ dependsOnId: ownTaskId });
      expect(depAdd.status).toBe(200);
      expect(
        (
          await admin
            .post(base() + "/tasks/" + createdTask.body.id + "/dependencies")
            .set("Origin", origin)
            .set("X-CSRF-Token", adminCsrf)
            .send({ dependsOnId: createdTask.body.id })
        ).status,
      ).toBe(400);
      const taskList = await admin.get(base() + "/tasks");
      const hydratedTask = taskList.body.items.find(
        (t: any) => t.id === createdTask.body.id,
      );
      expect(hydratedTask.dependencies[0].dependsOn).toMatchObject({
        id: ownTaskId,
        title: "Assigned task",
      });

      // Document links hydrate titles only for records the caller can view.
      const docUpload = await admin
        .post(base() + "/documents")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .field("category", "General")
        .attach("file", Buffer.from("%PDF-1.4\n%%EOF"), {
          filename: "rbac-links.pdf",
          contentType: "application/pdf",
        });
      expect(docUpload.status).toBe(201);
      await admin
        .post(base() + "/documents/" + docUpload.body.id + "/links")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({ module: "tasks", recordId: createdTask.body.id });
      await admin
        .post(base() + "/documents/" + docUpload.body.id + "/links")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({ module: "sponsors", recordId: datedSponsor.body.id });

      const adminDocs = await admin.get(base() + "/documents");
      const adminDoc = adminDocs.body.items.find(
        (d: any) => d.id === docUpload.body.id,
      );
      expect(adminDoc.links).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            module: "tasks",
            recordId: createdTask.body.id,
            recordTitle: "Clearable task",
          }),
          expect.objectContaining({
            module: "sponsors",
            recordId: datedSponsor.body.id,
            recordTitle: "Nullable Date Sponsor",
          }),
        ]),
      );

      // Grant lead document view + override, verify sponsor link title stays hidden.
      const hash = await bcrypt.hash(password, 4);
      const docLeadUser = await db.user.create({
        data: {
          name: "Scoped Doc Lead",
          email: randomUUID() + "@example.invalid",
          passwordHash: hash,
          memberships: {
            create: {
              eventId,
              roles: ["Department Lead"],
              departmentIds: [departmentId],
              overrides: [{ module: "documents", action: "view", scope: "all", effect: "allow" }],
            },
          },
        },
      });
      const docLead = request.agent(app);
      await docLead
        .post("/api/v1/auth/login")
        .set("Origin", origin)
        .send({ email: docLeadUser.email, password });
      const leadDocs = await docLead.get(base() + "/documents");
      const leadDoc = leadDocs.body.items.find(
        (d: any) => d.id === docUpload.body.id,
      );
      expect(leadDoc.links).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            module: "tasks",
            recordId: createdTask.body.id,
            recordTitle: "Clearable task",
          }),
          expect.objectContaining({
            module: "sponsors",
            recordId: datedSponsor.body.id,
            recordTitle: null,
          }),
        ]),
      );

      // Activity logs support module filter, recordId search, actor resolution, and secret redaction.
      const secretAuditRecordId = randomUUID();
      await db.auditLog.create({
        data: {
          eventId,
          actorId: docLeadUser.id,
          action: "token-check",
          module: "users",
          recordId: secretAuditRecordId,
          before: { token: "raw-token-value", status: "Active" },
          after: { passwordHash: "raw-hash-value", csrfSecret: "raw-csrf", status: "Suspended" },
        },
      });
      const actRes = await admin.get(
        base() + `/activity?module=users&q=${encodeURIComponent(secretAuditRecordId)}`,
      );
      expect(actRes.status).toBe(200);
      expect(actRes.body.items).toHaveLength(1);
      expect(actRes.body.items[0]).toMatchObject({
        actorName: "Scoped Doc Lead",
        module: "users",
        recordId: secretAuditRecordId,
        before: { token: "[REDACTED]", status: "Active" },
        after: { passwordHash: "[REDACTED]", csrfSecret: "[REDACTED]", status: "Suspended" },
      });

      // Report exports across all 7 built-in roles.
      const mkAgent = async (role: string) => {
        const u = await db.user.create({
          data: {
            name: role + " User",
            email: randomUUID() + "@example.invalid",
            passwordHash: hash,
            memberships: {
              create: {
                eventId,
                roles: [role],
                departmentIds: role === "Department Lead" ? [departmentId] : [],
              },
            },
          },
        });
        const ag = request.agent(app);
        const res = await ag
          .post("/api/v1/auth/login")
          .set("Origin", origin)
          .send({ email: u.email, password });
        expect(res.status).toBe(200);
        return ag;
      };
      const [eventAdminAg, financeAg, sponsorAg, viewerAg] = await Promise.all([
        mkAgent("Admin"),
        mkAgent("Finance Manager"),
        mkAgent("Sponsorship Manager"),
        mkAgent("Viewer"),
      ]);
      expect((await admin.get(base() + "/reports/event-overview?format=json")).status).toBe(200);
      expect((await eventAdminAg.get(base() + "/reports/budget-summary?format=json")).status).toBe(200);
      expect((await lead.get(base() + "/reports/task-progress?format=json")).status).toBe(200);
      expect((await lead.get(base() + "/reports/budget-summary?format=json")).status).toBe(403);
      expect((await financeAg.get(base() + "/reports/expense-report?format=json")).status).toBe(200);
      expect((await financeAg.get(base() + "/reports/sponsorship-pipeline?format=json")).status).toBe(403);
      expect((await sponsorAg.get(base() + "/reports/sponsorship-pipeline?format=json")).status).toBe(200);
      expect((await sponsorAg.get(base() + "/reports/expense-report?format=json")).status).toBe(403);
      expect((await volunteer.get(base() + "/reports/task-progress?format=json")).status).toBe(403);
      expect((await viewerAg.get(base() + "/reports/event-overview?format=json")).status).toBe(403);
    });
    it("supports one-time invitations, account activation and session revocation", async () => {
      const invitation = await admin
        .post(base() + "/invitations")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          email: randomUUID() + "@example.invalid",
          name: "Test invited lead",
          roles: ["Department Lead"],
          departmentIds: [departmentId],
        });
      expect(invitation.status).toBe(201);
      const token = new URL(invitation.body.url).searchParams.get("invite");
      const accept = () =>
        request(app)
          .post("/api/v1/invitations/accept")
          .set("Origin", origin)
          .send({ token, password });
      expect((await accept()).status).toBe(200);
      expect((await accept()).status).toBe(400);
      await volunteer
        .post("/api/v1/auth/revoke-sessions")
        .set("Origin", origin)
        .set("X-CSRF-Token", volunteerCsrf)
        .send({});
      expect((await volunteer.get("/api/v1/auth/me")).status).toBe(401);
      const savedOrigin = process.env.APP_ORIGIN;
      try {
        delete process.env.APP_ORIGIN;
        const missingOrigin = await admin
          .post(base() + "/tasks")
          .set("X-CSRF-Token", adminCsrf)
          .send({ title: "Should block" });
        expect(missingOrigin.status).toBe(403);
      } finally {
        process.env.APP_ORIGIN = savedOrigin;
      }
    });

    it("supports organizer profile updates, institutional email validation, duplicate blocking, and privilege escalation protection", async () => {
      const organizerEmail = `org-${randomUUID()}@example.invalid`;
      const teammateEmail = `org2-${randomUUID()}@example.invalid`;
      const pwHash = await bcrypt.hash(password, 4);
      const organizer = await db.user.create({
        data: {
          name: "Profile Organizer",
          email: organizerEmail,
          passwordHash: pwHash,
          memberships: {
            create: {
              eventId,
              roles: ["Volunteer"],
              departmentIds: [departmentId],
            },
          },
        },
      });
      const teammate = await db.user.create({
        data: {
          name: "Campus Colleague",
          email: teammateEmail,
          passwordHash: pwHash,
          memberships: {
            create: {
              eventId,
              roles: ["Viewer"],
              departmentIds: [],
            },
          },
        },
      });

      const orgAgent = request.agent(app);
      const orgLogin = await orgAgent
        .post("/api/v1/auth/login")
        .set("Origin", origin)
        .send({ email: organizerEmail, password });
      expect(orgLogin.status).toBe(200);
      const orgCsrf = orgLogin.body.csrfToken;

      const mateAgent = request.agent(app);
      const mateLogin = await mateAgent
        .post("/api/v1/auth/login")
        .set("Origin", origin)
        .send({ email: teammateEmail, password });
      expect(mateLogin.status).toBe(200);
      const mateCsrf = mateLogin.body.csrfToken;

      // View own profile & verify login email is preserved and departments hydrated.
      const meRes = await orgAgent.get("/api/v1/auth/me");
      expect(meRes.status).toBe(200);
      expect(meRes.body.user.email).toBe(organizerEmail);
      expect(meRes.body.memberships[0].departments[0].id).toBe(departmentId);

      // Update profile with mixed-case institutional email + optional phone.
      const instOne = `student.a.${randomUUID().slice(0, 8)}@gehu.ac.in`;
      const instTwo = `student.b.${randomUUID().slice(0, 8)}@gehu.ac.in`;
      const updateRes = await orgAgent
        .patch("/api/v1/profile")
        .set("Origin", origin)
        .set("X-CSRF-Token", orgCsrf)
        .send({
          name: "Profile Organizer Updated",
          phone: "+91 98765 43210",
          institutionalEmail: ` ${instOne.toUpperCase()} `,
        });
      expect(updateRes.status).toBe(200);
      expect(updateRes.body.user.name).toBe("Profile Organizer Updated");
      expect(updateRes.body.user.email).toBe(organizerEmail);
      expect(updateRes.body.user.institutionalEmail).toBe(instOne);
      expect(updateRes.body.user.institutionalEmailVerifiedAt).toBeNull();
      expect(updateRes.body.user.profileCompletion.percent).toBe(50);

      // Non-institutional email is rejected.
      const badDomain = await orgAgent
        .patch("/api/v1/profile")
        .set("Origin", origin)
        .set("X-CSRF-Token", orgCsrf)
        .send({
          name: "Profile Organizer Updated",
          institutionalEmail: "someone@gmail.com",
        });
      expect(badDomain.status).toBe(400);

      // Duplicate institutional email across accounts is rejected with 409.
      const dupRes = await mateAgent
        .patch("/api/v1/profile")
        .set("Origin", origin)
        .set("X-CSRF-Token", mateCsrf)
        .send({
          name: "Campus Colleague",
          institutionalEmail: instOne.toUpperCase(),
        });
      expect(dupRes.status).toBe(409);

      // Self-escalation via roles, departmentIds, email, or institutionalEmailVerifiedAt is blocked.
      for (const payload of [
        { name: "Hacker", roles: ["Super Admin"] },
        { name: "Hacker", departmentIds: [otherDepartmentId] },
        { name: "Hacker", email: "newlogin@gehu.ac.in" },
        {
          name: "Hacker",
          institutionalEmailVerifiedAt: new Date().toISOString(),
        },
      ]) {
        const res = await orgAgent
          .patch("/api/v1/profile")
          .set("Origin", origin)
          .set("X-CSRF-Token", orgCsrf)
          .send(payload);
        expect(res.status).toBe(403);
      }

      // Changing institutional email clears a pre-existing verification timestamp; changing only name preserves it.
      const verifiedAt = new Date("2026-12-10T10:00:00Z");
      await db.user.update({
        where: { id: organizer.id },
        data: { institutionalEmailVerifiedAt: verifiedAt },
      });
      const keepVerified = await orgAgent
        .patch("/api/v1/profile")
        .set("Origin", origin)
        .set("X-CSRF-Token", orgCsrf)
        .send({
          name: "Profile Name Only",
          phone: "+91 98765 43210",
          institutionalEmail: instOne,
        });
      expect(keepVerified.status).toBe(200);
      expect(keepVerified.body.user.institutionalEmailVerifiedAt).toBe(
        verifiedAt.toISOString(),
      );
      const resetVerified = await orgAgent
        .patch("/api/v1/profile")
        .set("Origin", origin)
        .set("X-CSRF-Token", orgCsrf)
        .send({
          name: "Profile Name Only",
          institutionalEmail: instTwo,
        });
      expect(resetVerified.status).toBe(200);
      expect(resetVerified.body.user.institutionalEmailVerifiedAt).toBeNull();

      // Verify Viewer cannot view user directory or another user's avatar.
      expect((await mateAgent.get(base() + "/users")).status).toBe(403);
      expect(
        (
          await mateAgent.get(
            base() + `/users/${organizer.id}/avatar`,
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await mateAgent
            .delete(base() + `/users/${organizer.id}/avatar`)
            .set("Origin", origin)
            .set("X-CSRF-Token", mateCsrf)
        ).status,
      ).toBe(403);
      expect(teammate.id).toBeTruthy();
    });

    it("enforces secure private avatar upload, content verification, replacement cleanup, and storage isolation", async () => {
      const pngBuf = Buffer.alloc(32);
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(
        pngBuf,
        0,
      );
      pngBuf.writeUInt32BE(13, 8);
      pngBuf.write("IHDR", 12, "ascii");
      pngBuf.writeUInt32BE(64, 16);
      pngBuf.writeUInt32BE(64, 20);
      pngBuf[24] = 8;
      pngBuf[25] = 2;

      const jpegBuf = Buffer.from([
        0xff, 0xd8,
        0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x40, 0x00, 0x40, 0x01, 0x01, 0x11, 0x00,
        0xff, 0xd9,
      ]);

      const smallPng = Buffer.from(pngBuf);
      smallPng.writeUInt32BE(16, 16);
      smallPng.writeUInt32BE(16, 20);

      // Reject forged HTML/SVG/undersized uploads.
      const fakePng = await admin
        .post("/api/v1/profile/avatar")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .attach("avatar", Buffer.from("<html><script>alert(1)</script></html>"), {
          filename: "evil.png",
          contentType: "image/png",
        });
      expect(fakePng.status).toBe(400);

      const svgUpload = await admin
        .post("/api/v1/profile/avatar")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .attach("avatar", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), {
          filename: "evil.svg",
          contentType: "image/svg+xml",
        });
      expect(svgUpload.status).toBe(400);

      const tinyUpload = await admin
        .post("/api/v1/profile/avatar")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .attach("avatar", smallPng, {
          filename: "tiny.png",
          contentType: "image/png",
        });
      expect(tinyUpload.status).toBe(400);

      // Upload valid PNG avatar and verify headers + private disk storage + no avatarKey leak.
      const up1 = await admin
        .post("/api/v1/profile/avatar")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .attach("avatar", pngBuf, {
          filename: "avatar.png",
          contentType: "image/png",
        });
      expect(up1.status).toBe(200);
      expect(up1.body.user.hasAvatar).toBe(true);
      expect(up1.body.user.avatarKey).toBeUndefined();
      const adminId = up1.body.user.id as string;

      const adminDb1 = await db.user.findUniqueOrThrow({
        where: { id: adminId },
        select: { avatarKey: true, avatarMimeType: true },
      });
      expect(adminDb1.avatarKey).toBeTruthy();
      expect(adminDb1.avatarMimeType).toBe("image/png");
      const storageRoot = path.resolve(
        process.env.PRIVATE_STORAGE_PATH || ".data/documents",
      );
      const avatarDir = process.env.AVATAR_STORAGE_PATH
        ? path.resolve(process.env.AVATAR_STORAGE_PATH)
        : path.resolve(storageRoot, "..", "avatars");
      expect(existsSync(path.join(avatarDir, adminDb1.avatarKey!))).toBe(true);

      const read1 = await admin.get("/api/v1/profile/avatar");
      expect(read1.status).toBe(200);
      expect(read1.headers["content-type"]).toContain("image/png");
      expect(read1.headers["x-content-type-options"]).toBe("nosniff");
      expect(Buffer.compare(read1.body, pngBuf)).toBe(0);

      // Arbitrary key / document ID cannot be read via avatar endpoints.
      const arbitraryKeyRes = await admin.get(
        base() + `/users/${adminDb1.avatarKey}/avatar`,
      );
      expect(arbitraryKeyRes.status).toBe(404);

      // Replace avatar with JPEG and verify superseded PNG is removed from disk.
      const up2 = await admin
        .post("/api/v1/profile/avatar")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .attach("avatar", jpegBuf, {
          filename: "avatar.jpg",
          contentType: "image/jpeg",
        });
      expect(up2.status).toBe(200);
      const adminDb2 = await db.user.findUniqueOrThrow({
        where: { id: adminId },
        select: { avatarKey: true, avatarMimeType: true },
      });
      expect(adminDb2.avatarKey).not.toBe(adminDb1.avatarKey);
      expect(adminDb2.avatarMimeType).toBe("image/jpeg");
      expect(existsSync(path.join(avatarDir, adminDb1.avatarKey!))).toBe(false);
      expect(existsSync(path.join(avatarDir, adminDb2.avatarKey!))).toBe(true);

      // Audit logs record avatar update without leaking avatarKey.
      const logs = await admin.get(base() + "/activity?module=profile");
      expect(logs.status).toBe(200);
      expect(
        logs.body.items.some((l: any) => l.action === "avatar updated"),
      ).toBe(true);
      expect(JSON.stringify(logs.body.items)).not.toContain(adminDb2.avatarKey!);

      // Remove avatar and confirm file deleted and GET returns 404.
      const del = await admin
        .delete("/api/v1/profile/avatar")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf);
      expect(del.status).toBe(200);
      expect(del.body.user.hasAvatar).toBe(false);
      expect(existsSync(path.join(avatarDir, adminDb2.avatarKey!))).toBe(false);
      expect((await admin.get("/api/v1/profile/avatar")).status).toBe(404);

      // Admin can upload and remove another event member's avatar via /events/:eventId/users/:id/avatar.
      const memberRes = await db.membership.findFirstOrThrow({
        where: { eventId, NOT: { userId: adminId } },
      });
      const adminUploadMember = await admin
        .post(base() + `/users/${memberRes.userId}/avatar`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .attach("avatar", pngBuf, {
          filename: "member.png",
          contentType: "image/png",
        });
      expect(adminUploadMember.status).toBe(200);
      expect(adminUploadMember.body.user.hasAvatar).toBe(true);
      const adminReadMember = await admin.get(
        base() + `/users/${memberRes.userId}/avatar`,
      );
      expect(adminReadMember.status).toBe(200);
      const adminDeleteMember = await admin
        .delete(base() + `/users/${memberRes.userId}/avatar`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf);
      expect(adminDeleteMember.status).toBe(200);
    });

    it("enforces institutional invitation onboarding, resend rotation, duplicate/expired/revoked rejection, and delivery fallback semantics", async () => {
      clearCapturedMail();
      const instEmail = `invitee.${randomUUID().slice(0, 8)}@gehu.ac.in`;

      // Unauthorized users cannot issue or resend invitations.
      expect(
        (
          await lead
            .post(base() + "/invitations")
            .set("Origin", origin)
            .set("X-CSRF-Token", leadCsrf)
            .send({
              email: instEmail,
              name: "Nope",
              roles: ["Volunteer"],
              departmentIds: [departmentId],
            })
        ).status,
      ).toBe(403);

      // Enforcing REQUIRE_INSTITUTIONAL_INVITES=true blocks non-institutional invite emails cleanly.
      const prevEnforce = process.env.REQUIRE_INSTITUTIONAL_INVITES;
      try {
        process.env.REQUIRE_INSTITUTIONAL_INVITES = "true";
        const nonInst = await admin
          .post(base() + "/invitations")
          .set("Origin", origin)
          .set("X-CSRF-Token", adminCsrf)
          .send({
            email: "external@gmail.com",
            name: "External Guest",
            roles: ["Viewer"],
            departmentIds: [],
          });
        expect(nonInst.status).toBe(400);
      } finally {
        if (prevEnforce === undefined) delete process.env.REQUIRE_INSTITUTIONAL_INVITES;
        else process.env.REQUIRE_INSTITUTIONAL_INVITES = prevEnforce;
      }

      // Issue valid institutional email invitation.
      const invRes = await admin
        .post(base() + "/invitations")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          email: instEmail.toUpperCase(),
          name: "Campus Volunteer",
          roles: ["Volunteer"],
          departmentIds: [departmentId],
        });
      expect(invRes.status).toBe(201);
      expect(invRes.body.deliveryStatus).toBe("captured");
      const firstToken = new URL(invRes.body.url).searchParams.get("invite")!;

      // Token is stored hashed in PostgreSQL, never plaintext.
      const invRow = await db.invitation.findFirstOrThrow({
        where: { eventId, email: instEmail },
      });
      expect(invRow.tokenHash).toBe(sha256Hex(firstToken));
      expect(invRow.tokenHash).not.toBe(firstToken);

      // Duplicate active pending invitation is blocked with 409.
      const dupInv = await admin
        .post(base() + "/invitations")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          email: instEmail,
          name: "Duplicate",
          roles: ["Volunteer"],
          departmentIds: [departmentId],
        });
      expect(dupInv.status).toBe(409);

      // Preview returns masked metadata (and does not expose email on invalid/malformed tokens).
      const badPreview = await request(app).get(
        "/api/v1/invitations/preview?token=short",
      );
      expect(badPreview.status).toBe(400);
      const unknownPreview = await request(app).get(
        `/api/v1/invitations/preview?token=${"b".repeat(64)}`,
      );
      expect(unknownPreview.status).toBe(404);
      expect(JSON.stringify(unknownPreview.body)).not.toContain(instEmail);

      // Resending rotates token so old link stops working immediately.
      const resendRes = await admin
        .post(base() + `/invitations/${invRow.id}/resend`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({});
      expect(resendRes.status).toBe(200);
      const rotatedToken = new URL(resendRes.body.url).searchParams.get(
        "invite",
      )!;
      expect(rotatedToken).not.toBe(firstToken);
      expect(
        (
          await request(app)
            .post("/api/v1/invitations/accept")
            .set("Origin", origin)
            .send({ token: firstToken, password })
        ).status,
      ).toBe(400);

      const previewOk = await request(app).get(
        `/api/v1/invitations/preview?token=${rotatedToken}`,
      );
      expect(previewOk.status).toBe(200);
      expect(previewOk.body.institutionalVerifiedOnAccept).toBe(true);
      expect(previewOk.body.maskedEmail).toContain("***@gehu.ac.in");

      // Concurrent double redemption allows only one winner.
      const [acceptA, acceptB] = await Promise.all([
        request(app)
          .post("/api/v1/invitations/accept")
          .set("Origin", origin)
          .send({ token: rotatedToken, password }),
        request(app)
          .post("/api/v1/invitations/accept")
          .set("Origin", origin)
          .send({ token: rotatedToken, password }),
      ]);
      const statuses = [acceptA.status, acceptB.status].sort();
      expect(statuses[0]).toBe(200);
      expect([400, 409]).toContain(statuses[1]);

      // Invited organizer now has verified institutionalEmail & scoped Volunteer access only.
      const newOrgAgent = request.agent(app);
      const loginOk = await newOrgAgent
        .post("/api/v1/auth/login")
        .set("Origin", origin)
        .send({ email: instEmail, password });
      expect(loginOk.status).toBe(200);
      expect(loginOk.body.user.institutionalEmail).toBe(instEmail);
      expect(loginOk.body.user.institutionalEmailVerifiedAt).toBeTruthy();
      expect((await newOrgAgent.get(base() + "/budget")).status).toBe(403);
      expect((await newOrgAgent.get(base() + `/tasks/${taskId}`)).status).toBe(
        404,
      );

      // Accepted invitation cannot be resent or revoked.
      expect(
        (
          await admin
            .post(base() + `/invitations/${invRow.id}/resend`)
            .set("Origin", origin)
            .set("X-CSRF-Token", adminCsrf)
            .send({})
        ).status,
      ).toBe(409);

      // Manual / skipped delivery does NOT falsely mark institutional email verified on accept.
      const prevMail = process.env.MAIL_PROVIDER;
      let manualUrl = "";
      const manualEmail = `manual.${randomUUID().slice(0, 8)}@gehu.ac.in`;
      try {
        process.env.MAIL_PROVIDER = "disabled";
        const manInv = await admin
          .post(base() + "/invitations")
          .set("Origin", origin)
          .set("X-CSRF-Token", adminCsrf)
          .send({
            email: manualEmail,
            name: "Manual Fallback",
            roles: ["Viewer"],
            departmentIds: [],
          });
        expect(manInv.status).toBe(201);
        expect(manInv.body.deliveryStatus).toBe("skipped");
        manualUrl = manInv.body.url;
      } finally {
        if (prevMail === undefined) delete process.env.MAIL_PROVIDER;
        else process.env.MAIL_PROVIDER = prevMail;
      }
      const manualToken = new URL(manualUrl).searchParams.get("invite")!;
      expect(
        (
          await request(app)
            .post("/api/v1/invitations/accept")
            .set("Origin", origin)
            .send({ token: manualToken, password })
        ).status,
      ).toBe(200);
      const manualUser = await db.user.findUniqueOrThrow({
        where: { email: manualEmail },
      });
      expect(manualUser.institutionalEmail).toBe(manualEmail);
      expect(manualUser.institutionalEmailVerifiedAt).toBeNull();

      // Expired and revoked invitations fail preview & accept cleanly, and mail failures allow resend.
      const expEmail = `expired.${randomUUID().slice(0, 8)}@gehu.ac.in`;
      try {
        setMailTransportForTests(async () => ({
          status: "failed",
          provider: "smtp",
          error: "SMTP timeout",
        }));
        const failedInv = await admin
          .post(base() + "/invitations")
          .set("Origin", origin)
          .set("X-CSRF-Token", adminCsrf)
          .send({
            email: expEmail,
            name: "Retryable Invite",
            roles: ["Viewer"],
            departmentIds: [],
          });
        expect(failedInv.status).toBe(201);
        expect(failedInv.body.deliveryStatus).toBe("failed");
      } finally {
        setMailTransportForTests(null);
      }
      const expRow = await db.invitation.findFirstOrThrow({
        where: { eventId, email: expEmail },
      });
      await db.invitation.update({
        where: { id: expRow.id },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });
      const resendExpired = await admin
        .post(base() + `/invitations/${expRow.id}/resend`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({});
      expect(resendExpired.status).toBe(200);
      expect(resendExpired.body.deliveryStatus).toBe("captured");

      expect(
        (
          await admin
            .post(base() + `/invitations/${expRow.id}/revoke`)
            .set("Origin", origin)
            .set("X-CSRF-Token", adminCsrf)
            .send({})
        ).status,
      ).toBe(200);
      const revokedToken = new URL(resendExpired.body.url).searchParams.get(
        "invite",
      )!;
      expect(
        (
          await request(app).get(
            `/api/v1/invitations/preview?token=${revokedToken}`,
          )
        ).status,
      ).toBe(410);
      expect(
        (
          await request(app)
            .post("/api/v1/invitations/accept")
            .set("Origin", origin)
            .send({ token: revokedToken, password })
        ).status,
      ).toBe(400);

      // List endpoint filters by Pending/Accepted/Expired/Revoked cleanly.
      const revokedList = await admin.get(
        base() + "/invitations?status=revoked",
      );
      expect(revokedList.status).toBe(200);
      expect(
        revokedList.body.items.some((i: any) => i.id === expRow.id && i.status === "Revoked"),
      ).toBe(true);
      clearCapturedMail();
    });

    it("supports institutional email verification tokens with resend cooldown, email-change invalidation, delivery failure handling, and concurrency safety", async () => {
      clearCapturedMail();
      const loginEmail = `verif-${randomUUID().slice(0, 8)}@example.invalid`;
      const instA = `student.${randomUUID().slice(0, 8)}@gehu.ac.in`;
      const instB = `student.${randomUUID().slice(0, 8)}@gehu.ac.in`;
      const pwHash = await bcrypt.hash(password, 4);
      const user = await db.user.create({
        data: {
          name: "Verify Me",
          email: loginEmail,
          institutionalEmail: instA,
          passwordHash: pwHash,
          memberships: {
            create: { eventId, roles: ["Viewer"], departmentIds: [] },
          },
        },
      });
      const agent = request.agent(app);
      const loginRes = await agent
        .post("/api/v1/auth/login")
        .set("Origin", origin)
        .send({ email: loginEmail, password });
      const csrf = loginRes.body.csrfToken;

      // Failure during mail send revokes the dead token and returns 503 safely.
      try {
        setMailTransportForTests(async () => ({
          status: "failed",
          provider: "smtp",
          error: "SMTP unreachable",
        }));
        const failSend = await agent
          .post("/api/v1/profile/institutional-email/send-verification")
          .set("Origin", origin)
          .set("X-CSRF-Token", csrf)
          .send({});
        expect(failSend.status).toBe(503);
      } finally {
        setMailTransportForTests(null);
      }

      // Reset cooldown timestamp in test DB to retry cleanly.
      await db.emailVerificationToken.updateMany({
        where: { userId: user.id },
        data: { createdAt: new Date(Date.now() - 120_000) },
      });

      const sendOk = await agent
        .post("/api/v1/profile/institutional-email/send-verification")
        .set("Origin", origin)
        .set("X-CSRF-Token", csrf)
        .send({});
      expect(sendOk.status).toBe(200);
      expect(sendOk.body.token).toBeUndefined();

      // Immediate resend hits per-user cooldown 429.
      const sendFast = await agent
        .post("/api/v1/profile/institutional-email/send-verification")
        .set("Origin", origin)
        .set("X-CSRF-Token", csrf)
        .send({});
      expect(sendFast.status).toBe(429);

      const mails1 = getCapturedMail().filter((m) => m.to === instA);
      expect(mails1.length).toBeGreaterThanOrEqual(1);
      const tokenMatch1 = mails1[mails1.length - 1].text.match(
        /verifyEmail=([0-9a-f]{64})/,
      );
      expect(tokenMatch1).toBeTruthy();
      const rawToken1 = tokenMatch1![1];

      // Changing institutional email invalidates the previous verification token cleanly.
      const changeRes = await agent
        .patch("/api/v1/profile")
        .set("Origin", origin)
        .set("X-CSRF-Token", csrf)
        .send({ name: "Verify Me", institutionalEmail: instB });
      expect(changeRes.status).toBe(200);
      expect(
        (
          await request(app)
            .post("/api/v1/auth/verify-institutional-email")
            .set("Origin", origin)
            .send({ token: rawToken1 })
        ).status,
      ).toBe(400);

      // Clear cooldown, send verification for instB, and verify concurrent double redemption is atomic.
      await db.emailVerificationToken.updateMany({
        where: { userId: user.id },
        data: { createdAt: new Date(Date.now() - 120_000) },
      });
      const sendB = await agent
        .post("/api/v1/profile/institutional-email/send-verification")
        .set("Origin", origin)
        .set("X-CSRF-Token", csrf)
        .send({});
      expect(sendB.status).toBe(200);
      const mailsB = getCapturedMail().filter((m) => m.to === instB);
      const rawTokenB = mailsB[mailsB.length - 1].text.match(
        /verifyEmail=([0-9a-f]{64})/,
      )![1];

      const [v1, v2] = await Promise.all([
        request(app)
          .post("/api/v1/auth/verify-institutional-email")
          .set("Origin", origin)
          .send({ token: rawTokenB }),
        request(app)
          .post("/api/v1/auth/verify-institutional-email")
          .set("Origin", origin)
          .send({ token: rawTokenB }),
      ]);
      const vStatuses = [v1.status, v2.status].sort();
      expect(vStatuses[0]).toBe(200);
      expect([400, 409]).toContain(vStatuses[1]);

      // Replay fails cleanly and user profile now shows Verified.
      expect(
        (
          await request(app)
            .post("/api/v1/auth/verify-institutional-email")
            .set("Origin", origin)
            .send({ token: rawTokenB })
        ).status,
      ).toBe(400);
      const profileAfter = await agent.get("/api/v1/profile");
      expect(profileAfter.status).toBe(200);
      expect(profileAfter.body.user.institutionalEmail).toBe(instB);
      expect(profileAfter.body.user.institutionalEmailVerifiedAt).toBeTruthy();

      // Existing non-institutional Admin regression: admin can still log in cleanly without institutional email.
      expect((await admin.get("/api/v1/auth/me")).status).toBe(200);
      clearCapturedMail();
    });

    it("supports task priorities, My Tasks authorization, dependency redaction, combined filters, workload analytics, and optimistic concurrency", async () => {
      const volEmail = `u2vol-${randomUUID().slice(0, 8)}@example.invalid`;
      const volHash = await bcrypt.hash(password, 4);
      const volUser = await db.user.create({
        data: {
          name: "U2 Volunteer",
          email: volEmail,
          passwordHash: volHash,
          memberships: {
            create: { eventId, roles: ["Volunteer"], departmentIds: [] },
          },
        },
      });
      const volAg = request.agent(app);
      const volLogin = await volAg
        .post("/api/v1/auth/login")
        .set("Origin", origin)
        .send({ email: volEmail, password });
      expect(volLogin.status).toBe(200);
      const volCsrf = volLogin.body.csrfToken;

      // Also create a second isolated event that none of our test actors should access blindly.
      const otherEvent = await db.event.create({
        data: {
          name: "Isolated Other Event",
          startDate: "2027-03-01",
          endDate: "2027-03-03",
        },
      });
      const otherEventTask = await db.task.create({
        data: {
          eventId: otherEvent.id,
          title: "Cross-event secret task",
          assignedUserId: volUser.id,
          status: "Not started",
          priority: "Critical",
        },
      });

      // Create overdue Critical task assigned to volUser inside lead's department + unfinished restricted prerequisite in otherDepartmentId.
      const restrictedPrereq = await admin
        .post(base() + "/tasks")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          title: "Secret Finance Prerequisite",
          phase: "Finance",
          departmentId: otherDepartmentId,
          status: "In progress",
          priority: "High",
          dateBasis: "Fixed",
          fixedDate: "2020-01-01",
        });
      // Phase enum check: Finance isn't a phase enum; use "Setup" cleanly.
      expect(restrictedPrereq.status).toBe(400);

      const prereqRes = await admin
        .post(base() + "/tasks")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          title: "Restricted Prerequisite Task",
          phase: "Setup",
          departmentId: otherDepartmentId,
          status: "In progress",
          priority: "High",
          dateBasis: "Fixed",
          fixedDate: "2020-01-05",
        });
      expect(prereqRes.status).toBe(201);
      const prereqId = prereqRes.body.id;

      const myCritRes = await admin
        .post(base() + "/tasks")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          title: "Critical Blocked Volunteer Task",
          phase: "Readiness",
          departmentId,
          assignedUserId: volUser.id,
          status: "Not started",
          priority: "Critical",
          dateBasis: "Fixed",
          fixedDate: "2020-01-02",
        });
      expect(myCritRes.status).toBe(201);
      expect(myCritRes.body.priority).toBe("Critical");

      // Invalid priority rejected by schema.
      expect(
        (
          await admin
            .post(base() + "/tasks")
            .set("Origin", origin)
            .set("X-CSRF-Token", adminCsrf)
            .send({
              title: "Bad priority",
              phase: "Setup",
              status: "Not started",
              priority: "SuperUrgent",
              dateBasis: "Fixed",
            })
        ).status,
      ).toBe(400);

      // Attach unfinished prerequisite (keeps status = "Not started", sets isBlocked + isCriticalBlocked).
      const depAdd = await admin
        .post(base() + `/tasks/${myCritRes.body.id}/dependencies`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({ dependsOnId: prereqId });
      expect(depAdd.status).toBe(200);

      // Volunteer reads My Tasks: sees own Critical+Blocked task, never sees otherEventTask, AND dependency title is redacted!
      const volMine = await volAg.get(
        base() + "/tasks?mine=true&priority=Critical&overdue=true&blocked=true&sortBy=priority",
      );
      expect(volMine.status).toBe(200);
      expect(volMine.body.items).toHaveLength(1);
      const volTask = volMine.body.items[0];
      expect(volTask.id).toBe(myCritRes.body.id);
      expect(volTask.status).toBe("Not started"); // Status never auto-changed
      expect(volTask.isBlocked).toBe(true);
      expect(volTask.isCriticalBlocked).toBe(true);
      expect(volTask.unresolvedDependencyCount).toBe(1);
      expect(volTask.dependencies[0].dependsOn.title).toBeNull();
      expect(volTask.dependencies[0].dependsOn.restricted).toBe(true);
      expect(volTask.blockedReason).not.toContain("Restricted Prerequisite Task");
      expect(
        JSON.stringify(volMine.body.items),
      ).not.toContain(otherEventTask.title);

      // Cross-event access blocked.
      expect(
        (await volAg.get(`/api/v1/events/${otherEvent.id}/tasks?mine=true`))
          .status,
      ).toBe(403);

      // Volunteer cannot escalate permissions or change priority on their task.
      expect(
        (
          await volAg
            .patch(base() + `/tasks/${volTask.id}`)
            .set("Origin", origin)
            .set("X-CSRF-Token", volCsrf)
            .send({ version: volTask.version, priority: "Low" })
        ).status,
      ).toBe(403);

      // Volunteer CAN update task progress cleanly without hitting priority validation errors, and stale version still 409s.
      const volProgressOk = await volAg
        .patch(base() + `/tasks/${volTask.id}`)
        .set("Origin", origin)
        .set("X-CSRF-Token", volCsrf)
        .send({ version: volTask.version, status: "In progress" });
      expect(volProgressOk.status).toBe(200);
      expect(volProgressOk.body.status).toBe("In progress");
      expect(
        (
          await volAg
            .patch(base() + `/tasks/${volTask.id}`)
            .set("Origin", origin)
            .set("X-CSRF-Token", volCsrf)
            .send({ version: volTask.version, status: "Completed" })
        ).status,
      ).toBe(409);

      // Super Admin sees full prerequisite title and updates priority -> Low -> generates U3 audit domainEvents!
      const adminView = await admin.get(base() + `/tasks/${volTask.id}`);
      expect(adminView.status).toBe(200);
      expect(adminView.body.dependencies[0].dependsOn.title).toBe(
        "Restricted Prerequisite Task",
      );
      const adminPriorityPatch = await admin
        .patch(base() + `/tasks/${volTask.id}`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({ version: adminView.body.version, priority: "Low" });
      expect(adminPriorityPatch.status).toBe(200);
      expect(adminPriorityPatch.body.priority).toBe("Low");

      const taskAudit = await admin.get(base() + `/activity?module=tasks&q=${volTask.id}`);
      expect(taskAudit.status).toBe(200);
      expect(
        taskAudit.body.items.some((a: any) =>
          Array.isArray(a.after?.domainEvents) &&
          a.after.domainEvents.includes("priority_changed"),
        ),
      ).toBe(true);

      // Completed task exclusion & personalized dashboard + department-scoped workload metrics.
      const compTask = await admin
        .post(base() + "/tasks")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          title: "Completed Historical Task",
          phase: "Closeout",
          departmentId,
          assignedUserId: volUser.id,
          status: "Completed",
          priority: "High",
          dateBasis: "Fixed",
          fixedDate: "2020-01-01",
        });
      expect(compTask.status).toBe(201);
      expect(compTask.body.isOverdue).toBe(false);

      const volDash = await volAg.get(base() + "/dashboard");
      expect(volDash.status).toBe(200);
      expect(volDash.body.myTaskSummary).toMatchObject({
        open: 1,
        overdue: 1,
        blocked: 1,
        completed: 1,
      });
      expect(volDash.body.budget).toBeUndefined();
      expect(volDash.body.taskWorkload).toBeUndefined();

      const leadDash = await lead.get(base() + "/dashboard");
      expect(leadDash.status).toBe(200);
      expect(leadDash.body.taskWorkload.departments).toHaveLength(1);
      expect(leadDash.body.taskWorkload.departments[0].departmentId).toBe(
        departmentId,
      );
      expect(leadDash.body.budget).toBeUndefined();

      // Combined pagination + export CSV contains priority & classification.
      const paged = await admin.get(base() + "/tasks?page=1&limit=1&sortBy=deadline");
      expect(paged.status).toBe(200);
      expect(paged.body.items).toHaveLength(1);
      expect(paged.body.total).toBeGreaterThanOrEqual(3);

      const csvRes = await admin.get(base() + "/tasks/export");
      expect(csvRes.status).toBe(200);
      expect(csvRes.text).toContain('"priority","status"');
      expect(csvRes.text).toContain("Critical Blocked Volunteer Task");
    });

    it("enforces U3 task notifications, reassignment safety, reminders, announcements RBAC, and outbox retries", async () => {
      const hash = await bcrypt.hash(password, 4);

      // Create two volunteers in separate departments + second isolated event
      const volTechUser = await db.user.create({
        data: {
          name: "Tech Volunteer U3",
          email: `vol-tech-${randomUUID()}@example.invalid`,
          passwordHash: hash,
          memberships: {
            create: { eventId, roles: ["Volunteer"], departmentIds: [departmentId] },
          },
        },
      });
      const volOtherUser = await db.user.create({
        data: {
          name: "Finance Volunteer U3",
          email: `vol-fin-${randomUUID()}@example.invalid`,
          passwordHash: hash,
          memberships: {
            create: { eventId, roles: ["Volunteer"], departmentIds: [otherDepartmentId] },
          },
        },
      });
      const secondEvent = await db.event.create({
        data: {
          name: "Other Event U3",
          theme: "Isolation",
          format: "Online",
          startDate: "2027-04-01",
          endDate: "2027-04-02",
        },
      });
      await db.membership.create({
        data: { eventId: secondEvent.id, userId: volTechUser.id, roles: ["Volunteer"], departmentIds: [] },
      });

      const volTechAgent = request.agent(app);
      const volOtherAgent = request.agent(app);
      const techLogin = await volTechAgent
        .post("/api/v1/auth/login")
        .set("Origin", origin)
        .send({ email: volTechUser.email, password });
      expect(techLogin.status).toBe(200);
      const volTechCsrf = techLogin.body.csrfToken;

      const otherLogin = await volOtherAgent
        .post("/api/v1/auth/login")
        .set("Origin", origin)
        .send({ email: volOtherUser.email, password });
      expect(otherLogin.status).toBe(200);
      const volOtherCsrf = otherLogin.body.csrfToken;

      // Also assign leadUserId on departmentId so Critical/Completed/Blocked reach Department Lead cleanly
      const leadUser = await db.user.findFirstOrThrow({
        where: { memberships: { some: { eventId, roles: { has: "Department Lead" } } } },
      });
      await db.department.update({
        where: { id: departmentId },
        data: { leadUserId: leadUser.id },
      });

      // 1. Admin creates prerequisite task + Critical assigned task -> outbox delivers task_assigned + task_critical
      const prereqRes = await admin
        .post(base() + "/tasks")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          title: "U3 Prerequisite Power",
          description: "Install generator",
          phase: "Setup",
          departmentId,
          dateBasis: "Fixed",
          fixedDate: "2027-02-20",
          status: "Not started",
          priority: "High",
        });
      expect(prereqRes.status).toBe(201);

      const u3TaskRes = await admin
        .post(base() + "/tasks")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          title: "U3 Critical Stage Audio",
          description: "Test sound desk",
          phase: "Finale",
          departmentId,
          assignedUserId: volTechUser.id,
          dateBasis: "Fixed",
          fixedDate: "2027-02-25",
          status: "Not started",
          priority: "Critical",
        });
      expect(u3TaskRes.status).toBe(201);
      const u3Task = u3TaskRes.body;

      // Block via dependency -> then unblock via dependency completion
      const depAdd = await admin
        .post(`${base()}/tasks/${u3Task.id}/dependencies`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({ dependsOnId: prereqRes.body.id });
      expect(depAdd.status).toBe(200);

      // Update deadline
      const patchedTask = await admin
        .patch(`${base()}/tasks/${u3Task.id}`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          version: u3Task.version,
          fixedDate: "2027-02-24",
        });
      expect(patchedTask.status).toBe(200);

      // Complete prerequisite -> unblocks u3Task automatically
      const completePrereq = await admin
        .patch(`${base()}/tasks/${prereqRes.body.id}`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          version: prereqRes.body.version,
          status: "Completed",
        });
      expect(completePrereq.status).toBe(200);

      // Drain outbox synchronously for deterministic test verification
      await processNotificationOutbox({ eventId });

      const volInbox = await volTechAgent.get(`${base()}/notifications?category=tasks&limit=50`);
      expect(volInbox.status).toBe(200);
      const volTypes = volInbox.body.items.map((n: any) => n.type);
      expect(volTypes).toContain("task_assigned");
      expect(volTypes).toContain("task_critical");
      expect(volTypes).toContain("task_blocked");
      expect(volTypes).toContain("task_deadline_changed");
      expect(volTypes).toContain("task_unblocked");

      // Department lead received Critical & Blocked notifications
      const leadInbox = await lead.get(`${base()}/notifications?category=tasks&limit=50`);
      expect(leadInbox.status).toBe(200);
      expect(leadInbox.body.items.some((n: any) => n.type === "task_critical")).toBe(true);
      expect(leadInbox.body.items.some((n: any) => n.type === "task_blocked")).toBe(true);

      // Cross-user isolation & ownership checks
      const firstNotifId = volInbox.body.items[0].id;
      const otherMark = await volOtherAgent
        .patch(`${base()}/notifications/${firstNotifId}/read`)
        .set("Origin", origin)
        .set("X-CSRF-Token", volOtherCsrf);
      expect(otherMark.status).toBe(404);

      // Cross-event isolation: volTech accessing from secondEvent cannot see event1 notifications
      const secondEventInbox = await volTechAgent.get(
        `/api/v1/events/${secondEvent.id}/notifications`,
      );
      expect(secondEventInbox.status).toBe(200);
      expect(secondEventInbox.body.items).toHaveLength(0);
      const crossEventMark = await volTechAgent
        .patch(`/api/v1/events/${secondEvent.id}/notifications/${firstNotifId}/read`)
        .set("Origin", origin)
        .set("X-CSRF-Token", volTechCsrf);
      expect(crossEventMark.status).toBe(404);

      // Mark read + unread-count check
      const unreadBefore = await volTechAgent.get(`${base()}/notifications/unread-count`);
      expect(unreadBefore.body.count).toBeGreaterThanOrEqual(5);
      const markOne = await volTechAgent
        .patch(`${base()}/notifications/${firstNotifId}/read`)
        .set("Origin", origin)
        .set("X-CSRF-Token", volTechCsrf);
      expect(markOne.status).toBe(200);
      const unreadAfterOne = await volTechAgent.get(`${base()}/notifications/unread-count`);
      expect(unreadAfterOne.body.count).toBe(unreadBefore.body.count - 1);

      // 2. Reassignment revokes old Volunteer link access dynamically
      const reassignRes = await admin
        .patch(`${base()}/tasks/${u3Task.id}`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          version: patchedTask.body.version,
          assignedUserId: volOtherUser.id,
        });
      expect(reassignRes.status).toBe(200);
      await processNotificationOutbox({ eventId });

      const volInboxAfterReassign = await volTechAgent.get(`${base()}/notifications?limit=50`);
      const u3NotifForFormer = volInboxAfterReassign.body.items.find(
        (n: any) => n.type === "task_assigned" || n.type === "task_critical",
      );
      expect(u3NotifForFormer.entityAccessible).toBe(false);
      expect(u3NotifForFormer.entityId).toBeNull();
      expect(u3NotifForFormer.body).toBe("You no longer have access to view details for this task.");

      // Opening task endpoint directly also denies access
      expect((await volTechAgent.get(`${base()}/tasks/${u3Task.id}`)).status).toBe(404);

      // New assignee received task_reassigned
      const newAssigneeInbox = await volOtherAgent.get(`${base()}/notifications?limit=20`);
      expect(
        newAssigneeInbox.body.items.some(
          (n: any) => n.type === "task_reassigned" && n.entityId === u3Task.id && n.entityAccessible,
        ),
      ).toBe(true);

      // Mark all read for volTech
      const markAllRes = await volTechAgent
        .post(`${base()}/notifications/mark-all-read`)
        .set("Origin", origin)
        .set("X-CSRF-Token", volTechCsrf);
      expect(markAllRes.status).toBe(200);
      expect((await volTechAgent.get(`${base()}/notifications/unread-count`)).body.count).toBe(0);

      // 3. Deadline reminders: idempotency, critical+overdue, and deadline-change re-evaluation
      const reminderNow = new Date("2027-02-26T10:00:00Z"); // Past 2027-02-24 in Asia/Kolkata
      const rem1 = await evaluateDeadlineReminders({ eventId, now: reminderNow });
      expect(rem1.created).toBeGreaterThanOrEqual(1);
      const rem2 = await evaluateDeadlineReminders({ eventId, now: reminderNow });
      expect(rem2.created).toBe(0);

      const newAssigneeReminders = await volOtherAgent.get(
        `${base()}/notifications?category=reminders`,
      );
      expect(
        newAssigneeReminders.body.items.some(
          (n: any) => n.type === "task_reminder_critical_overdue" && n.entityId === u3Task.id,
        ),
      ).toBe(true);

      // Move deadline to tomorrow -> reminder window updates cleanly
      const updatedForTomorrow = await admin
        .patch(`${base()}/tasks/${u3Task.id}`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          version: reassignRes.body.version,
          fixedDate: "2027-02-27",
        });
      expect(updatedForTomorrow.status).toBe(200);
      const rem3 = await evaluateDeadlineReminders({ eventId, now: reminderNow });
      expect(rem3.created).toBeGreaterThanOrEqual(1);

      // 4. Preferences + Announcements RBAC, XSS safety, and Urgent bypass
      const prefRes = await volOtherAgent
        .patch(`${base()}/notification-preferences`)
        .set("Origin", origin)
        .set("X-CSRF-Token", volOtherCsrf)
        .send({ announcements: false });
      expect(prefRes.status).toBe(200);
      expect(prefRes.body.announcements).toBe(false);

      // Volunteer cannot create announcements
      const volCreateAnn = await volTechAgent
        .post(`${base()}/announcements`)
        .set("Origin", origin)
        .set("X-CSRF-Token", volTechCsrf)
        .send({
          title: "Unauthorized",
          body: "Should fail",
          importance: "Normal",
          audienceType: "event",
        });
      expect(volCreateAnn.status).toBe(403);

      // Department Lead cannot publish event-wide or target unowned department
      const leadEventWide = await lead
        .post(`${base()}/announcements`)
        .set("Origin", origin)
        .set("X-CSRF-Token", leadCsrf)
        .send({
          title: "Lead event wide",
          body: "Blocked",
          importance: "Normal",
          audienceType: "event",
        });
      expect(leadEventWide.status).toBe(403);

      const leadOtherDept = await lead
        .post(`${base()}/announcements`)
        .set("Origin", origin)
        .set("X-CSRF-Token", leadCsrf)
        .send({
          title: "Lead wrong dept",
          body: "Blocked",
          importance: "Normal",
          audienceType: "departments",
          targetDepartmentIds: [otherDepartmentId],
        });
      expect(leadOtherDept.status).toBe(403);

      // Department Lead can draft & publish to own department (departmentId)
      const leadDeptAnn = await lead
        .post(`${base()}/announcements`)
        .set("Origin", origin)
        .set("X-CSRF-Token", leadCsrf)
        .send({
          title: "Tech Dept Briefing <script>alert(1)</script>",
          body: "Meet at Lab 2.",
          importance: "Normal",
          audienceType: "departments",
          targetDepartmentIds: [departmentId],
        });
      expect(leadDeptAnn.status).toBe(201);
      const leadPub = await lead
        .post(`${base()}/announcements/${leadDeptAnn.body.id}/publish`)
        .set("Origin", origin)
        .set("X-CSRF-Token", leadCsrf)
        .send({ version: leadDeptAnn.body.version });
      expect(leadPub.status).toBe(200);
      expect(leadPub.body.status).toBe("Published");

      // Published announcement cannot be edited again
      expect(
        (
          await lead
            .patch(`${base()}/announcements/${leadDeptAnn.body.id}`)
            .set("Origin", origin)
            .set("X-CSRF-Token", leadCsrf)
            .send({
              title: "Tampered",
              body: "No",
              audienceType: "departments",
              targetDepartmentIds: [departmentId],
              version: leadPub.body.version,
            })
        ).status,
      ).toBe(409);

      // Admin publishes an Urgent event-wide announcement -> reaches volOtherUser even though announcements=false!
      const urgentDraft = await admin
        .post(`${base()}/announcements`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          title: "Power Maintenance Cutoff",
          body: "Main hall circuits off at 18:00.",
          importance: "Urgent",
          audienceType: "event",
        });
      expect(urgentDraft.status).toBe(201);
      const urgentPub = await admin
        .post(`${base()}/announcements/${urgentDraft.body.id}/publish`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({ version: urgentDraft.body.version });
      expect(urgentPub.status).toBe(200);

      await processNotificationOutbox({ eventId });

      // Tech volunteer sees dept announcement + Urgent event announcement; Finance volunteer sees Urgent event-wide ONLY (not Tech dept one!)
      const techAnns = await volTechAgent.get(`${base()}/announcements`);
      expect(techAnns.body.items.some((a: any) => a.id === leadDeptAnn.body.id)).toBe(true);
      expect(techAnns.body.items.some((a: any) => a.id === urgentDraft.body.id)).toBe(true);

      const otherAnns = await volOtherAgent.get(`${base()}/announcements`);
      expect(otherAnns.body.items.some((a: any) => a.id === leadDeptAnn.body.id)).toBe(false);
      expect(otherAnns.body.items.some((a: any) => a.id === urgentDraft.body.id)).toBe(true);

      const otherUrgentInbox = await volOtherAgent.get(
        `${base()}/notifications?category=announcements`,
      );
      expect(
        otherUrgentInbox.body.items.some(
          (n: any) => n.entityId === urgentDraft.body.id && n.metadata.importance === "Urgent",
        ),
      ).toBe(true);

      // 5. Outbox concurrent claiming & failure retry / dead-letter recovery
      const testOutbox = await db.notificationOutbox.create({
        data: {
          eventId,
          eventType: "announcement_published",
          payload: { announcementId: urgentDraft.body.id },
          processingStatus: "pending",
          attempts: 0,
        },
      });
      try {
        // Simulated transient failure -> marks status=failed with attempts=1
        setOutboxHandlerForTests(async () => {
          throw new Error("Simulated transient mail/db outage");
        });
        const failRun = await processNotificationOutbox({ eventId });
        expect(failRun.failed).toBe(1);
        const failedRow = await db.notificationOutbox.findUniqueOrThrow({
          where: { id: testOutbox.id },
        });
        expect(failedRow.processingStatus).toBe("failed");
        expect(failedRow.attempts).toBe(1);
        expect(failedRow.lastError).toContain("Simulated transient");

        // Advance nextAttemptAt back to now so retry picks it up immediately, restore normal handler, and run two concurrent workers
        await db.notificationOutbox.update({
          where: { id: testOutbox.id },
          data: { nextAttemptAt: new Date(Date.now() - 1000) },
        });
        setOutboxHandlerForTests(null);
        const [w1, w2] = await Promise.all([
          processNotificationOutbox({ eventId }),
          processNotificationOutbox({ eventId }),
        ]);
        expect(w1.claimed + w2.claimed).toBe(1);
        expect(w1.processed + w2.processed).toBe(1);
        const recoveredRow = await db.notificationOutbox.findUniqueOrThrow({
          where: { id: testOutbox.id },
        });
        expect(recoveredRow.processingStatus).toBe("processed");
      } finally {
        setOutboxHandlerForTests(null);
      }

      // Trigger reminder endpoint directly as Super Admin
      const runRemEndpoint = await admin
        .post(`${base()}/notifications/run-reminders`)
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({});
      expect(runRemEndpoint.status).toBe(200);
      expect(await volTechAgent.get(`${base()}/announcements`)).toBeTruthy();
      expect(await runNotificationWorkers({ eventId })).toBeTruthy();
    });

    it("accepts local loopback origin alias for login/CSRF and safely resets Super Admin password on htw_test", async () => {
      const loopbackOrigin = "http://127.0.0.1:5173";
      const originalPw = `InitialAdmin-${randomUUID()}!`;
      const recoveryPw = `RecoveredAdmin-${randomUUID()}!`;
      const saEmail = `recover-sa-${randomUUID()}@example.invalid`;
      const nonAdminEmail = `recover-vol-${randomUUID()}@example.invalid`;
      const pwHash = await bcrypt.hash(originalPw, 4);

      const testAdmin = await db.user.create({
        data: {
          name: "Test Super Admin",
          email: saEmail,
          passwordHash: pwHash,
          memberships: {
            create: { eventId, roles: ["Super Admin"], departmentIds: [] },
          },
        },
      });
      await db.user.create({
        data: {
          name: "Non Admin",
          email: nonAdminEmail,
          passwordHash: pwHash,
          memberships: {
            create: { eventId, roles: ["Volunteer"], departmentIds: [departmentId] },
          },
        },
      });

      // 1. Login via 127.0.0.1:5173 when APP_ORIGIN is localhost:5173 works in non-production, while untrusted origin is rejected.
      const deniedOrigin = await request(app)
        .post("/api/v1/auth/login")
        .set("Origin", "https://evil.example")
        .send({ email: saEmail, password: originalPw });
      expect(deniedOrigin.status).toBe(403);
      expect(deniedOrigin.body.error).toBe("Request origin denied");

      const saAgent = request.agent(app);
      const loginRes = await saAgent
        .post("/api/v1/auth/login")
        .set("Origin", loopbackOrigin)
        .send({ email: saEmail, password: originalPw });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.csrfToken).toBeTruthy();
      const csrf1 = loginRes.body.csrfToken;

      // Missing CSRF token still returns 403 even from allowed loopback origin.
      const missingCsrf = await saAgent
        .post(`${base()}/notifications/mark-all-read`)
        .set("Origin", loopbackOrigin)
        .send({});
      expect(missingCsrf.status).toBe(403);

      const validCsrf = await saAgent
        .post(`${base()}/notifications/mark-all-read`)
        .set("Origin", loopbackOrigin)
        .set("X-CSRF-Token", csrf1)
        .send({});
      expect(validCsrf.status).toBe(200);

      // 2. Rejects invalid confirmation phrase or non-Super-Admin accounts.
      await expect(
        recoverSuperAdminPassword({
          dbClient: db,
          email: saEmail,
          confirmPhrase: "wrong",
          newPassword: recoveryPw,
        }),
      ).rejects.toThrow(/Confirmation phrase/);

      await expect(
        recoverSuperAdminPassword({
          dbClient: db,
          email: nonAdminEmail,
          confirmPhrase: `RESET ${nonAdminEmail}`,
          newPassword: recoveryPw,
        }),
      ).rejects.toThrow(/Super Admin role/);

      // 3. Valid recovery updates only passwordHash, preserves account/role, and revokes prior sessions.
      const resetRes = await recoverSuperAdminPassword({
        dbClient: db,
        email: saEmail,
        confirmPhrase: `RESET ${saEmail}`,
        newPassword: recoveryPw,
      });
      expect(resetRes.userId).toBe(testAdmin.id);
      expect(resetRes.sessionsRevoked).toBe(1);

      // Prior session cookie is revoked immediately.
      expect((await saAgent.get("/api/v1/auth/me")).status).toBe(401);

      // Old password fails, new password succeeds, and role/membership are intact.
      expect(
        (
          await request(app)
            .post("/api/v1/auth/login")
            .set("Origin", loopbackOrigin)
            .send({ email: saEmail, password: originalPw })
        ).status,
      ).toBe(401);

      const saAgent2 = request.agent(app);
      const login2 = await saAgent2
        .post("/api/v1/auth/login")
        .set("Origin", loopbackOrigin)
        .send({ email: saEmail, password: recoveryPw });
      expect(login2.status).toBe(200);
      const me2 = await saAgent2.get("/api/v1/auth/me");
      expect(me2.status).toBe(200);
      expect(me2.body.user.id).toBe(testAdmin.id);
      expect(me2.body.memberships[0].roles).toEqual(["Super Admin"]);

      // Audit log recorded cleanly without exposing password or hash.
      const auditRow = await db.auditLog.findFirst({
        where: {
          recordId: testAdmin.id,
          action: "super admin password recovered locally",
        },
        orderBy: { createdAt: "desc" },
      });
      expect(auditRow).toBeTruthy();
      expect(JSON.stringify(auditRow)).not.toContain(recoveryPw);
    });

    it("supports shared campus-NAT logins while rate-limiting single-account brute force, distributed spraying, and invalid invitations", async () => {
      const hash = await bcrypt.hash(password, 4);
      const targetEmail = `target-${randomUUID()}@example.invalid`;
      const teammateEmail = `teammate-${randomUUID()}@example.invalid`;
      for (const [name, email] of [
        ["Campus Target", targetEmail],
        ["Campus Teammate", teammateEmail],
      ]) {
        await db.user.create({
          data: {
            name,
            email,
            passwordHash: hash,
            memberships: {
              create: { eventId, roles: ["Viewer"], departmentIds: [] },
            },
          },
        });
      }

      // 1. Multiple successful logins (>20) from a shared IP succeed without throttling.
      for (let i = 0; i < 25; i++) {
        const res = await request(app)
          .post("/api/v1/auth/login")
          .set("Origin", origin)
          .send({
            email: i % 2 === 0 ? targetEmail : teammateEmail,
            password,
          });
        expect(res.status).toBe(200);
      }

      // 2. Repeated failed attempts against one account throttle on the 9th failure,
      // and spoofed X-Forwarded-For headers do not bypass rate limiting when trust proxy is off.
      for (let i = 0; i < 8; i++) {
        const failRes = await request(app)
          .post("/api/v1/auth/login")
          .set("Origin", origin)
          .set("X-Forwarded-For", `203.0.113.${i + 10}`)
          .send({ email: targetEmail, password: "WrongPassword1!" });
        expect(failRes.status).toBe(401);
      }
      const blockedTarget = await request(app)
        .post("/api/v1/auth/login")
        .set("Origin", origin)
        .set("X-Forwarded-For", "203.0.113.99")
        .send({ email: targetEmail, password: "WrongPassword1!" });
      expect(blockedTarget.status).toBe(429);

      // 3. Another teammate on the same shared IP can still sign in legitimately.
      const teammateOk = await request(app)
        .post("/api/v1/auth/login")
        .set("Origin", origin)
        .send({ email: teammateEmail, password });
      expect(teammateOk.status).toBe(200);

      // 4. Non-existent email exhibits identical 401 -> 429 behavior without leaking existence.
      const ghostEmail = `ghost-${randomUUID()}@example.invalid`;
      for (let i = 0; i < 8; i++) {
        const r = await request(app)
          .post("/api/v1/auth/login")
          .set("Origin", origin)
          .send({ email: ghostEmail, password: "WrongPassword1!" });
        expect(r.status).toBe(401);
      }
      expect(
        (
          await request(app)
            .post("/api/v1/auth/login")
            .set("Origin", origin)
            .send({ email: ghostEmail, password: "WrongPassword1!" })
        ).status,
      ).toBe(429);

      // 5. Invitation acceptance remains available on the shared IP, then throttles invalid token floods.
      const inv = await admin
        .post(base() + "/invitations")
        .set("Origin", origin)
        .set("X-CSRF-Token", adminCsrf)
        .send({
          email: `inv-${randomUUID()}@example.invalid`,
          name: "Campus Invitee",
          roles: ["Viewer"],
          departmentIds: [],
        });
      expect(inv.status).toBe(201);
      const invToken = new URL(inv.body.url).searchParams.get("invite");
      expect(
        (
          await request(app)
            .post("/api/v1/invitations/accept")
            .set("Origin", origin)
            .send({ token: invToken, password })
        ).status,
      ).toBe(200);

      let hitInvite429 = false;
      for (let i = 0; i < 25; i++) {
        const r = await request(app)
          .post("/api/v1/invitations/accept")
          .set("Origin", origin)
          .send({ token: "a".repeat(64), password });
        if (r.status === 429) {
          hitInvite429 = true;
          break;
        }
      }
      expect(hitInvite429).toBe(true);

      // 6. Distributed password spraying across distinct accounts triggers IP-level 429.
      let hitSpray429 = false;
      for (let i = 0; i < 35; i++) {
        const r = await request(app)
          .post("/api/v1/auth/login")
          .set("Origin", origin)
          .send({
            email: `spray-${i}-${randomUUID()}@example.invalid`,
            password: "WrongPassword1!",
          });
        if (r.status === 429) {
          hitSpray429 = true;
          break;
        }
      }
      expect(hitSpray429).toBe(true);
    });

    it("exposes health and readiness endpoints with security headers and 404 JSON handling", async () => {
      const health = await request(app).get("/api/v1/health");
      expect(health.status).toBe(200);
      expect(health.body).toEqual({ status: "ok" });
      expect(health.headers["x-content-type-options"]).toBe("nosniff");
      expect(health.headers["cache-control"]).toBe("no-store");

      const ready = await request(app).get("/api/v1/ready");
      expect(ready.status).toBe(200);
      expect(ready.body).toEqual({ status: "ready" });

      const missing = await admin.get("/api/v1/does-not-exist");
      expect(missing.status).toBe(404);
      expect(missing.body).toEqual({ error: "Endpoint not found" });
    });
  },
);
