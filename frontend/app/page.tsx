"use client";

import JSZip from "jszip";
import { useCallback, useMemo, useRef, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

type Confidence = "high" | "medium" | "low";

type Doc = {
  id: string;
  file: File;
  status: "pending" | "classifying" | "done" | "error";
  isPaystub: boolean;
  confidence?: Confidence;
  documentType?: string;
  reason?: string;
  payDate?: string; // YYYY-MM-DD
  payDateAutofilled?: boolean;
  errorMsg?: string;
};

type Classification = {
  isPaystub: boolean;
  confidence: Confidence;
  documentType: string;
  reason: string;
  payDate: string | null;
};

function sanitize(s: string): string {
  return s.trim().replace(/[^A-Za-z0-9]+/g, "").slice(0, 40);
}

function extOf(name: string): string {
  const m = name.match(/\.[A-Za-z0-9]+$/);
  return m ? m[0] : "";
}

async function walkEntry(entry: FileSystemEntry, out: File[]): Promise<void> {
  if (entry.isFile) {
    const f = await new Promise<File>((res, rej) =>
      (entry as FileSystemFileEntry).file(res, rej),
    );
    out.push(f);
    return;
  }
  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const entries = await new Promise<FileSystemEntry[]>((res, rej) =>
      reader.readEntries(res, rej),
    );
    await Promise.all(entries.map((e) => walkEntry(e, out)));
  }
}

async function classifyFile(file: File): Promise<Classification> {
  const fd = new FormData();
  fd.append("file", file);
  const r = await fetch(`${API_URL}/classify`, { method: "POST", body: fd });
  if (!r.ok) throw new Error(`classify failed: ${r.status}`);
  return r.json();
}

export default function Page() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [company, setCompany] = useState("");
  const [over, setOver] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const updateDoc = useCallback((id: string, patch: Partial<Doc>) => {
    setDocs((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }, []);

  const handleFiles = useCallback(
    async (files: FileList | File[]) => {
      const arr = Array.from(files);
      const newDocs: Doc[] = arr.map((f) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file: f,
        status: "classifying",
        isPaystub: false,
      }));
      setDocs((prev) => [...prev, ...newDocs]);

      await Promise.all(
        newDocs.map(async (d) => {
          try {
            const c = await classifyFile(d.file);
            const patch: Partial<Doc> = { status: "done", ...c };
            if (c.payDate) {
              patch.payDate = c.payDate;
              patch.payDateAutofilled = true;
            }
            updateDoc(d.id, patch);
          } catch (e) {
            const msg = e instanceof Error ? e.message : "unknown error";
            updateDoc(d.id, { status: "error", errorMsg: msg });
          }
        }),
      );
    },
    [updateDoc],
  );

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    const items = Array.from(e.dataTransfer.items);
    const collected: File[] = [];
    await Promise.all(
      items.map(async (it) => {
        const entry = it.webkitGetAsEntry?.();
        if (entry) {
          await walkEntry(entry, collected);
        } else {
          const f = it.getAsFile?.();
          if (f) collected.push(f);
        }
      }),
    );
    if (collected.length) handleFiles(collected);
  };

  const move = (id: string, toPaystub: boolean) =>
    updateDoc(id, { isPaystub: toPaystub });

  const remove = (id: string) =>
    setDocs((prev) => prev.filter((d) => d.id !== id));

  const view = (file: File) => {
    const url = URL.createObjectURL(file);
    window.open(url, "_blank", "noopener,noreferrer");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const paystubs = useMemo(() => docs.filter((d) => d.isPaystub), [docs]);
  const others = useMemo(() => docs.filter((d) => !d.isPaystub), [docs]);

  const missingFields: string[] = [];
  if (!firstName.trim()) missingFields.push("first name");
  if (!lastName.trim()) missingFields.push("last name");
  if (!company.trim()) missingFields.push("company");
  const stubsMissingDate = paystubs.filter((d) => !d.payDate).length;
  if (stubsMissingDate > 0)
    missingFields.push(
      `${stubsMissingDate} pay-stub date${stubsMissingDate === 1 ? "" : "s"}`,
    );
  const canDownload = paystubs.length > 0 && missingFields.length === 0;

  const renamedFor = (d: Doc): string => {
    if (!d.payDate) return d.file.name;
    const [y, m, day] = d.payDate.split("-");
    return `paystub_${sanitize(firstName)}_${sanitize(lastName)}_${sanitize(company)}_${m}_${day}_${y}${extOf(d.file.name)}`;
  };

  const download = async () => {
    setDownloading(true);
    try {
      const zip = new JSZip();
      const seen = new Map<string, number>();
      for (const d of paystubs) {
        let name = renamedFor(d);
        const count = seen.get(name) ?? 0;
        if (count > 0) {
          const ext = extOf(name);
          name = `${name.slice(0, name.length - ext.length)}_${count + 1}${ext}`;
        }
        seen.set(renamedFor(d), count + 1);
        zip.file(name, d.file);
      }
      const blob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `paystubs_${sanitize(lastName) || "export"}.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <main>
      <h1>FastDocSort</h1>
      <p className="subtitle">
        Loan application documents. Pay stubs are automatically renamed according to
        bank convention.
      </p>

      <div
        className={`dropzone${over ? " over" : ""}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <strong>Drop files here</strong> or click to browse
        <div style={{ fontSize: "0.85rem", color: "#777", marginTop: "0.5rem" }}>
          PDF, PNG, JPG, HEIC
        </div>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.png,.jpg,.jpeg,.heic"
          onChange={(e) => e.target.files && handleFiles(e.target.files)}
        />
      </div>

      <div className="borrower">
        <label>
          First name
          <input value={firstName} onChange={(e) => setFirstName(e.target.value)} />
        </label>
        <label>
          Last name
          <input value={lastName} onChange={(e) => setLastName(e.target.value)} />
        </label>
        <label>
          Company
          <input value={company} onChange={(e) => setCompany(e.target.value)} />
        </label>
      </div>

      <div className="columns">
        <section className="column">
          <h2>Pay stubs ({paystubs.length})</h2>
          {paystubs.length === 0 && <div className="empty">No pay stubs yet.</div>}
          {paystubs.map((d) => (
            <div key={d.id} className="doc">
              <div className="name">
                {d.payDate ? renamedFor(d) : `${d.file.name} (pick a date →)`}
              </div>
              <div>
                <button onClick={() => view(d.file)}>View</button>{" "}
                <button onClick={() => move(d.id, false)}>→ Other</button>{" "}
                <button onClick={() => remove(d.id)}>✕</button>
              </div>
              <input
                type="date"
                value={d.payDate ?? ""}
                onChange={(e) =>
                  updateDoc(d.id, {
                    payDate: e.target.value,
                    payDateAutofilled: false,
                  })
                }
                style={
                  d.payDateAutofilled
                    ? { borderColor: "#2563eb", background: "#eef4ff" }
                    : undefined
                }
              />
              {d.payDateAutofilled && (
                <div className="meta" style={{ color: "#2563eb" }}>
                  Auto-filled from document — verify before downloading.
                </div>
              )}
              <div className="meta">
                {d.status === "classifying" && "Classifying…"}
                {d.status === "done" && (
                  <span className={`conf-${d.confidence}`}>
                    {d.documentType} · {d.confidence} confidence · {d.reason}
                  </span>
                )}
                {d.status === "error" && <span className="error">{d.errorMsg}</span>}
              </div>
            </div>
          ))}
        </section>

        <section className="column">
          <h2>Other documents ({others.length})</h2>
          {others.length === 0 && <div className="empty">No other documents yet.</div>}
          {others.map((d) => (
            <div key={d.id} className="doc">
              <div className="name">{d.file.name}</div>
              <div>
                <button onClick={() => view(d.file)}>View</button>{" "}
                <button onClick={() => move(d.id, true)}>→ Pay stub</button>{" "}
                <button onClick={() => remove(d.id)}>✕</button>
              </div>
              <div className="meta">
                {d.status === "classifying" && "Classifying…"}
                {d.status === "done" && (
                  <span className={`conf-${d.confidence}`}>
                    {d.documentType} · {d.confidence} confidence · {d.reason}
                  </span>
                )}
                {d.status === "error" && <span className="error">{d.errorMsg}</span>}
              </div>
            </div>
          ))}
        </section>
      </div>

      <div className="actions">
        <button
          className="primary"
          disabled={!canDownload || downloading}
          onClick={download}
        >
          {downloading ? "Building zip…" : "Download renamed pay stubs"}
        </button>
        {!canDownload && paystubs.length > 0 && (
          <span style={{ fontSize: "0.85rem", color: "#777" }}>
            Still need: {missingFields.join(", ")}.
          </span>
        )}
      </div>
    </main>
  );
}
