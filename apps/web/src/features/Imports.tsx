import React, { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CheckSquare,
  FileSpreadsheet,
  History,
  Layers,
  RotateCcw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { api, money } from "../lib/api";
import { Badge, Empty, ErrorBox, Modal } from "../components/ui";
import { PanelTitle, Stat } from "./Dashboard";

function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
}

function formatMetric(key: string, value: unknown) {
  if (value == null) return "—";
  if (key.endsWith("Paise") && typeof value === "number") return money(value);
  return String(value);
}

export function Imports({
  eventId,
  notify,
}: {
  eventId: string;
  notify: (s: string) => void;
}) {
  const batchesQuery = useQuery({
    queryKey: ["event", eventId, "imports"],
    queryFn: () => api(`/events/${eventId}/imports`),
  });

  const [rawJson, setRawJson] = useState("");
  const [fileName, setFileName] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showPaste, setShowPaste] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [previewData, setPreviewData] = useState<{
    snapshot: any;
    report: any;
  } | null>(null);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [commitBusy, setCommitBusy] = useState(false);
  const [commitError, setCommitError] = useState("");
  const [lastResult, setLastResult] = useState("");

  const [detailBatch, setDetailBatch] = useState<any>(null);
  const [rollbackTarget, setRollbackTarget] = useState<any>(null);
  const [rollbackChecked, setRollbackChecked] = useState(false);
  const [rollbackBusy, setRollbackBusy] = useState(false);
  const [rollbackError, setRollbackError] = useState("");

  const rollbackPreviewQuery = useQuery({
    queryKey: ["event", eventId, "import-rollback-preview", rollbackTarget?.id],
    queryFn: () =>
      api(`/events/${eventId}/imports/${rollbackTarget.id}/rollback-preview`),
    enabled: !!rollbackTarget,
  });

  const batches = batchesQuery.data?.items || [];
  const audits = batchesQuery.data?.audits || [];
  const activeBatch = batches.find((b: any) => b.status === "Imported") || null;
  const rolledBackCount = batches.filter(
    (b: any) => b.status === "Rolled back",
  ).length;
  const activeRecordsCount = activeBatch ? activeBatch.records?.length || 0 : 0;

  const runPreview = async () => {
    setPreviewError("");
    setCommitError("");
    setConfirmChecked(false);
    if (!rawJson.trim()) {
      setPreviewError("Choose a JSON workbook snapshot file or paste snapshot JSON.");
      return;
    }
    let parsedSnapshot: any;
    try {
      parsedSnapshot = JSON.parse(rawJson);
    } catch {
      setPreviewError("Invalid JSON syntax. Provide a valid JSON workbook snapshot.");
      return;
    }
    setPreviewBusy(true);
    try {
      const report = await api(
        `/events/${eventId}/imports/preview`,
        "POST",
        parsedSnapshot,
      );
      setPreviewData({ snapshot: parsedSnapshot, report });
    } catch (err) {
      setPreviewError((err as Error).message);
    } finally {
      setPreviewBusy(false);
    }
  };

  const confirmImport = async () => {
    if (!previewData || previewData.report.errors?.length || !confirmChecked)
      return;
    setCommitError("");
    setCommitBusy(true);
    try {
      const result = await api(`/events/${eventId}/imports/confirm`, "POST", {
        snapshot: previewData.snapshot,
        checksum: previewData.report.checksum,
        version: previewData.report.version,
      });
      setLastResult(
        `Imported batch ${result.batchId} (${previewData.report.workbook}).`,
      );
      setPreviewData(null);
      setRawJson("");
      setFileName("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      setConfirmChecked(false);
      notify("Workbook snapshot imported");
    } catch (err) {
      setCommitError((err as Error).message);
    } finally {
      setCommitBusy(false);
    }
  };

  const executeRollback = async () => {
    if (!rollbackTarget || !rollbackChecked) return;
    setRollbackError("");
    setRollbackBusy(true);
    try {
      const result = await api(
        `/events/${eventId}/imports/${rollbackTarget.id}/rollback`,
        "POST",
        { confirm: true },
      );
      setLastResult(
        `Rolled back batch ${rollbackTarget.id} (${result.archivedRecords} operational records archived).`,
      );
      setRollbackTarget(null);
      setRollbackChecked(false);
      notify("Import batch rolled back");
    } catch (err) {
      setRollbackError((err as Error).message);
    } finally {
      setRollbackBusy(false);
    }
  };

  return (
    <>
      <div className="notice">
        <ShieldCheck size={18} />
        <div>
          <strong>JSON workbook snapshots only.</strong> Direct CSV, XLSX, and
          live Google Sheets sync are not enabled in this release. Duplicate
          checksums and overwrites of live records are blocked automatically.
        </div>
      </div>

      {lastResult && (
        <div className="notice" role="status">
          <CheckSquare size={18} />
          <span>{lastResult}</span>
        </div>
      )}

      <div className="stats-grid">
        <Stat
          title="Import batches"
          value={batches.length}
          detail="Recorded snapshot imports"
          icon={Layers}
          color="blue"
        />
        <Stat
          title="Active batch"
          value={activeBatch ? "Imported" : "None"}
          detail={activeBatch ? activeBatch.workbook : "No active import"}
          icon={FileSpreadsheet}
          color="lime"
        />
        <Stat
          title="Active batch records"
          value={activeRecordsCount}
          detail="Includes settings & operational rows"
          icon={CheckSquare}
          color="yellow"
        />
        <Stat
          title="Rolled back batches"
          value={rolledBackCount}
          detail="Archived safely without deletion"
          icon={RotateCcw}
          color="pink"
        />
      </div>

      <section className="panel">
        <PanelTitle
          title="Preview workbook snapshot"
          subtitle="Validate schema, check conflicts against existing data, and verify financial reconciliation before committing."
          action={showPaste ? "Hide JSON editor" : "Paste JSON instead"}
          onClick={() => setShowPaste((v) => !v)}
        />
        <div className="import-form">
          <label>
            JSON workbook snapshot file (.json)
            <input
              ref={fileInputRef}
              aria-label="Workbook snapshot file"
              type="file"
              accept=".json,application/json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                setPreviewError("");
                if (!file) return;
                setFileName(file.name);
                setRawJson(await file.text());
              }}
            />
          </label>
          {fileName && (
            <p className="muted import-file-meta">
              Selected file: <strong>{fileName}</strong>
            </p>
          )}
          {showPaste && (
            <label>
              Snapshot JSON payload
              <textarea
                aria-label="Workbook snapshot JSON"
                rows={7}
                placeholder='{"workbook":"...","id":"...","capturedAt":"...","sheets":{...}}'
                value={rawJson}
                onChange={(e) => setRawJson(e.target.value)}
              />
            </label>
          )}
          <ErrorBox error={previewError} />
          <div className="detail-actions">
            <button
              className="primary"
              disabled={previewBusy}
              onClick={runPreview}
            >
              <Upload size={16} />
              {previewBusy ? "Validating snapshot…" : "Preview import"}
            </button>
            {rawJson && (
              <button
                type="button"
                onClick={() => {
                  setRawJson("");
                  setFileName("");
                  if (fileInputRef.current) fileInputRef.current.value = "";
                  setPreviewError("");
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="panel">
        <PanelTitle
          title="Import batch history"
          subtitle="Track source workbooks, checksums, imported counts, and safe rollback eligibility."
        />
        <ErrorBox error={batchesQuery.error} />
        {batchesQuery.isLoading ? (
          <div className="skeleton">Loading import history…</div>
        ) : !batches.length ? (
          <Empty
            title="No import batches yet"
            detail="Preview and confirm a JSON workbook snapshot above to create the first batch."
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Workbook</th>
                  <th>Status</th>
                  <th>Imported</th>
                  <th>Records</th>
                  <th>Checksum</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b: any) => {
                  const opCount = (b.records || []).filter(
                    (r: any) => r.module !== "settings",
                  ).length;
                  return (
                    <tr key={b.id}>
                      <td className="primary-cell">
                        {b.workbook}
                        <div>
                          <small className="muted">{b.sourceId}</small>
                        </div>
                      </td>
                      <td>
                        <Badge>{b.status}</Badge>
                      </td>
                      <td>{formatDateTime(b.importedAt)}</td>
                      <td>
                        {b.records?.length ?? 0} total ({opCount} operational)
                      </td>
                      <td>
                        <code>{b.checksum.slice(0, 12)}…</code>
                      </td>
                      <td>
                        <div className="badge-group">
                          <button onClick={() => setDetailBatch(b)}>
                            Details
                          </button>
                          {b.status === "Imported" && (
                            <button
                              className="danger"
                              onClick={() => {
                                setRollbackError("");
                                setRollbackChecked(false);
                                setRollbackTarget(b);
                              }}
                            >
                              Rollback…
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <PanelTitle
          title="Import audit history"
          subtitle="Immutable audit trail for snapshot imports and rollbacks."
        />
        {batchesQuery.isLoading ? (
          <div className="skeleton">Loading import audit trail…</div>
        ) : !audits.length ? (
          <Empty
            title="No import audit entries yet"
            detail="Import and rollback actions will appear here."
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Batch ID</th>
                  <th>Actor</th>
                  <th>Details</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {audits.map((a: any) => (
                  <tr key={a.id}>
                    <td className="primary-cell">{a.action}</td>
                    <td>
                      <code>{a.recordId || "—"}</code>
                    </td>
                    <td>{a.actorId || "CLI / System"}</td>
                    <td>
                      {a.after ? (
                        <small>
                          {Object.entries(a.after)
                            .slice(0, 4)
                            .map(([k, v]) => `${k}: ${formatMetric(k, v)}`)
                            .join(" · ")}
                        </small>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>{formatDateTime(a.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {previewData && (
        <Modal
          title="Import preview & reconciliation"
          close={() => {
            setPreviewData(null);
            setCommitError("");
            setConfirmChecked(false);
          }}
        >
          <div className="detail-meta">
            <strong>{previewData.report.workbook}</strong>
            <span className="muted">
              Checksum: <code>{previewData.report.checksum.slice(0, 16)}…</code>
            </span>
          </div>

          {previewData.report.errors?.length > 0 && (
            <div className="error" role="alert">
              <div>
                <strong>Validation & conflict checks blocked this import:</strong>
                <ul className="import-error-list">
                  {previewData.report.errors.map((err: string, i: number) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {previewData.report.summary && (
            <div className="badge-group import-summary-badges">
              <Badge>Additions: {previewData.report.summary.additions}</Badge>
              <Badge>
                Settings updates: {previewData.report.summary.updates}
              </Badge>
              <Badge>
                Unchanged settings: {previewData.report.summary.unchanged}
              </Badge>
              <span
                className={
                  "badge " +
                  (previewData.report.summary.conflicts > 0 ? "pink" : "green")
                }
              >
                Conflicts: {previewData.report.summary.conflicts}
              </span>
            </div>
          )}

          <h3>Reconciliation totals</h3>
          <dl className="details">
            {Object.entries(previewData.report.reconciliation || {}).map(
              ([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{formatMetric(k, v)}</dd>
                </div>
              ),
            )}
          </dl>

          {previewData.report.eventChanges?.length > 0 && (
            <>
              <h3>Event settings changes</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Setting</th>
                      <th>Current</th>
                      <th>Proposed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewData.report.eventChanges.map((c: any) => (
                      <tr key={c.field}>
                        <td className="primary-cell">{c.field}</td>
                        <td>{formatMetric(c.field, c.current)}</td>
                        <td>{formatMetric(c.field, c.proposed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <h3>Proposed records ({previewData.report.records?.length || 0})</h3>
          <div className="table-wrap import-preview-table">
            <table>
              <thead>
                <tr>
                  <th>Module</th>
                  <th>Record</th>
                  <th>Worksheet</th>
                  <th>Range</th>
                  <th>Source status</th>
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {(previewData.report.records || []).map(
                  (r: any, idx: number) => (
                    <tr key={`${r.module}-${r.range}-${idx}`}>
                      <td>{r.module}</td>
                      <td className="primary-cell">{r.name}</td>
                      <td>{r.worksheet}</td>
                      <td>{r.range}</td>
                      <td>{r.status || "—"}</td>
                      <td>
                        <Badge>{r.action || "add"}</Badge>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>

          <ErrorBox error={commitError} />

          {previewData.report.errors?.length === 0 ? (
            <div className="import-confirm-box">
              <label className="import-checkbox">
                <input
                  type="checkbox"
                  checked={confirmChecked}
                  onChange={(e) => setConfirmChecked(e.target.checked)}
                />
                I have reviewed the reconciliation report and approve committing
                this import batch.
              </label>
              <div className="form-actions">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewData(null);
                    setConfirmChecked(false);
                  }}
                >
                  Cancel
                </button>
                <button
                  className="primary"
                  disabled={!confirmChecked || commitBusy}
                  onClick={confirmImport}
                >
                  {commitBusy ? "Committing import…" : "Confirm & Commit Import"}
                </button>
              </div>
            </div>
          ) : (
            <div className="form-actions">
              <button type="button" onClick={() => setPreviewData(null)}>
                Close preview
              </button>
            </div>
          )}
        </Modal>
      )}

      {detailBatch && (
        <Modal
          title={`Batch details · ${detailBatch.workbook}`}
          close={() => setDetailBatch(null)}
        >
          <div className="detail-meta">
            <Badge>{detailBatch.status}</Badge>
            <span className="muted">
              Imported {formatDateTime(detailBatch.importedAt)}
            </span>
            {detailBatch.rollbackAt && (
              <span className="muted">
                · Rolled back {formatDateTime(detailBatch.rollbackAt)}
              </span>
            )}
          </div>
          <dl className="details">
            <div>
              <dt>Batch ID</dt>
              <dd>{detailBatch.id}</dd>
            </div>
            <div>
              <dt>Source ID</dt>
              <dd>{detailBatch.sourceId}</dd>
            </div>
            <div>
              <dt>Checksum</dt>
              <dd>
                <code>{detailBatch.checksum}</code>
              </dd>
            </div>
            {Object.entries(detailBatch.report || {}).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{formatMetric(k, v)}</dd>
              </div>
            ))}
          </dl>
          <h3>Imported records ({detailBatch.records?.length || 0})</h3>
          <div className="table-wrap import-preview-table">
            <table>
              <thead>
                <tr>
                  <th>Module</th>
                  <th>Worksheet</th>
                  <th>Range</th>
                  <th>Validation</th>
                  <th>Record ID</th>
                </tr>
              </thead>
              <tbody>
                {(detailBatch.records || []).map((r: any) => (
                  <tr key={r.id}>
                    <td className="primary-cell">{r.module}</td>
                    <td>{r.worksheet}</td>
                    <td>{r.range}</td>
                    <td>
                      <Badge>{r.validationStatus}</Badge>
                    </td>
                    <td>
                      <code>{r.recordId}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Modal>
      )}

      {rollbackTarget && (
        <Modal
          title={`Rollback preview · ${rollbackTarget.workbook}`}
          close={() => {
            setRollbackTarget(null);
            setRollbackChecked(false);
            setRollbackError("");
          }}
        >
          {rollbackPreviewQuery.isLoading ? (
            <div className="skeleton">Checking dependencies and conflicts…</div>
          ) : rollbackPreviewQuery.error ? (
            <ErrorBox error={rollbackPreviewQuery.error} />
          ) : (
            <>
              <div className="notice">
                <History size={18} />
                {rollbackPreviewQuery.data.behavior}
              </div>
              <dl className="details">
                <div>
                  <dt>Batch ID</dt>
                  <dd>{rollbackTarget.id}</dd>
                </div>
                <div>
                  <dt>Operational records affected</dt>
                  <dd>{rollbackPreviewQuery.data.records}</dd>
                </div>
                <div>
                  <dt>Eligibility</dt>
                  <dd>
                    <Badge>
                      {rollbackPreviewQuery.data.allowed
                        ? "Allowed"
                        : "Blocked"}
                    </Badge>
                  </dd>
                </div>
              </dl>

              {!rollbackPreviewQuery.data.allowed ? (
                <div className="error" role="alert">
                  <div>
                    <strong>
                      Rollback blocked to protect subsequent edits and
                      dependencies:
                    </strong>
                    <ul className="import-error-list">
                      {rollbackPreviewQuery.data.blockers.map(
                        (b: string, i: number) => (
                          <li key={i}>{b}</li>
                        ),
                      )}
                    </ul>
                  </div>
                </div>
              ) : (
                <div className="import-confirm-box">
                  <label className="import-checkbox">
                    <input
                      type="checkbox"
                      checked={rollbackChecked}
                      onChange={(e) => setRollbackChecked(e.target.checked)}
                    />
                    Confirm archiving all {rollbackPreviewQuery.data.records}{" "}
                    imported operational records from this batch.
                  </label>
                </div>
              )}

              <ErrorBox error={rollbackError} />

              <div className="form-actions">
                <button
                  type="button"
                  onClick={() => {
                    setRollbackTarget(null);
                    setRollbackChecked(false);
                  }}
                >
                  Cancel
                </button>
                {rollbackPreviewQuery.data.allowed && (
                  <button
                    className="danger"
                    disabled={!rollbackChecked || rollbackBusy}
                    onClick={executeRollback}
                  >
                    {rollbackBusy ? "Rolling back…" : "Confirm Rollback"}
                  </button>
                )}
              </div>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
