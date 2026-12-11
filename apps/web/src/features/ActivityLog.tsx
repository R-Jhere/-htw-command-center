import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Search, ShieldCheck } from "lucide-react";
import { api } from "../lib/api";
import { Badge, Empty, ErrorBox, Modal } from "../components/ui";

const auditModules = [
  "auth",
  "profile",
  "settings",
  "departments",
  "volunteers",
  "tasks",
  "sponsors",
  "packages",
  "budget",
  "expenses",
  "funding",
  "vendors",
  "inventory",
  "prizes",
  "approvals",
  "documents",
  "users",
  "imports",
];

function formatTime(value: string) {
  return new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
}

function renderJsonPayload(payload: unknown) {
  if (payload == null) return <span className="muted">None recorded</span>;
  return (
    <pre className="audit-json">{JSON.stringify(payload, null, 2)}</pre>
  );
}

export function ActivityLog({ eventId }: { eventId: string }) {
  const [q, setQ] = useState("");
  const [moduleFilter, setModuleFilter] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<any>(null);

  const query = useQuery({
    queryKey: ["event", eventId, "activity", q, moduleFilter, page],
    queryFn: () =>
      api(
        `/events/${eventId}/activity?page=${page}&limit=50&q=${encodeURIComponent(q)}&module=${encodeURIComponent(moduleFilter)}`,
      ),
  });

  const items = query.data?.items || [];
  const total = query.data?.total ?? 0;

  return (
    <>
      <div className="notice">
        <ShieldCheck size={18} />
        Audit logs capture sensitive mutations, authentication events, access
        changes, and imports. Secrets and tokens are never displayed.
      </div>

      <section className="panel records-panel">
        <div className="table-toolbar">
          <div className="search">
            <Search size={18} />
            <input
              aria-label="Search audit log"
              placeholder="Search action, section, or record ID…"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="toolbar-buttons">
            <select
              aria-label="Filter audit section"
              value={moduleFilter}
              onChange={(e) => {
                setModuleFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All sections</option>
              {auditModules.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        <ErrorBox error={query.error} />

        {query.isLoading ? (
          <div className="skeleton">Loading audit log…</div>
        ) : !items.length ? (
          <Empty
            title={
              q || moduleFilter
                ? "No matching audit entries"
                : "No activity recorded yet"
            }
            detail="Changes made to records, permissions, and imports will appear here."
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Section</th>
                  <th>Actor</th>
                  <th>Record</th>
                  <th>Time</th>
                  <th>
                    <span className="sr-only">Inspect</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((entry: any) => (
                  <tr key={entry.id}>
                    <td className="primary-cell">{entry.action}</td>
                    <td>
                      <Badge>{entry.module}</Badge>
                    </td>
                    <td>
                      {entry.actorName || (
                        <span className="muted">System / CLI</span>
                      )}
                    </td>
                    <td>
                      {entry.recordId ? (
                        <code>{entry.recordId}</code>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>{formatTime(entry.createdAt)}</td>
                    <td>
                      <button
                        className="row-open"
                        aria-label={`Inspect audit ${entry.action}`}
                        onClick={() => setSelected(entry)}
                      >
                        <ArrowUpRight size={18} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="table-footer">
          <span>
            {total} entries <span className="muted">· Page {page}</span>
          </span>
          <div>
            <button disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </button>
            <button
              disabled={page * 50 >= total}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </section>

      {selected && (
        <Modal
          title={`Audit entry · ${selected.action}`}
          close={() => setSelected(null)}
        >
          <div className="detail-meta">
            <Badge>{selected.module}</Badge>
            <span className="muted">{formatTime(selected.createdAt)}</span>
          </div>
          <dl className="details">
            <div>
              <dt>Actor</dt>
              <dd>
                {selected.actorName
                  ? `${selected.actorName} (${selected.actorEmail || selected.actorId})`
                  : "System / CLI"}
              </dd>
            </div>
            <div>
              <dt>Record reference</dt>
              <dd>{selected.recordId || "—"}</dd>
            </div>
            <div>
              <dt>Request ID</dt>
              <dd>{selected.requestId || "—"}</dd>
            </div>
            <div>
              <dt>Audit ID</dt>
              <dd>{selected.id}</dd>
            </div>
          </dl>
          <div className="two-col">
            <section>
              <h3>Before</h3>
              {renderJsonPayload(selected.before)}
            </section>
            <section>
              <h3>After</h3>
              {renderJsonPayload(selected.after)}
            </section>
          </div>
        </Modal>
      )}
    </>
  );
}
