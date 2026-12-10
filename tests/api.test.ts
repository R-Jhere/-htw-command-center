import { beforeAll, afterAll, describe, it, expect } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { app } from "../apps/api/src/app";
import { db } from "../apps/api/src/db";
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
    });
  },
);
