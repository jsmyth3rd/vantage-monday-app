import { useState, useRef, useCallback } from "react";

// ─── Vantage brand palette ────────────────────────────────────────────────────
const VANTAGE_RED    = "#C8281E";
const VANTAGE_NAVY   = "#1D2B3A";
const VANTAGE_STEEL  = "#2E4057";
const VANTAGE_LIGHT  = "#F4F6F8";
const VANTAGE_WHITE  = "#FFFFFF";
const VANTAGE_BORDER = "#D9DDE3";
const VANTAGE_MUTED  = "#6B7A8D";

// ─── Board configuration ─────────────────────────────────────────────────────
const BOARD_ID = "8638011577";
const WORKER_URL = "https://vantage-monday-proxy.john-c31.workers.dev";

// ─── Dropdown options ─────────────────────────────────────────────────────────
const STATUS_OPTIONS = [
  "On Market - Vantage", "On Market - Other", "Off-market",
  "LA Expiring", "LA Expired", "Partially Leased",
  "Fully Leased", "Closed", "Archive",
];

const PROPERTY_TYPES = ["Sale", "Lease", "Sale or Lease"];

const PROPERTY_CATEGORIES = [
  "Business", "Healthcare", "Industrial", "Investment", "Land",
  "Multifamily", "Office", "Residential", "Retail", "Specialty & Hospitality",
];

const LEASE_TYPES = ["NNN", "Gross", "Modified Gross", "Full Service", "Net"];

// ─── Field group definitions ──────────────────────────────────────────────────
const FIELD_GROUPS = [
  {
    label: "Property Details",
    icon: "\u{1F3E2}",
    fields: [
      { key: "propertyName", label: "Property Name (Street Address)", type: "text" },
      { key: "location", label: "Full Address", type: "text" },
      { key: "propertyType", label: "Transaction Type", type: "select", options: PROPERTY_TYPES },
      { key: "propertyCategory", label: "Property Description", type: "select", options: PROPERTY_CATEGORIES },
      { key: "totalSqFt", label: "Total Building SF", type: "text" },
      { key: "availableSqFt", label: "Available SF", type: "text" },
      { key: "landSize", label: "Land Size (Acres)", type: "text" },
      { key: "zoning", label: "Zoning", type: "text" },
      { key: "taxes", label: "Annual Taxes ($)", type: "text" },
    ],
  },
  {
    label: "Listing Terms",
    icon: "\u{1F4CB}",
    fields: [
      { key: "status", label: "Status", type: "select", options: STATUS_OPTIONS },
      { key: "leaseType", label: "Lease Type", type: "select", options: LEASE_TYPES },
      { key: "offeringPrice", label: "Offering Price / Lease Rate", type: "text" },
      { key: "dateListingAgreement", label: "Agreement Date", type: "date" },
      { key: "listingExpirationDate", label: "Listing Expiration Date", type: "date" },
      { key: "listingCommission", label: "Listing Commission %", type: "text" },
    ],
  },
  {
    label: "Owner Information",
    icon: "\u{1F464}",
    fields: [
      { key: "ownerEntity", label: "Ownership Entity", type: "text" },
      { key: "ownerName", label: "Owner / Contact Name", type: "text" },
      { key: "ownerAddress", label: "Owner Address", type: "text" },
      { key: "ownerPhone", label: "Owner Phone", type: "text" },
      { key: "ownerEmail", label: "Owner Email", type: "text" },
    ],
  },
  {
    label: "Additional Details",
    icon: "\u2699\uFE0F",
    fields: [
      { key: "docusignEnvelopeId", label: "DocuSign Envelope ID", type: "text" },
      { key: "notes", label: "Notes", type: "textarea" },
    ],
  },
];

// ─── Utilities ────────────────────────────────────────────────────────────────

function fileToBase64(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result.split(",")[1]);
    r.onerror = () => rej(new Error("Read failed"));
    r.readAsDataURL(file);
  });
}

function parseExtractedFields(text) {
  try {
    const clean = text.replace(/```json|```/g, "").trim();
    const start = clean.indexOf("{");
    const end = clean.lastIndexOf("}");
    if (start === -1 || end === -1) return null;
    return JSON.parse(clean.slice(start, end + 1));
  } catch {
    return null;
  }
}

// ─── Extraction prompt ────────────────────────────────────────────────────────

const EXTRACTION_PROMPT = `You are an AI assistant for Vantage Real Estate Services. Extract ALL key information from this commercial real estate listing agreement and return ONLY a valid JSON object (no markdown, no preamble) with these exact keys:
{
  "propertyName": "",
  "location": "",
  "propertyType": "",
  "propertyCategory": "",
  "totalSqFt": "",
  "availableSqFt": "",
  "landSize": "",
  "zoning": "",
  "taxes": "",
  "status": "On Market - Vantage",
  "leaseType": "",
  "offeringPrice": "",
  "dateListingAgreement": "",
  "listingExpirationDate": "",
  "listingCommission": "",
  "ownerEntity": "",
  "ownerName": "",
  "ownerAddress": "",
  "ownerPhone": "",
  "ownerEmail": "",
  "docusignEnvelopeId": "",
  "notes": ""
}
IMPORTANT RULES:
- propertyName: ALWAYS use the street address only (e.g. "95 Connecticut Drive, Burlington, NJ 08016"). Never use a business name, property name, or tenant name even if one appears in the document.
- location: The full property address including street, city, state, zip.
- propertyType: Must be exactly one of: "Sale", "Lease", "Sale or Lease". Determine from the agreement type — lease agreements = "Lease", sale agreements = "Sale", agreements offering both = "Sale or Lease".
- propertyCategory: Must be exactly one of: "Business", "Healthcare", "Industrial", "Investment", "Land", "Multifamily", "Office", "Residential", "Retail", "Specialty & Hospitality". Choose based on the property's current use and zoning. Boat building / marina = "Specialty & Hospitality". Warehouse / flex / manufacturing = "Industrial". Office = "Office".
- listingCommission: Extract the Year 1 commission percentage from the commission schedule.
- For dates use YYYY-MM-DD format.
- notes: Any unusual or notable handwritten annotations, excluded parties, or special conditions found in the document.
- docusignEnvelopeId: Extract from the DocuSign header if present.
Return ONLY the JSON object.`;

// ─── Main Component ───────────────────────────────────────────────────────────

export default function VantageApp({ monday, context }) {
  const [stage, setStage] = useState("upload");
  const [fileName, setFileName] = useState("");
  const [pdfBase64, setPdfBase64] = useState(null);
  const [fields, setFields] = useState({});
  const [error, setError] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [sendingProgress, setSendingProgress] = useState(0);
  const [createdItemId, setCreatedItemId] = useState(null);
  const fileRef = useRef();

  const handleFile = useCallback(async (file) => {
    if (!file || file.type !== "application/pdf") {
      setError("Please upload a PDF file.");
      return;
    }
    setError(null);
    setFileName(file.name);
    const b64 = await fileToBase64(file);
    setPdfBase64(b64);
    setStage("extracting");
    await extractFields(b64);
  }, []);

  const extractFields = async (b64) => {
    try {
      // Call Claude API via Cloudflare Worker proxy
      const response = await fetch(WORKER_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 1000,
          messages: [{
            role: "user",
            content: [
              {
                type: "document",
                source: { type: "base64", media_type: "application/pdf", data: b64 },
              },
              { type: "text", text: EXTRACTION_PROMPT },
            ],
          }],
        }),
      });

      const data = await response.json();
      const text = data.content?.map((c) => c.text || "").join("") || "";
      const parsed = parseExtractedFields(text);
      if (!parsed) throw new Error("Could not parse extracted data.");
      setFields(parsed);
      setStage("review");
    } catch (e) {
      setError("Extraction failed: " + e.message);
      setStage("upload");
    }
  };

  const handleFieldChange = (key, value) => {
    setFields((prev) => ({ ...prev, [key]: value }));
  };

  const handleSendToMonday = async () => {
    setStage("sending");
    setSendingProgress(0);

    try {
      // Step 1: Connect
      setSendingProgress(1);

      // Step 2: Get column IDs via monday-sdk-js
      setSendingProgress(2);
      const colQuery = `{ boards(ids: [${BOARD_ID}]) { columns { id title type } } }`;
      const colResponse = await monday.api(colQuery);
      const columns = colResponse.data.boards[0].columns;

      // Helper: find column id by title (case-insensitive partial match)
      const col = (title) => {
        const match = columns.find((c) =>
          c.title.toLowerCase().includes(title.toLowerCase())
        );
        return match ? match.id : null;
      };

      // Step 3: Build column values payload
      setSendingProgress(3);
      const colVals = {};

      const set = (title, value) => {
        const id = col(title);
        if (id && value) colVals[id] = value;
      };

      // Location / address (text column)
      set("location", fields.location || "");

      // Status dropdown
      const statusColId = col("status");
      if (statusColId && fields.status) {
        colVals[statusColId] = { label: fields.status };
      }

      // Property Type dropdown
      const propTypeColId = col("property type");
      if (propTypeColId && fields.propertyType) {
        colVals[propTypeColId] = { label: fields.propertyType };
      }

      // Property Description dropdown
      const propDescColId = col("property description");
      if (propDescColId && fields.propertyCategory) {
        colVals[propDescColId] = { label: fields.propertyCategory };
      }

      // Lease Type dropdown
      const leaseTypeColId = col("lease type");
      if (leaseTypeColId && fields.leaseType) {
        colVals[leaseTypeColId] = { label: fields.leaseType };
      }

      // Text / number columns
      set("land size", fields.landSize || "");
      set("zoning", fields.zoning || "");
      set("taxes", fields.taxes || "");
      set("listing %", fields.listingCommission || "");
      set("vpm", fields.offeringPrice || "");

      // Date columns — Monday expects { date: "YYYY-MM-DD" }
      const listingExpColId = col("listing expiration");
      if (listingExpColId && fields.listingExpirationDate) {
        colVals[listingExpColId] = { date: fields.listingExpirationDate };
      }

      const datListedColId = col("date listed");
      if (datListedColId && fields.dateListingAgreement) {
        colVals[datListedColId] = { date: fields.dateListingAgreement };
      }

      // Step 4: Create the item via monday-sdk-js
      setSendingProgress(4);
      const columnValuesJson = JSON.stringify(JSON.stringify(colVals));
      const itemName = fields.propertyName || fields.location || "New Property";
      const createQuery = `
        mutation {
          create_item(
            board_id: ${BOARD_ID},
            item_name: ${JSON.stringify(itemName)},
            column_values: ${columnValuesJson}
          ) { id name }
        }
      `;
      const createResponse = await monday.api(createQuery);

      if (createResponse.errors) {
        throw new Error(createResponse.errors[0].message);
      }

      const createdItem = createResponse.data.create_item;
      setCreatedItemId(createdItem.id);
      setStage("success");
    } catch (err) {
      setError("Monday.com error: " + err.message);
      setStage("review");
    }
  };

  const reset = () => {
    setStage("upload");
    setFields({});
    setFileName("");
    setPdfBase64(null);
    setError(null);
    setSendingProgress(0);
    setCreatedItemId(null);
  };

  return (
    <div style={{
      minHeight: "100vh",
      background: VANTAGE_LIGHT,
      fontFamily: "'Georgia', 'Times New Roman', serif",
    }}>
      {/* Header */}
      <header style={{
        background: VANTAGE_NAVY,
        padding: "0 40px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        height: 68,
        boxShadow: "0 2px 8px rgba(0,0,0,0.18)",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 0 }}>
          <div style={{ display: "flex", flexDirection: "column", lineHeight: 1 }}>
            <span style={{
              color: VANTAGE_WHITE,
              fontFamily: "'Georgia', serif",
              fontStyle: "italic",
              fontSize: 26,
              letterSpacing: 2,
              fontWeight: "normal",
            }}>vantage</span>
            <div style={{
              background: VANTAGE_RED,
              color: VANTAGE_WHITE,
              fontSize: 8,
              letterSpacing: 3,
              fontFamily: "sans-serif",
              fontWeight: "bold",
              padding: "2px 4px",
              textAlign: "center",
            }}>COMMERCIAL</div>
          </div>
        </div>
        <div style={{
          color: "rgba(255,255,255,0.45)",
          fontSize: 12,
          fontFamily: "sans-serif",
          letterSpacing: 1.5,
          textTransform: "uppercase",
        }}>
          Listing Agreement Import
        </div>
      </header>

      <main style={{ maxWidth: 860, margin: "0 auto", padding: "48px 24px" }}>
        {stage === "upload" && (
          <UploadStage
            dragOver={dragOver}
            setDragOver={setDragOver}
            fileRef={fileRef}
            handleFile={handleFile}
            error={error}
          />
        )}
        {stage === "extracting" && <ExtractingStage fileName={fileName} />}
        {stage === "review" && (
          <ReviewStage
            fields={fields}
            fileName={fileName}
            onChange={handleFieldChange}
            onSend={handleSendToMonday}
            onBack={reset}
            error={error}
            clearError={() => setError(null)}
          />
        )}
        {stage === "sending" && <SendingStage progress={sendingProgress} />}
        {stage === "success" && (
          <SuccessStage fields={fields} onNew={reset} itemId={createdItemId} />
        )}
      </main>
    </div>
  );
}

// ─── Shared input style ───────────────────────────────────────────────────────

const inputStyle = {
  width: "100%",
  padding: "8px 10px",
  border: `1px solid ${VANTAGE_BORDER}`,
  borderRadius: 4,
  fontSize: 14,
  fontFamily: "sans-serif",
  color: VANTAGE_NAVY,
  background: VANTAGE_WHITE,
  boxSizing: "border-box",
  outline: "none",
};

// ─── Upload Stage ─────────────────────────────────────────────────────────────

function UploadStage({ dragOver, setDragOver, fileRef, handleFile, error }) {
  return (
    <div>
      <div style={{ marginBottom: 40 }}>
        <h1 style={{
          fontSize: 32,
          fontWeight: "normal",
          color: VANTAGE_NAVY,
          margin: "0 0 8px",
          letterSpacing: -0.5,
          fontFamily: "Georgia, serif",
        }}>
          Import Listing Agreement
        </h1>
        <p style={{ color: VANTAGE_MUTED, fontSize: 15, margin: 0, fontFamily: "sans-serif" }}>
          Upload a signed listing agreement PDF. The AI will extract all key information automatically.
        </p>
      </div>
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          handleFile(e.dataTransfer.files[0]);
        }}
        onClick={() => fileRef.current?.click()}
        style={{
          border: `2px dashed ${dragOver ? VANTAGE_RED : VANTAGE_BORDER}`,
          borderRadius: 6,
          padding: "72px 40px",
          textAlign: "center",
          cursor: "pointer",
          background: dragOver ? "#FDF0EF" : VANTAGE_WHITE,
          transition: "all 0.2s",
          boxShadow: dragOver ? "0 0 0 4px rgba(200,40,30,0.08)" : "none",
        }}
      >
        <div style={{ fontSize: 48, marginBottom: 16 }}>{"\u{1F4C4}"}</div>
        <div style={{ fontSize: 18, color: VANTAGE_NAVY, marginBottom: 8, fontFamily: "Georgia, serif" }}>
          Drop listing agreement here
        </div>
        <div style={{ fontSize: 13, color: VANTAGE_MUTED, fontFamily: "sans-serif" }}>
          or click to browse &middot; PDF files only
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".pdf"
          style={{ display: "none" }}
          onChange={(e) => handleFile(e.target.files[0])}
        />
      </div>
      {error && (
        <div style={{
          marginTop: 16,
          padding: "12px 16px",
          background: "#FEE",
          border: "1px solid #FCC",
          borderRadius: 4,
          color: "#C00",
          fontSize: 13,
          fontFamily: "sans-serif",
        }}>
          {error}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16, marginTop: 40 }}>
        {[
          { icon: "\u{1F916}", title: "AI Extraction", desc: "Claude reads the full agreement and pulls all key fields automatically" },
          { icon: "\u270F\uFE0F", title: "Review & Edit", desc: "Confirm the extracted data before anything is sent to Monday.com" },
          { icon: "\u2705", title: "Create Listing", desc: "One click pushes a fully populated property record to your board" },
        ].map(({ icon, title, desc }) => (
          <div key={title} style={{
            background: VANTAGE_WHITE,
            border: `1px solid ${VANTAGE_BORDER}`,
            borderTop: `3px solid ${VANTAGE_RED}`,
            borderRadius: 6,
            padding: "20px 16px",
          }}>
            <div style={{ fontSize: 24, marginBottom: 8 }}>{icon}</div>
            <div style={{ fontSize: 13, fontWeight: "bold", fontFamily: "sans-serif", marginBottom: 4, color: VANTAGE_NAVY }}>{title}</div>
            <div style={{ fontSize: 12, color: VANTAGE_MUTED, fontFamily: "sans-serif", lineHeight: 1.5 }}>{desc}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Extracting Stage ─────────────────────────────────────────────────────────

function ExtractingStage({ fileName }) {
  const steps = [
    "Reading document structure...",
    "Identifying property details...",
    "Extracting commission terms...",
    "Pulling owner information...",
    "Finalizing listing fields...",
  ];
  const [step, setStep] = useState(0);

  useState(() => {
    const interval = setInterval(() => {
      setStep((s) => Math.min(s + 1, steps.length - 1));
    }, 900);
    return () => clearInterval(interval);
  });

  return (
    <div style={{ textAlign: "center", padding: "80px 0" }}>
      <div style={{
        width: 64,
        height: 64,
        border: `3px solid ${VANTAGE_BORDER}`,
        borderTop: `3px solid ${VANTAGE_RED}`,
        borderRadius: "50%",
        animation: "spin 1s linear infinite",
        margin: "0 auto 32px",
      }} />
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      <h2 style={{ fontSize: 22, fontWeight: "normal", color: VANTAGE_NAVY, marginBottom: 8, fontFamily: "Georgia, serif" }}>
        Analyzing Agreement
      </h2>
      <p style={{ color: VANTAGE_MUTED, fontSize: 13, fontFamily: "sans-serif", marginBottom: 32 }}>
        {fileName}
      </p>
      <div style={{ fontSize: 13, color: VANTAGE_RED, fontFamily: "sans-serif" }}>
        {steps[step]}
      </div>
    </div>
  );
}

// ─── Review Stage ─────────────────────────────────────────────────────────────

function ReviewStage({ fields, fileName, onChange, onSend, onBack, error, clearError }) {
  const filledCount = Object.values(fields).filter((v) => v && v.trim?.()).length;
  const totalFields = FIELD_GROUPS.flatMap((g) => g.fields).length;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 32 }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
            <button onClick={onBack} style={{
              background: "none", border: "none", cursor: "pointer",
              color: VANTAGE_MUTED, fontSize: 13, fontFamily: "sans-serif", padding: 0,
            }}>&larr; Back</button>
          </div>
          <h1 style={{ fontSize: 28, fontWeight: "normal", color: VANTAGE_NAVY, margin: "0 0 4px", fontFamily: "Georgia, serif" }}>
            Review Extracted Data
          </h1>
          <p style={{ color: VANTAGE_MUTED, fontSize: 13, fontFamily: "sans-serif", margin: 0 }}>
            From: <strong style={{ color: VANTAGE_NAVY }}>{fileName}</strong>
            &nbsp;&middot;&nbsp;{filledCount}/{totalFields} fields extracted
          </p>
        </div>
        <button
          onClick={onSend}
          style={{
            background: VANTAGE_RED,
            color: VANTAGE_WHITE,
            border: "none",
            borderRadius: 4,
            padding: "12px 28px",
            fontSize: 14,
            fontFamily: "sans-serif",
            fontWeight: "bold",
            cursor: "pointer",
            letterSpacing: 0.5,
            boxShadow: "0 2px 6px rgba(200,40,30,0.3)",
          }}
        >
          Send to Monday.com &rarr;
        </button>
      </div>

      {error && (
        <div style={{
          background: "#FEF0EF",
          border: `1px solid ${VANTAGE_RED}`,
          borderRadius: 4,
          padding: "12px 16px",
          marginBottom: 20,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontFamily: "sans-serif",
          fontSize: 13,
          color: VANTAGE_RED,
        }}>
          <span>{"\u26A0"} {error}</span>
          <button onClick={clearError} style={{ background: "none", border: "none", cursor: "pointer", color: VANTAGE_RED, fontSize: 16 }}>{"\u2715"}</button>
        </div>
      )}

      <div style={{
        background: "#F0FBF0",
        border: "1px solid #BBE5BB",
        borderRadius: 4,
        padding: "12px 16px",
        marginBottom: 28,
        display: "flex",
        alignItems: "center",
        gap: 8,
        fontFamily: "sans-serif",
        fontSize: 13,
        color: "#2A6E2A",
      }}>
        {"\u2705"} AI extraction complete. Review the fields below and correct anything before sending.
      </div>

      {FIELD_GROUPS.map((group) => (
        <div key={group.label} style={{
          background: VANTAGE_WHITE,
          border: `1px solid ${VANTAGE_BORDER}`,
          borderRadius: 6,
          marginBottom: 20,
          overflow: "hidden",
          boxShadow: "0 1px 4px rgba(29,43,58,0.06)",
        }}>
          <div style={{
            background: VANTAGE_NAVY,
            padding: "12px 20px",
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}>
            <span style={{ fontSize: 16 }}>{group.icon}</span>
            <span style={{ fontSize: 12, fontWeight: "bold", fontFamily: "sans-serif", color: VANTAGE_WHITE, letterSpacing: 1.5, textTransform: "uppercase" }}>
              {group.label}
            </span>
          </div>
          <div style={{ padding: "20px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px 24px" }}>
            {group.fields.map((field) => (
              <div key={field.key} style={{ gridColumn: field.type === "textarea" ? "1 / -1" : "auto" }}>
                <label style={{
                  display: "block",
                  fontSize: 10,
                  fontFamily: "sans-serif",
                  color: VANTAGE_MUTED,
                  marginBottom: 4,
                  letterSpacing: 1,
                  textTransform: "uppercase",
                  fontWeight: "600",
                }}>
                  {field.label}
                </label>
                {field.type === "select" ? (
                  <select
                    value={fields[field.key] || ""}
                    onChange={(e) => onChange(field.key, e.target.value)}
                    style={inputStyle}
                  >
                    <option value="">&mdash; Select &mdash;</option>
                    {field.options.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : field.type === "textarea" ? (
                  <textarea
                    value={fields[field.key] || ""}
                    onChange={(e) => onChange(field.key, e.target.value)}
                    rows={3}
                    style={{ ...inputStyle, resize: "vertical" }}
                  />
                ) : (
                  <input
                    type={field.type === "date" ? "date" : "text"}
                    value={fields[field.key] || ""}
                    onChange={(e) => onChange(field.key, e.target.value)}
                    style={inputStyle}
                  />
                )}
                {!fields[field.key] && (
                  <div style={{ fontSize: 10, color: "#CCA020", fontFamily: "sans-serif", marginTop: 2 }}>
                    {"\u26A0"} Not found in document
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}

      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
        <button
          onClick={onSend}
          style={{
            background: VANTAGE_RED,
            color: VANTAGE_WHITE,
            border: "none",
            borderRadius: 4,
            padding: "14px 36px",
            fontSize: 15,
            fontFamily: "sans-serif",
            fontWeight: "bold",
            cursor: "pointer",
            boxShadow: "0 2px 8px rgba(200,40,30,0.3)",
          }}
        >
          Create Listing in Monday.com &rarr;
        </button>
      </div>
    </div>
  );
}

// ─── Sending Stage ────────────────────────────────────────────────────────────

function SendingStage({ progress }) {
  const steps = [
    "Connecting to Monday.com...",
    "Creating property item...",
    "Populating board columns...",
    "Finalizing listing record...",
  ];
  return (
    <div style={{ textAlign: "center", padding: "80px 0" }}>
      <div style={{ fontSize: 48, marginBottom: 24 }}>{"\u{1F4CB}"}</div>
      <h2 style={{ fontSize: 22, fontWeight: "normal", color: VANTAGE_NAVY, marginBottom: 32, fontFamily: "Georgia, serif" }}>
        Sending to Monday.com
      </h2>
      <div style={{ maxWidth: 320, margin: "0 auto" }}>
        {steps.map((s, i) => (
          <div key={s} style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "8px 0",
            fontFamily: "sans-serif",
            fontSize: 13,
            color: i < progress ? "#2A6E2A" : i === progress ? VANTAGE_RED : VANTAGE_BORDER,
          }}>
            <span style={{ width: 18, textAlign: "center" }}>
              {i < progress ? "\u2713" : i === progress ? "\u25C9" : "\u25CB"}
            </span>
            {s}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Success Stage ────────────────────────────────────────────────────────────

function SuccessStage({ fields, onNew, itemId }) {
  return (
    <div style={{ textAlign: "center", padding: "64px 0" }}>
      <div style={{
        width: 72,
        height: 72,
        borderRadius: "50%",
        background: "#E8F5E8",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: 32,
        margin: "0 auto 24px",
        border: "2px solid #4CAF50",
      }}>
        {"\u2713"}
      </div>
      <h2 style={{ fontSize: 26, fontWeight: "normal", color: VANTAGE_NAVY, marginBottom: 8, fontFamily: "Georgia, serif" }}>
        Listing Created
      </h2>
      <p style={{ color: VANTAGE_MUTED, fontFamily: "sans-serif", fontSize: 14, marginBottom: 8 }}>
        <strong style={{ color: VANTAGE_NAVY }}>{fields.propertyName || fields.location}</strong> has been added to the{" "}
        <strong style={{ color: VANTAGE_NAVY }}>Vantage Properties</strong> board.
      </p>
      <p style={{ color: VANTAGE_MUTED, fontFamily: "sans-serif", fontSize: 12, marginBottom: 40 }}>
        Status set to <strong style={{ color: VANTAGE_RED }}>On Market - Vantage</strong>
        &nbsp;&middot;&nbsp;
        Expires <strong>{fields.listingExpirationDate || "\u2014"}</strong>
        {itemId && (
          <span>&nbsp;&middot;&nbsp;
            <a
              href={`https://view.monday.com/boards/item/${itemId}`}
              target="_blank"
              rel="noreferrer"
              style={{ color: VANTAGE_RED, fontWeight: "bold" }}
            >
              View in Monday.com &rarr;
            </a>
          </span>
        )}
      </p>
      <div style={{
        background: VANTAGE_WHITE,
        border: `1px solid ${VANTAGE_BORDER}`,
        borderTop: `4px solid ${VANTAGE_RED}`,
        borderRadius: 6,
        padding: 24,
        textAlign: "left",
        maxWidth: 480,
        margin: "0 auto 40px",
        boxShadow: "0 2px 8px rgba(29,43,58,0.08)",
      }}>
        <div style={{ fontSize: 10, fontFamily: "sans-serif", color: VANTAGE_MUTED, letterSpacing: 1.5, marginBottom: 12, textTransform: "uppercase", fontWeight: "600" }}>
          Summary
        </div>
        {[
          ["Address", fields.location],
          ["Owner", fields.ownerName],
          ["Transaction Type", fields.propertyType],
          ["Category", fields.propertyCategory],
          ["Offering Price", fields.offeringPrice],
          ["Total SF", fields.totalSqFt],
          ["Commission", fields.listingCommission],
        ].map(([label, val]) => val && (
          <div key={label} style={{ display: "flex", justifyContent: "space-between", padding: "7px 0", borderBottom: `1px solid ${VANTAGE_BORDER}`, fontFamily: "sans-serif", fontSize: 13 }}>
            <span style={{ color: VANTAGE_MUTED }}>{label}</span>
            <span style={{ color: VANTAGE_NAVY, fontWeight: "bold" }}>{val}</span>
          </div>
        ))}
      </div>
      <button
        onClick={onNew}
        style={{
          background: VANTAGE_RED,
          color: VANTAGE_WHITE,
          border: "none",
          borderRadius: 4,
          padding: "12px 32px",
          fontSize: 14,
          fontFamily: "sans-serif",
          fontWeight: "bold",
          cursor: "pointer",
          boxShadow: "0 2px 6px rgba(200,40,30,0.3)",
        }}
      >
        Import Another Agreement
      </button>
    </div>
  );
}
