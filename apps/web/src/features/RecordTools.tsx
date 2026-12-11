import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, apiAll, money } from "../lib/api";
import { scope } from "../../../../packages/shared/domain";
import {
  Badge,
  Empty,
  ErrorBox,
  Modal,
  PriorityBadge,
} from "../components/ui";
import { FormModal, UploadModal, f, type Field } from "./Records";

const linkableModules = [
  ["tasks", "Tasks"],
  ["departments", "Departments"],
  ["volunteers", "Volunteers"],
  ["sponsors", "Sponsors"],
  ["expenses", "Expenses"],
  ["inventory", "Inventory"],
  ["approvals", "Approvals"],
  ["funding", "Funding"],
  ["vendors", "Vendors"],
] as const;

function DocumentLinkModal({
  eventId,
  documentId,
  access,
  existingLinks,
  close,
  notify,
  refresh,
}: {
  eventId: string;
  documentId: string;
  access: any;
  existingLinks: { module: string; recordId: string }[];
  close: () => void;
  notify: (s: string) => void;
  refresh: () => void;
}) {
  const allowedModules = linkableModules.filter(
    ([mod]) => !!scope(access, mod, "view"),
  );
  const [selectedModule, setSelectedModule] = useState<string>(
    allowedModules[0]?.[0] || "",
  );
  const [search, setSearch] = useState("");
  const [recordId, setRecordId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const targetsQuery = useQuery({
    queryKey: ["event", eventId, "linkTargets", selectedModule],
    queryFn: () => apiAll(`/events/${eventId}/${selectedModule}`),
    enabled: !!selectedModule,
  });

  const existingIds = new Set(
    existingLinks
      .filter((l) => l.module === selectedModule)
      .map((l) => l.recordId),
  );
  const availableRecords = (targetsQuery.data?.items || [])
    .filter((r: any) => !existingIds.has(r.id))
    .filter((r: any) => {
      if (!search.trim()) return true;
      const label = String(r.name || r.title || r.description || "").toLowerCase();
      return label.includes(search.trim().toLowerCase());
    });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedModule || !recordId) return;
    setError("");
    setBusy(true);
    try {
      await api(`/events/${eventId}/documents/${documentId}/links`, "POST", {
        module: selectedModule,
        recordId,
      });
      notify("Document linked");
      close();
      refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Link document to record" close={close}>
      {!allowedModules.length ? (
        <Empty
          title="No linkable sections available"
          detail="Your role does not allow viewing records in any linkable section."
        />
      ) : (
        <form onSubmit={submit}>
          <label>
            Record section
            <select
              aria-label="Record section"
              value={selectedModule}
              onChange={(e) => {
                setSelectedModule(e.target.value);
                setRecordId("");
                setSearch("");
              }}
            >
              {allowedModules.map(([mod, label]) => (
                <option key={mod} value={mod}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Filter records
            <input
              aria-label="Filter linkable records"
              placeholder="Search by name or title…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setRecordId("");
              }}
            />
          </label>
          <label>
            Target record <span className="required">*</span>
            <select
              aria-label="Target record"
              value={recordId}
              onChange={(e) => setRecordId(e.target.value)}
              disabled={targetsQuery.isLoading}
              required
            >
              <option value="">
                {targetsQuery.isLoading
                  ? "Loading records…"
                  : availableRecords.length
                    ? "Select a record…"
                    : "No eligible records available"}
              </option>
              {availableRecords.map((r: any) => (
                <option key={r.id} value={r.id}>
                  {r.name || r.title || r.description}
                </option>
              ))}
            </select>
          </label>
          <ErrorBox error={targetsQuery.error || error} />
          <div className="form-actions">
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button
              className="primary"
              disabled={busy || !recordId || targetsQuery.isLoading}
            >
              {busy ? "Linking…" : "Link record"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function RecordTools({
  module,
  item,
  eventId,
  access,
  notify,
  refresh,
  onOpenTask,
}: {
  module: string;
  item: any;
  eventId: string;
  access: any;
  notify: (s: string) => void;
  refresh: () => void;
  onOpenTask?: (taskId: string) => void;
}) {
  const base = `/events/${eventId}`;
  const canEdit = !!scope(access, module, "edit");
  const [action, setAction] = useState<any>(null);
  const [upload, setUpload] = useState(false);
  const [linkModal, setLinkModal] = useState(false);
  const [error, setError] = useState("");
  const context = useQuery({
    queryKey: ["event", eventId, module, item.id, "context"],
    queryFn: () => api(`${base}/${module}/${item.id}/context`),
    enabled: !["documents", "packages", "activity"].includes(module),
  });
  const open = (
    title: string,
    path: string,
    fields: Field[],
    initial: any = {},
    method = "POST",
  ) => setAction({ title, path, fields, initial, method });
  const receiptFields = [
    f("amountPaise", "Amount (₹)", "money"),
    f("receivedAt", "Receipt date", "date", undefined, true),
    f("reference", "Reference", "text", undefined, true),
  ];
  const contactFields = [
    f("name", "Contact name", "text", undefined, true),
    f("email", "Email", "email"),
    f("phone", "Phone"),
    f("position", "Position"),
  ];
  const opportunityFields = [
    f("name", "Opportunity name", "text", undefined, true),
    f("package", "Package"),
    f("requestedPaise", "Requested (₹)", "money"),
    f("committedPaise", "Committed (₹)", "money"),
    f("contributionType", "Contribution type", "select", ["Cash", "In-kind"]),
    f("stage", "Stage", "select", [
      "Lead identified",
      "Contact initiated",
      "Discussion",
      "Proposal sent",
      "Negotiation",
      "Agreement",
      "Payment pending",
      "Partially received",
      "Received",
      "Closed",
      "Declined",
    ]),
    f("nextFollowUp", "Next follow-up", "date"),
    f("notes", "Notes", "textarea"),
  ];
  const mutate = async (path: string, method = "POST", body?: any) => {
    try {
      await api(path, method, body);
      notify("Change recorded");
      refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const canEditDeps =
    canEdit &&
    !["assigned", "own"].includes(String(scope(access, "tasks", "edit")));

  return (
    <div className="record-tools">
      <ErrorBox error={error || context.error} />
      <div className="detail-actions">
        {module !== "documents" &&
          module !== "packages" &&
          scope(access, "documents", "create") && (
            <button onClick={() => setUpload(true)}>Attach document</button>
          )}
        {module === "funding" && canEdit && (
          <button
            onClick={() =>
              open(
                "Record funding receipt",
                `${base}/funding/${item.id}/receipts`,
                receiptFields,
                { idempotencyKey: crypto.randomUUID() },
              )
            }
          >
            Record receipt
          </button>
        )}
        {module === "sponsors" && canEdit && (
          <>
            <button
              onClick={() =>
                open(
                  "Add sponsor contact",
                  `${base}/sponsors/${item.id}/contacts`,
                  contactFields,
                )
              }
            >
              Add contact
            </button>
            <button
              onClick={() =>
                open(
                  "Add opportunity",
                  `${base}/sponsors/${item.id}/opportunities`,
                  opportunityFields,
                )
              }
            >
              Add opportunity
            </button>
            {item.opportunities?.length > 0 && (
              <>
                <button
                  onClick={() =>
                    open(
                      "Record opportunity receipt",
                      `${base}/sponsors/${item.id}/payments`,
                      [
                        {
                          ...f(
                            "opportunityId",
                            "Opportunity",
                            "select",
                            undefined,
                            true,
                          ),
                          choices: item.opportunities
                            .filter((o: any) => o.contributionType === "Cash")
                            .map((o: any) => ({ value: o.id, label: o.name })),
                        },
                        ...receiptFields,
                      ],
                      { idempotencyKey: crypto.randomUUID() },
                    )
                  }
                >
                  Record receipt
                </button>
                <button
                  onClick={() =>
                    open(
                      "Log communication",
                      `${base}/sponsors/${item.id}/activities`,
                      [f("content", "Notes", "textarea", undefined, true)],
                    )
                  }
                >
                  Log contact
                </button>
                <button
                  onClick={() =>
                    open(
                      "Add deliverable",
                      `${base}/sponsors/${item.id}/deliverables`,
                      [
                        f("title", "Deliverable", "text", undefined, true),
                        f("status", "Status", "select", [
                          "Not started",
                          "In progress",
                          "Completed",
                        ]),
                        f("dueDate", "Due date", "date"),
                      ],
                    )
                  }
                >
                  Add deliverable
                </button>
              </>
            )}
          </>
        )}
        {module === "documents" && canEdit && (
          <button onClick={() => setLinkModal(true)}>Link to record</button>
        )}
        {module === "documents" && scope(access, "documents", "archive") && (
          <button
            className="danger"
            onClick={() => {
              if (
                confirm(
                  "Archive this document? The file and audit history will be retained.",
                )
              )
                void mutate(`${base}/documents/${item.id}`, "DELETE");
            }}
          >
            Archive document
          </button>
        )}
      </div>
      {["departments", "volunteers"].includes(module) && (
        <section className="detail-section">
          <h3>Assigned tasks</h3>
          {context.data?.tasks?.length ? (
            context.data.tasks.map((t: any) => (
              <div className="history-entry" key={t.id}>
                <strong>{t.title}</strong>{" "}
                <PriorityBadge priority={t.priority} />{" "}
                <Badge>{t.status}</Badge>
                <small>
                  {t.deadline || "No deadline"} ·{" "}
                  {t.assigneeName || t.ownerLabel || "Unassigned"}
                </small>
              </div>
            ))
          ) : (
            <p className="muted">No authorized tasks assigned.</p>
          )}
        </section>
      )}
      {item.dependencies?.length > 0 && (
        <section className="detail-section">
          <h3>
            Dependencies{" "}
            {item.unresolvedDependencyCount > 0 && (
              <span className="muted">
                ({item.unresolvedDependencyCount} unresolved)
              </span>
            )}
          </h3>
          {item.dependencies.map((d: any) => {
            const dep = d.dependsOn;
            const restricted = dep?.restricted || dep?.authorized === false;
            return (
              <div className="history-entry" key={d.dependsOnId}>
                {restricted ? (
                  <>
                    <strong>Restricted prerequisite task</strong>{" "}
                    <Badge>
                      {dep?.isResolved ? "Completed" : "Unresolved"}
                    </Badge>
                    {dep?.archived && <Badge>Archived</Badge>}
                  </>
                ) : (
                  <>
                    <strong>{dep?.title || "Unavailable task"}</strong>{" "}
                    {dep?.priority && <PriorityBadge priority={dep.priority} />}{" "}
                    {dep?.status && <Badge>{dep.status}</Badge>}{" "}
                    {dep?.archived && <Badge>Archived</Badge>}
                    {dep?.deadline && <small>Deadline: {dep.deadline}</small>}
                    {onOpenTask && dep?.id && !dep?.archived && (
                      <button type="button" onClick={() => onOpenTask(dep.id)}>
                        View prerequisite
                      </button>
                    )}
                  </>
                )}
                {canEditDeps && (
                  <button
                    onClick={() =>
                      mutate(
                        `${base}/tasks/${item.id}/dependencies/${d.dependsOnId}`,
                        "DELETE",
                      )
                    }
                  >
                    Remove dependency
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}
      {item.contacts?.length > 0 && (
        <section className="detail-section">
          <h3>Contacts</h3>
          {item.contacts.map((contact: any) => (
            <div className="history-entry" key={contact.id}>
              <strong>{contact.name}</strong>
              <small>
                {contact.position} · {contact.email || "No email"} ·{" "}
                {contact.phone || "No phone"}
              </small>
              {canEdit && (
                <button
                  onClick={() =>
                    open(
                      "Edit contact",
                      `${base}/sponsors/${item.id}/contacts/${contact.id}`,
                      contactFields,
                      contact,
                      "PATCH",
                    )
                  }
                >
                  Edit contact
                </button>
              )}
            </div>
          ))}
        </section>
      )}
      {item.opportunities?.length > 0 && (
        <section className="detail-section">
          <h3>Opportunities</h3>
          {item.opportunities.map((o: any) => (
            <div className="history-entry" key={o.id}>
              <strong>{o.name}</strong> <Badge>{o.stage}</Badge>
              <p>
                {o.contributionType} · Requested {money(o.requestedPaise)} ·
                Committed {money(o.committedPaise)} · Received{" "}
                {money(
                  o.payments.reduce((n: number, p: any) => n + p.amountPaise, 0),
                )}
              </p>
              {canEdit && (
                <button
                  onClick={() =>
                    open(
                      "Edit opportunity",
                      `${base}/sponsors/${item.id}/opportunities/${o.id}`,
                      opportunityFields,
                      o,
                      "PATCH",
                    )
                  }
                >
                  Edit opportunity
                </button>
              )}
            </div>
          ))}
        </section>
      )}
      {(module === "sponsors" || module === "funding") && canEdit && (
        <section className="detail-section">
          <h3>Receipt corrections</h3>
          <p className="muted">
            Reverse an incorrect receipt, then enter its replacement. Original
            records remain in history.
          </p>
          {(item.payments || item.receipts || [])
            .filter((r: any) => r.amountPaise > 0)
            .map((r: any) => {
              const reversed = (item.payments || item.receipts).some(
                (v: any) => v.reversesId === r.id,
              );
              return (
                <div className="history-entry" key={r.id}>
                  {money(r.amountPaise)} · {r.reference}{" "}
                  {reversed ? (
                    <Badge>Reversed</Badge>
                  ) : (
                    <button
                      onClick={() =>
                        open(
                          "Reverse receipt",
                          `${base}/${module}/${item.id}/${module === "sponsors" ? "payments" : "receipts"}/${r.id}/reverse`,
                          [
                            f("reason", "Reason", "textarea", undefined, true),
                            f(
                              "receivedAt",
                              "Correction date",
                              "date",
                              undefined,
                              true,
                            ),
                          ],
                          { idempotencyKey: crypto.randomUUID() },
                        )
                      }
                    >
                      Reverse receipt
                    </button>
                  )}
                </div>
              );
            })}
        </section>
      )}
      {module === "sponsors" &&
        canEdit &&
        item.deliverables?.map((d: any) => (
          <div className="history-entry" key={d.id}>
            {d.title} · {d.status}
            <button
              onClick={() =>
                open(
                  "Update deliverable",
                  `${base}/sponsors/${item.id}/deliverables/${d.id}`,
                  [
                    f("title", "Deliverable", "text", undefined, true),
                    f("status", "Status", "select", [
                      "Not started",
                      "In progress",
                      "Completed",
                    ]),
                    f("dueDate", "Due date", "date"),
                  ],
                  d,
                  "PATCH",
                )
              }
            >
              Update deliverable
            </button>
          </div>
        ))}
      {module === "inventory" &&
        canEdit &&
        item.orders
          ?.filter((o: any) => !["Delivered", "Cancelled"].includes(o.status))
          .map((o: any) => (
            <div className="history-entry" key={o.id}>
              {o.supplier} · {o.quantity} units · {o.status}
              <button
                onClick={() =>
                  open(
                    "Update order",
                    `${base}/inventory/${item.id}/orders/${o.id}`,
                    [
                      f("quantity", "Quantity", "number"),
                      f("supplier", "Supplier", "text", undefined, true),
                      f("vendorId", "Vendor record", "vendor"),
                      f("expectedDelivery", "Expected delivery", "date"),
                      f("status", "Order status", "select", [
                        "Ordered",
                        "Confirmed",
                        "Dispatched",
                        "Delivered",
                        "Cancelled",
                      ]),
                    ],
                    o,
                    "PATCH",
                  )
                }
              >
                Update order
              </button>
              <small>
                Delivery status does not increase stock. Record a received stock
                movement when units arrive.
              </small>
            </div>
          ))}
      {context.data?.documents?.length > 0 && (
        <section className="detail-section">
          <h3>Supporting documents</h3>
          {context.data.documents.map((doc: any) => (
            <div className="history-entry" key={doc.id}>
              <a href={`/api/v1${base}/documents/${doc.id}/download`}>
                {doc.name}
              </a>
              <small>{doc.category}</small>
            </div>
          ))}
        </section>
      )}
      {module === "documents" && item.links?.length > 0 && (
        <section className="detail-section">
          <h3>Linked records</h3>
          {item.links.map((link: any) => (
            <div className="history-entry" key={link.id}>
              <Badge>{link.module}</Badge>{" "}
              <strong>
                {link.recordTitle || "Unavailable or restricted record"}
              </strong>{" "}
              {link.recordArchived && <Badge>Archived</Badge>}
              {canEdit && (
                <button
                  onClick={() =>
                    mutate(
                      `${base}/documents/${item.id}/links/${link.id}`,
                      "DELETE",
                    )
                  }
                >
                  Unlink
                </button>
              )}
            </div>
          ))}
        </section>
      )}
      {context.data?.activity?.length > 0 && (
        <details className="detail-section">
          <summary>Recent activity ({context.data.activity.length})</summary>
          {context.data.activity.map((a: any) => (
            <div className="history-entry" key={a.id}>
              {a.action}
              <small>{new Date(a.createdAt).toLocaleString("en-IN")}</small>
            </div>
          ))}
        </details>
      )}
      {action && (
        <FormModal
          title={action.title}
          fields={action.fields}
          initial={action.initial}
          eventId={eventId}
          close={() => setAction(null)}
          save={async (data) => {
            for (const field of action.fields)
              if (field.type === "email" && data[field.key] === "")
                data[field.key] = null;
            await api(action.path, action.method, data);
            setAction(null);
            notify("Change recorded");
            refresh();
          }}
        />
      )}
      {upload && (
        <UploadModal
          eventId={eventId}
          link={{ module, recordId: item.id }}
          close={() => setUpload(false)}
          notify={notify}
        />
      )}
      {linkModal && (
        <DocumentLinkModal
          eventId={eventId}
          documentId={item.id}
          access={access}
          existingLinks={item.links || []}
          close={() => setLinkModal(false)}
          notify={notify}
          refresh={refresh}
        />
      )}
    </div>
  );
}
