# FastDocSort

Prototype that ingests a mixed bag of financial documents, identifies the pay stubs, and
renames them to a bank's naming convention.

**Pay stub format:** `paystub_{firstName}_{LastName}_{company}_{month}_{day}_{year}`

## How it works

1. Loan officer drops files (PDF, PNG, JPG, HEIC) into the web UI.
2. Backend normalizes each file to an image and asks Claude (vision) **only** "is this a
   pay stub?" — extraction of the borrower's name, company, and pay date is done by the
   loan officer, not the model.
3. UI sorts docs into **Pay stubs** and **Other**. The officer can move any doc between
   the two columns if the classifier got it wrong.
4. Officer fills in `firstName` / `lastName` / `company` once and a pay date per stub.
5. Click **Download** — the browser zips the renamed pay stubs locally and saves the file.

The model is a classifier, not an extractor. Accuracy is checked manually.

## Architecture

```
┌──────────────┐  multipart upload   ┌──────────────────┐    Claude vision
│   Next.js    │  ──────────────────▶│   FastAPI        │  ─────────────────▶
│   frontend   │                     │   /classify      │      (Sonnet 4.6,
│  (port 3000) │  ◀──────────────────│                  │       tool use)
└──────────────┘   {isPaystub, ...}  └──────────────────┘
       │
       │  rename + JSZip (client-side)
       ▼
   downloaded zip
```

- **Frontend** holds the file blobs in memory after upload, so renaming + zipping happen
  in the browser. There is no second backend round-trip and no server-side storage.
- **Backend** is stateless. The only endpoint that matters is `POST /classify`.
- **Model:** `claude-sonnet-4-6` with vision + forced tool use for typed JSON output.
  Prompt caching is enabled on the system prompt and tool schema.

## Layout

```
FastDocSort/
├── backend/
│   ├── main.py            # FastAPI app: POST /classify
│   ├── classifier.py      # Claude vision call + tool schema
│   ├── document.py        # PDF/HEIC/JPG → PNG normalization
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx       # entire UI lives here
│   │   └── globals.css
│   ├── package.json
│   ├── tsconfig.json
│   └── next.config.mjs
└── README.md
```

## Setup

### Backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # then put your ANTHROPIC_API_KEY in .env
uvicorn main:app --reload --port 8000
```

Sanity check: `curl http://localhost:8000/health` should return `{"ok":true}`.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:3000.

If the backend isn't on `localhost:8000`, set `NEXT_PUBLIC_API_URL` before `npm run dev`.

## API

### `POST /classify`

Multipart form with a single `file` field.

Response:

```json
{
  "filename": "scan_001.pdf",
  "isPaystub": true,
  "confidence": "high",
  "documentType": "pay stub",
  "reason": "Shows employer, employee, pay period, gross/net earnings, and YTD totals."
}
```

`confidence` is one of `"high" | "medium" | "low"`. `documentType` is the model's best
guess of what the document actually is (useful for the manual accuracy check on docs the
classifier marks as not-a-paystub).

## Prototype scope / known limits

- Only the first page of multi-page PDFs is classified.
- No persistence — refresh the page and the queue is gone.
- No auth, no rate limiting, no per-borrower sessions; built for one user at a time.
- Filename sanitization keeps `[A-Za-z0-9]` only; non-ASCII names will lose characters.
- Classification accuracy is sampled by hand. There is no eval set yet.

## Next steps once the prototype works

- Eval set: a folder of labeled docs + a script that hits `/classify` and reports
  precision/recall per `documentType`.
- Multi-page handling: classify each page, group consecutive same-class pages into one doc.
- Borrower sessions so multiple uploads can be batched per loan file.
- Swap manual date entry for model-assisted suggestion (still gated on officer confirm).
