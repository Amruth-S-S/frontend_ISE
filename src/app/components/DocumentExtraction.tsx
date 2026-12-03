"use client";

import React, { useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import {
  FileScan, UploadCloud, Files, FileText, X, CheckCircle2, AlertTriangle, Loader2,
  ChevronDown, ChevronUp, BadgeCheck, RotateCcw, FileSpreadsheet, Eye, Search, RefreshCw, Trash2, ArrowUp, ArrowDown, ArrowUpDown,
} from "lucide-react";

// Calls go through our own API route (src/app/api/docextract), which adds the key server-side.
const API = "/api/docextract";

type Mode = "single" | "bulk";
type Json = Record<string, unknown>;

type DocResult = {
  key: string;
  fileName: string;
  documentId: string | null;
  status: string | null;
  fields: [string, string][];
  errors: string[];
  raw: unknown;
  approve: "idle" | "loading" | "done" | "error";
  approveMessage?: string;
};

// ── Response helpers — the API returns free-form objects, so read the common key names ──
const asObj = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const str = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
const pick = (o: Json, keys: string[]) => keys.map(k => o[k]).find(v => v !== undefined && v !== null && v !== "");

const errorText = (data: unknown, fallback: string) => {
  const o = asObj(data);
  if (!o) return fallback;
  const d = o.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map(x => str(asObj(x)?.msg ?? x)).join("; ");
  return str(pick(o, ["message", "error"])) || fallback;
};

const toResult = (item: unknown, fallbackName: string, idx: number): DocResult => {
  const o = asObj(item) ?? {};
  const id = pick(o, ["document_id", "documentId", "doc_id", "id"]);
  const fieldsSrc = asObj(pick(o, ["fields", "extracted_fields", "extracted", "data", "values"]));
  const errSrc = pick(o, ["errors", "issues", "validation_errors", "error"]);
  const errors = Array.isArray(errSrc)
    ? errSrc.map(e => { const eo = asObj(e); return eo ? str(pick(eo, ["message", "msg", "detail", "error"]) ?? e) : str(e); })
    : asObj(errSrc) ? Object.entries(asObj(errSrc)!).map(([k, v]) => `${k}: ${str(v)}`) : errSrc ? [str(errSrc)] : [];
  return {
    key: `${str(id) || fallbackName}-${idx}`,
    fileName: str(pick(o, ["filename", "file_name", "original_filename", "name"])) || fallbackName,
    documentId: id !== undefined ? str(id) : null,
    status: str(pick(o, ["status", "outcome", "state", "result"])) || null,
    fields: fieldsSrc ? Object.entries(fieldsSrc).map(([k, v]) => [k, str(asObj(v)?.value ?? v)]) : [],
    errors,
    raw: item,
    approve: "idle",
  };
};

const listFromBulk = (data: unknown): unknown[] => {
  if (Array.isArray(data)) return data;
  const o = asObj(data) ?? {};
  const list = pick(o, ["results", "documents", "items", "outcomes", "files"]);
  return Array.isArray(list) ? list : [data];
};

const statusTone = (s: string | null) => {
  const v = (s || "").toLowerCase();
  if (/(approv|promot|success|done|extracted|ok|ready|complete)/.test(v)) return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (/(review|pending|queue|partial|warn)/.test(v)) return "bg-amber-50 text-amber-700 border-amber-200";
  if (/(fail|error|reject|invalid)/.test(v)) return "bg-red-50 text-red-700 border-red-200";
  return "bg-slate-100 text-slate-600 border-slate-200";
};

// ── Documents list (GET /documents) ──
type DocRow = Json & { document_id: string };
type ListCol = { key: string; label: string; sortKey?: string; num?: boolean };
// Extracted fields only — file/storage/audit metadata is left out of the table
const LIST_COLUMNS: ListCol[] = [
  { key: "status", label: "Status", sortKey: "status" },
  { key: "offer_ref", label: "Offer Ref", sortKey: "offer_ref" },
  { key: "offer_date", label: "Offer Date", sortKey: "offer_date" },
  { key: "customer_name", label: "Customer Name", sortKey: "customer_name" },
  { key: "customer_city", label: "City" },
  { key: "customer_state", label: "State" },
  { key: "contact_person", label: "Contact Person" },
  { key: "seller_gstin", label: "Seller GSTIN" },
  { key: "pre_freight_amount", label: "Pre-freight Amount", num: true },
  { key: "derived_freight_and_pf", label: "Freight & P&F", num: true },
  { key: "total_tax", label: "Total Tax", num: true },
  { key: "total_amount", label: "Total Amount", sortKey: "total_amount", num: true },
  { key: "currency", label: "Currency" },
  { key: "line_item_count", label: "Line Items", sortKey: "line_item_count", num: true },
  { key: "open_errors", label: "Errors", num: true },
  { key: "open_warnings", label: "Warnings", num: true },
];
const PAGE_SIZE = 25;
const fmtCell = (v: unknown, num?: boolean) => {
  if (v === null || v === undefined || v === "") return "";
  if (num && typeof v === "number") return v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  if (num && typeof v === "string" && v.trim() !== "" && !isNaN(Number(v))) return Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return str(v);
};

const prettyKey = (k: string) => k.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
const fileSize = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export default function DocumentExtraction() {
  const [mode, setMode] = useState<Mode>("single");
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [results, setResults] = useState<DocResult[]>([]);
  const [openRaw, setOpenRaw] = useState<Record<string, boolean>>({});
  const [exporting, setExporting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Documents viewer — GET /documents (server-side paging, sorting and search)
  const [viewing, setViewing] = useState(false);
  const [viewLoading, setViewLoading] = useState(false);
  const [docRows, setDocRows] = useState<DocRow[]>([]);
  const [docTotal, setDocTotal] = useState<number | null>(null);
  const [docPages, setDocPages] = useState(1);
  const [docPage, setDocPage] = useState(1);
  const [sortable, setSortable] = useState<string[]>([]);
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "uploaded_at", dir: "desc" });
  const [viewSearch, setViewSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const [selectedRows, setSelectedRows] = useState<Set<string>>(() => new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteReason, setDeleteReason] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(viewSearch.trim()), 400);
    return () => clearTimeout(t);
  }, [viewSearch]);
  // Any change to the query goes back to page 1 (where the API returns the total)
  useEffect(() => { setDocPage(1); }, [debouncedSearch, sort]);

  useEffect(() => {
    if (!viewing) return;
    let cancelled = false;
    setViewLoading(true);
    const params = new URLSearchParams({ page: String(docPage), size: String(PAGE_SIZE), sort: sort.key, dir: sort.dir });
    if (debouncedSearch) params.set("search", debouncedSearch);
    fetch(`${API}/documents?${params}`, { headers: { Accept: "application/json" } })
      .then(async res => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(errorText(data, `Could not load documents (${res.status})`));
        if (cancelled) return;
        const o = asObj(data) ?? {};
        const rows = (Array.isArray(o.rows) ? o.rows : Array.isArray(data) ? data : []) as DocRow[];
        setDocRows(rows);
        // The total is only sent on page 1 — keep the last one we got
        if (typeof o.total === "number") setDocTotal(o.total);
        if (typeof o.pages === "number") setDocPages(Math.max(1, o.pages));
        if (Array.isArray(o.sortable)) setSortable(o.sortable.map(str));
        setSelectedRows(new Set());
      })
      .catch(e => { if (!cancelled) toast.error(e instanceof Error ? e.message : "Could not load documents"); })
      .finally(() => { if (!cancelled) setViewLoading(false); });
    return () => { cancelled = true; };
  }, [viewing, docPage, sort, debouncedSearch, reloadTick]);

  const openViewer = () => {
    setViewSearch("");
    setDebouncedSearch("");
    setDocPage(1);
    setSelectedRows(new Set());
    setViewing(true);
    setReloadTick(t => t + 1);
  };
  const reloadList = () => setReloadTick(t => t + 1);

  // Header click: ascending → descending → back to newest uploads first
  const toggleSort = (key: string) =>
    setSort(s => (s.key !== key ? { key, dir: "asc" } : s.dir === "asc" ? { key, dir: "desc" } : { key: "uploaded_at", dir: "desc" }));

  const allVisibleSelected = docRows.length > 0 && docRows.every(r => selectedRows.has(r.document_id));
  const toggleRow = (id: string) => setSelectedRows(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAllVisible = () => setSelectedRows(prev => {
    const next = new Set(prev);
    docRows.forEach(r => (allVisibleSelected ? next.delete(r.document_id) : next.add(r.document_id)));
    return next;
  });

  // DELETE /documents/{id} — permanent on the server, so it asks first
  const deleteSelected = async () => {
    const ids = [...selectedRows];
    if (ids.length === 0) return;
    setDeleting(true);
    const reason = deleteReason.trim();
    const results = await Promise.allSettled(ids.map(async id => {
      const qs = reason ? `?reason=${encodeURIComponent(reason)}` : "";
      const res = await fetch(`${API}/documents/${encodeURIComponent(id)}${qs}`, { method: "DELETE", headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(errorText(await res.json().catch(() => ({})), `Delete failed (${res.status})`));
    }));
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    const ok = ids.length - failed.length;
    if (ok > 0) setDocTotal(t => (t === null ? t : Math.max(0, t - ok)));
    if (ok > 0) toast.success(`Deleted ${ok} document${ok !== 1 ? "s" : ""}`);
    if (failed.length > 0) toast.error(`${failed.length} could not be deleted: ${failed[0].reason instanceof Error ? failed[0].reason.message : "error"}`);
    setDeleting(false);
    setConfirmDelete(false);
    setDeleteReason("");
    setSelectedRows(new Set());
    // Stay in range if the last page emptied out
    if (ok >= docRows.length && docPage > 1) setDocPage(p => p - 1); else reloadList();
  };

  // Final (approved) table as an Excel file
  const downloadExcel = async () => {
    setExporting(true);
    try {
      const res = await fetch(`${API}/export.xlsx`, { headers: { Accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/octet-stream, */*" } });
      if (!res.ok) throw new Error(errorText(await res.json().catch(() => ({})), `Export failed (${res.status})`));
      const blob = await res.blob();
      const name = res.headers.get("content-disposition")?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i)?.[1];
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name ? decodeURIComponent(name) : `doc-to-data-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const addFiles = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const picked = Array.from(list);
    setFiles(prev => (mode === "single" ? [picked[0]] : [...prev, ...picked.filter(f => !prev.some(p => p.name === f.name && p.size === f.size))]));
  };

  const switchMode = (m: Mode) => {
    if (m === mode) return;
    setMode(m);
    setFiles(prev => (m === "single" ? prev.slice(0, 1) : prev));
  };

  const upload = async () => {
    if (files.length === 0) return;
    setUploading(true);
    try {
      const form = new FormData();
      if (mode === "single") form.append("file", files[0]);
      else files.forEach(f => form.append("files", f));
      const res = await fetch(`${API}/documents${mode === "bulk" ? "/bulk" : ""}`, { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(errorText(data, `Upload failed (${res.status})`));

      const items = mode === "single" ? [data] : listFromBulk(data);
      const parsed = items.map((it, i) => toResult(it, files[i]?.name ?? `Document ${i + 1}`, Date.now() + i));
      setResults(prev => [...parsed, ...prev]);
      setFiles([]);
      const missingId = parsed.filter(r => !r.documentId).length;
      toast.success(`${parsed.length} document${parsed.length !== 1 ? "s" : ""} processed`);
      if (missingId) toast.info(`${missingId} result${missingId !== 1 ? "s have" : " has"} no document ID, so ${missingId !== 1 ? "they" : "it"} can't be approved.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const approve = async (r: DocResult) => {
    if (!r.documentId) return;
    const set = (patch: Partial<DocResult>) => setResults(prev => prev.map(x => (x.key === r.key ? { ...x, ...patch } : x)));
    set({ approve: "loading", approveMessage: undefined });
    try {
      const res = await fetch(`${API}/documents/${encodeURIComponent(r.documentId)}/approve`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(errorText(data, `Approve failed (${res.status})`));
      const st = str(pick(asObj(data) ?? {}, ["status", "state"]));
      set({ approve: "done", status: st || "approved", approveMessage: undefined });
      toast.success(`${r.fileName} approved`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Approve failed";
      set({ approve: "error", approveMessage: msg });
      toast.error(msg);
    }
  };

  const approveAll = () => results.filter(r => r.documentId && r.approve !== "done" && r.approve !== "loading").forEach(approve);
  const pendingApprovals = results.filter(r => r.documentId && r.approve !== "done").length;

  return (
    <div className="max-w-[1400px] mx-auto px-3 py-4 space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 flex items-center justify-center flex-shrink-0">
            <FileScan className="w-6 h-6 text-blue-600" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xl font-bold text-slate-800">Doc To Data</h2>
            <p className="text-sm text-slate-500">Upload documents, review what was extracted, and approve them into the final table.</p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-3 flex-wrap ml-auto">
        <button
          onClick={openViewer}
          title="View the final (approved) table here"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-blue-50 border border-blue-100 text-blue-700 text-sm font-semibold hover:bg-blue-100 transition-colors"
        >
          <Eye className="w-4 h-4" /> View table
        </button>
        <button
          onClick={downloadExcel}
          disabled={exporting}
          title="Download the final (approved) table as Excel"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white border border-green-200 text-green-700 text-sm font-semibold hover:bg-green-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}
          {exporting ? "Preparing…" : "Download Excel"}
        </button>
        {/* Mode switch */}
        <div className="inline-flex items-center gap-1 p-1 bg-gray-100 rounded-full">
          {([["single", "Single upload", FileText], ["bulk", "Bulk upload", Files]] as const).map(([m, label, Icon]) => (
            <button
              key={m}
              onClick={() => switchMode(m)}
              className={`inline-flex items-center gap-2 px-5 py-2 rounded-full text-sm font-semibold transition-colors ${mode === m ? "bg-blue-600 text-white shadow-sm" : "text-slate-700 hover:bg-white"}`}
            >
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </div>
        </div>
      </div>

      {/* Upload card */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5">
        <div
          onClick={() => !uploading && inputRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={e => { e.preventDefault(); setDragging(false); if (!uploading) addFiles(e.dataTransfer.files); }}
          className={`rounded-2xl border-2 border-dashed px-6 py-10 flex flex-col items-center text-center cursor-pointer transition-colors ${dragging ? "border-blue-500 bg-blue-50" : "border-blue-200 bg-blue-50/40 hover:border-blue-400 hover:bg-blue-50"} ${uploading ? "opacity-60 cursor-not-allowed" : ""}`}
        >
          <div className="w-14 h-14 rounded-full bg-white border border-blue-100 shadow-sm flex items-center justify-center mb-3">
            <UploadCloud className="w-7 h-7 text-blue-600" />
          </div>
          <p className="text-base font-semibold text-slate-800">
            {mode === "single" ? "Drop a document here, or click to choose" : "Drop documents here, or click to choose several"}
          </p>
          <p className="text-sm text-slate-500 mt-1">
            {mode === "single" ? "One file is extracted at a time." : "Files are processed one by one; one bad file won't stop the rest."}
          </p>
          <input
            ref={inputRef}
            type="file"
            multiple={mode === "bulk"}
            className="hidden"
            onChange={e => { addFiles(e.target.files); e.target.value = ""; }}
          />
        </div>

        {files.length > 0 && (
          <div className="mt-4">
            <div className="flex items-center justify-between mb-2">
              <p className="text-sm font-semibold text-slate-700">{files.length} file{files.length !== 1 ? "s" : ""} selected</p>
              {files.length > 1 && (
                <button onClick={() => setFiles([])} disabled={uploading} className="text-sm text-slate-500 hover:text-red-600 disabled:opacity-40">Clear all</button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {files.map((f, i) => (
                <span key={`${f.name}-${i}`} className="inline-flex items-center gap-2 pl-3 pr-1.5 py-1.5 bg-white border border-blue-200 rounded-full text-sm text-blue-700">
                  <FileText className="w-4 h-4 flex-shrink-0" />
                  <span className="max-w-[220px] truncate font-medium" title={f.name}>{f.name}</span>
                  <span className="text-xs text-slate-400">{fileSize(f.size)}</span>
                  <button onClick={() => setFiles(prev => prev.filter((_, j) => j !== i))} disabled={uploading} className="p-0.5 rounded-full text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-40" title="Remove">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="mt-5 flex justify-end">
          <button
            onClick={upload}
            disabled={files.length === 0 || uploading}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition-colors disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
            {uploading ? "Extracting…" : mode === "single" ? "Upload & extract" : `Upload ${files.length || ""} & extract`}
          </button>
        </div>
      </div>

      {/* Results */}
      {uploading && results.length === 0 && (
        <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3" aria-busy="true">
          {[0, 1].map(i => (
            <div key={i} className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-xl bg-slate-200/80 animate-pulse" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-1/3 rounded-full bg-slate-200/80 animate-pulse" />
                <div className="h-3 w-1/2 rounded-full bg-slate-200/80 animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      )}

      {results.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h3 className="text-base font-semibold text-slate-800">
              Extraction results <span className="ml-1 text-sm font-normal text-slate-400">({results.length})</span>
            </h3>
            <div className="flex items-center gap-2">
              {pendingApprovals > 1 && (
                <button onClick={approveAll} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700">
                  <BadgeCheck className="w-4 h-4" /> Approve all ({pendingApprovals})
                </button>
              )}
              <button onClick={() => { setResults([]); setOpenRaw({}); }} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-gray-200 text-slate-600 text-sm font-semibold hover:bg-gray-50">
                <RotateCcw className="w-4 h-4" /> Clear results
              </button>
            </div>
          </div>

          {results.map(r => (
            <div key={r.key} className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${r.approve === "done" ? "border-emerald-200" : "border-gray-200"}`}>
              {/* Card header */}
              <div className="flex items-center gap-4 px-5 py-4 flex-wrap">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${r.approve === "done" ? "bg-emerald-50" : "bg-blue-50"}`}>
                  {r.approve === "done" ? <CheckCircle2 className="w-5 h-5 text-emerald-600" /> : <FileText className="w-5 h-5 text-blue-600" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-base font-semibold text-slate-800 truncate" title={r.fileName}>{r.fileName}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Document ID:{" "}
                    {r.documentId ? <span className="font-mono text-slate-700">{r.documentId}</span> : <span className="italic text-slate-400">not returned</span>}
                  </p>
                </div>
                {r.status && (
                  <span className={`px-3 py-1 rounded-full border text-xs font-semibold capitalize ${statusTone(r.status)}`}>{r.status.replace(/_/g, " ")}</span>
                )}
                <button
                  onClick={() => approve(r)}
                  disabled={!r.documentId || r.approve === "loading" || r.approve === "done"}
                  title={!r.documentId ? "No document ID in the response" : undefined}
                  className={`inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-sm font-semibold transition-colors ${
                    r.approve === "done"
                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default"
                      : "bg-emerald-600 text-white hover:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed"
                  }`}
                >
                  {r.approve === "loading" ? <Loader2 className="w-4 h-4 animate-spin" /> : <BadgeCheck className="w-4 h-4" />}
                  {r.approve === "done" ? "Approved" : r.approve === "loading" ? "Approving…" : r.approve === "error" ? "Retry approve" : "Approve"}
                </button>
              </div>

              {r.approveMessage && (
                <div className="mx-5 mb-3 px-4 py-2.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" /> {r.approveMessage}
                </div>
              )}

              {r.errors.length > 0 && (
                <div className="mx-5 mb-3 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-800">
                  <p className="font-semibold mb-1 flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> Needs attention</p>
                  <ul className="list-disc pl-5 space-y-0.5">{r.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
                </div>
              )}

              {r.fields.length > 0 && (
                <div className="mx-5 mb-4 rounded-xl border border-gray-200 overflow-hidden">
                  <table className="min-w-full">
                    <thead className="bg-blue-500">
                      <tr>
                        <th className="px-4 py-2.5 text-left text-xs font-bold text-white uppercase tracking-wide w-1/3">Field</th>
                        <th className="px-4 py-2.5 text-left text-xs font-bold text-white uppercase tracking-wide">Extracted value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {r.fields.map(([k, v]) => (
                        <tr key={k} className="hover:bg-gray-50">
                          <td className="px-4 py-2.5 text-sm font-medium text-slate-700">{prettyKey(k)}</td>
                          <td className="px-4 py-2.5 text-sm text-slate-600 break-words">{v || <span className="italic text-slate-300">empty</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Raw response — the API's exact output, for anything the summary above doesn't cover */}
              <div className="border-t border-gray-100">
                <button
                  onClick={() => setOpenRaw(p => ({ ...p, [r.key]: !p[r.key] }))}
                  className="w-full flex items-center justify-between px-5 py-2.5 text-xs font-semibold text-slate-500 hover:bg-gray-50"
                >
                  Raw response {openRaw[r.key] ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {openRaw[r.key] && (
                  <pre className="mx-5 mb-4 p-3 bg-slate-900 text-slate-100 rounded-xl text-xs overflow-auto max-h-72">{JSON.stringify(r.raw, null, 2)}</pre>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Documents viewer (GET /documents, DELETE /documents/{id}) ── */}
      {viewing && (
        <div className="fixed inset-0 z-[90] bg-black/50 flex items-center justify-center p-4" onClick={() => !deleting && setViewing(false)}>
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-7xl max-h-[90vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200 flex-wrap">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-green-50 flex items-center justify-center flex-shrink-0">
                  <FileSpreadsheet className="w-5 h-5 text-green-600" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-slate-800">Documents</h3>
                  <p className="text-xs text-slate-500">
                    {docTotal !== null ? `${docTotal} document${docTotal !== 1 ? "s" : ""}` : viewLoading ? "Loading…" : `${docRows.length} on this page`}
                    {selectedRows.size > 0 && <> · <span className="text-blue-600 font-semibold">{selectedRows.size} selected</span></>}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {selectedRows.size > 0 && (
                  <button
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-red-50 border border-red-200 text-red-600 text-sm font-semibold hover:bg-red-600 hover:text-white transition-colors"
                    title="Delete the checked documents"
                  >
                    <Trash2 className="w-4 h-4" /> Delete ({selectedRows.size})
                  </button>
                )}
                <div className="relative">
                  <input
                    type="text"
                    value={viewSearch}
                    onChange={e => setViewSearch(e.target.value)}
                    placeholder="Search documents…"
                    className="w-56 pl-4 pr-9 py-2 text-sm border border-gray-200 rounded-full outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                  />
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
                <button onClick={reloadList} disabled={viewLoading} className="p-2 rounded-full border border-gray-200 text-slate-500 hover:text-blue-600 hover:bg-blue-50 disabled:opacity-40" title="Refresh">
                  <RefreshCw className={`w-4 h-4 ${viewLoading ? "animate-spin" : ""}`} />
                </button>
                <button onClick={downloadExcel} disabled={exporting} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-green-600 text-white text-sm font-semibold hover:bg-green-700 disabled:opacity-50" title="Download the final table as Excel">
                  {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />} Download
                </button>
                <button onClick={() => setViewing(false)} disabled={deleting} className="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-40" title="Close">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Table */}
            <div className="flex-1 overflow-auto mx-6 mt-4 rounded-xl border border-gray-200">
              {viewLoading && docRows.length === 0 ? (
                <div className="divide-y divide-gray-100" aria-busy="true">
                  <div className="h-11 bg-blue-500/80 animate-pulse" />
                  {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="flex gap-6 px-4 py-3.5">
                      {[0, 1, 2, 3].map(c => <div key={c} className="h-3.5 flex-1 rounded-full bg-slate-200/80 animate-pulse" />)}
                    </div>
                  ))}
                </div>
              ) : (
                <table className={`min-w-full text-sm transition-opacity ${viewLoading ? "opacity-50" : ""}`}>
                  <thead className="bg-blue-500 sticky top-0 z-10">
                    <tr>
                      <th className="pl-4 pr-1 py-3 w-8">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={toggleAllVisible}
                          disabled={docRows.length === 0}
                          className="w-4 h-4 accent-white cursor-pointer align-middle"
                          title="Select all on this page"
                        />
                      </th>
                      <th className="px-3 py-3 text-left text-xs font-bold text-white w-12">#</th>
                      {LIST_COLUMNS.map(col => {
                        const canSort = !!col.sortKey && (sortable.length === 0 || sortable.includes(col.sortKey));
                        const active = canSort && sort.key === col.sortKey;
                        return (
                          <th key={col.key} className={`px-4 py-3 text-xs font-bold text-white uppercase tracking-wide whitespace-nowrap ${col.num ? "text-right" : "text-left"}`}>
                            {canSort ? (
                              <button type="button" onClick={() => toggleSort(col.sortKey!)} className="inline-flex items-center gap-1.5 uppercase tracking-wide hover:text-blue-100" title="Sort by this column">
                                {col.label}
                                {active
                                  ? sort.dir === "asc" ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />
                                  : <ArrowUpDown className="w-3.5 h-3.5 opacity-50" />}
                              </button>
                            ) : col.label}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {docRows.length === 0 ? (
                      <tr><td colSpan={LIST_COLUMNS.length + 2} className="text-center text-slate-400 py-10">{debouncedSearch ? <>No documents match &quot;{debouncedSearch}&quot;</> : "No documents yet. Upload one to get started."}</td></tr>
                    ) : docRows.map((r, ri) => {
                      const id = r.document_id;
                      const checked = selectedRows.has(id);
                      return (
                        <tr key={id} onClick={() => toggleRow(id)} className={`cursor-pointer ${checked ? "bg-blue-50" : ri % 2 ? "bg-slate-50/60 hover:bg-blue-50/50" : "bg-white hover:bg-blue-50/50"}`}>
                          <td className="pl-4 pr-1 py-2.5" onClick={e => e.stopPropagation()}>
                            <input type="checkbox" checked={checked} onChange={() => toggleRow(id)} className="w-4 h-4 accent-blue-600 cursor-pointer align-middle" />
                          </td>
                          <td className="px-3 py-2.5 text-xs text-slate-400">{(docPage - 1) * PAGE_SIZE + ri + 1}</td>
                          {LIST_COLUMNS.map(col => {
                            if (col.key === "status") {
                              const s = str(r.status);
                              return (
                                <td key={col.key} className="px-4 py-2.5 whitespace-nowrap">
                                  <span className={`inline-flex px-2.5 py-0.5 rounded-full border text-xs font-semibold capitalize ${statusTone(s)}`} title={str(r.error_message) || s}>
                                    {s.replace(/_/g, " ") || "—"}
                                  </span>
                                </td>
                              );
                            }
                            const text = fmtCell(r[col.key], col.num);
                            const isIssue = (col.key === "open_errors" || col.key === "open_warnings") && Number(r[col.key]) > 0;
                            return (
                              <td
                                key={col.key}
                                className={`px-4 py-2.5 whitespace-nowrap max-w-[320px] truncate ${col.num ? "text-right tabular-nums" : ""} ${isIssue ? (col.key === "open_errors" ? "text-red-600 font-semibold" : "text-amber-600 font-semibold") : "text-slate-700"}`}
                                title={text}
                              >
                                {text}
                                {col.key === "seller_gstin" && text && r.seller_gstin_valid === false && (
                                  <span className="ml-1.5 text-[10px] font-bold text-red-600" title="GSTIN failed validation">INVALID</span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Pagination */}
            <div className="flex items-center justify-between gap-3 px-6 py-3 text-sm text-slate-500">
              <span>
                {docRows.length > 0
                  ? `Showing ${(docPage - 1) * PAGE_SIZE + 1}–${(docPage - 1) * PAGE_SIZE + docRows.length}${docTotal !== null ? ` of ${docTotal}` : ""}`
                  : ""}
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setDocPage(p => Math.max(1, p - 1))}
                  disabled={docPage <= 1 || viewLoading}
                  className="px-3 py-1.5 rounded-full border border-gray-200 font-semibold text-slate-600 hover:bg-blue-50 hover:text-blue-600 disabled:opacity-40 disabled:hover:bg-transparent"
                >
                  Previous
                </button>
                <span className="px-2">Page {docPage} of {docPages}</span>
                <button
                  onClick={() => setDocPage(p => Math.min(docPages, p + 1))}
                  disabled={docPage >= docPages || viewLoading}
                  className="px-3 py-1.5 rounded-full border border-gray-200 font-semibold text-slate-600 hover:bg-blue-50 hover:text-blue-600 disabled:opacity-40 disabled:hover:bg-transparent"
                >
                  Next
                </button>
              </div>
            </div>

            {/* Delete confirmation */}
            {confirmDelete && (
              <div className="absolute inset-0 z-20 bg-black/30 flex items-center justify-center p-4" onClick={() => !deleting && setConfirmDelete(false)}>
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-full bg-red-50 flex items-center justify-center flex-shrink-0">
                      <Trash2 className="w-5 h-5 text-red-600" />
                    </div>
                    <div>
                      <h4 className="text-base font-bold text-slate-800">
                        Delete {selectedRows.size} document{selectedRows.size !== 1 ? "s" : ""}?
                      </h4>
                      <p className="text-sm text-slate-500 mt-1">
                        This permanently deletes the document and everything extracted from it (offer, line items, issues and analytics rows). It can&apos;t be undone here.
                      </p>
                    </div>
                  </div>
                  <label className="block text-xs font-semibold text-slate-600 mt-5 mb-1.5">Reason (optional)</label>
                  <input
                    type="text"
                    value={deleteReason}
                    onChange={e => setDeleteReason(e.target.value)}
                    placeholder="e.g. Duplicate upload"
                    className="w-full px-4 py-2 text-sm border border-gray-200 rounded-xl outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                    disabled={deleting}
                  />
                  <div className="flex justify-end gap-2 mt-6">
                    <button
                      onClick={() => setConfirmDelete(false)}
                      disabled={deleting}
                      className="px-4 py-2 rounded-full border border-gray-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={deleteSelected}
                      disabled={deleting}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-60"
                    >
                      {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                      {deleting ? "Deleting…" : "Delete"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
