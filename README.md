# AI-Powered Intelligent Query Resolution System — IntelliQuery

IntelliQuery is a full-stack document intelligence and structured data analytics platform built with **FastAPI** and **React + Vite**. Authenticated users can upload PDF, DOCX, TXT, Markdown, and CSV files, run semantic document Q&A with source citations via **FAISS**, compute deterministic **pandas** analytics across CSV datasets, manage multi-turn workspace conversations, and connect a **WhatsApp Cloud API** workflow.

**Live Render Backend API:** https://ai-powered-intelligent-query-resolution-cgeo.onrender.com/ (`GET /health`, Swagger UI at `/docs`)

## 🎬 Live Project Demo

https://github.com/user-attachments/assets/76c33cd6-14f2-4b58-84ea-77ede489294b


---

## Project Overview

Organizations and researchers frequently split knowledge across unstructured documents (policies, reports, manuals, notes) and structured CSV exports. IntelliQuery unifies both workflows in a single isolated workspace:

- **Intended users:** Analysts, teams, students, and operators querying private knowledge bases or tabular CSV datasets through natural language.
- **Document-grounded Q&A (RAG):** Uploaded files are validated, parsed, cleaned, chunked, embedded with Cloudflare Workers AI (`@cf/baai/bge-base-en-v1.5`, 768 dimensions), indexed into FAISS (`IndexFlatIP`), and filtered strictly by authenticated `user_id` (and optional selected `document_id`) before answer generation with citations.
- **Structured CSV analytics:** Analytical questions over CSV files are routed to a dedicated structured-data pipeline (`SchemaInspector`, `QuestionPlanner`, `AnalysisEngine`, `ResultValidator`, `AnswerFormatter`) backed by local `pandas` and `numpy` calculations rather than ungrounded LLM arithmetic.
- **Multi-agent orchestration:** A six-agent orchestrator coordinates query classification, semantic retrieval, clarification detection, persistent conversation memory, structured CSV analysis, and LLM synthesis.

---

## Key Features

### Authentication and Account Security
- **Direct account registration (`POST /api/auth/signup`):** Creates active accounts without requiring a signup OTP; email/phone verification flags default to `false` rather than being falsely marked verified.
- **Credential login (`POST /api/auth/login`):** OAuth2 password form issuing HS256 JWT access tokens (`30`-minute expiry).
- **OTP password recovery & authenticated password change:** Six-digit cryptographically random OTPs keyed with HMAC-SHA256 (`OTP_SECRET_KEY`, falling back to `JWT_SECRET_KEY`), `5`-minute expiry, `60`-second resend cooldown, max `5` requests/hour, max `5` failed verification attempts, and single-use `10`-minute purpose-bound action tokens (`password_reset` / `password_change`). Live OTP delivery uses **Resend** (email) or **MSG91** (SMS).
- **Argon2 password hashing:** Uses `pwdlib[argon2]`.
- **Token-version session invalidation:** Changing passwords or calling `POST /api/auth/sessions/revoke-all` increments `User.token_version`, invalidating prior JWTs immediately.

### AI Document Intelligence
- **Supported document formats:** `.pdf`, `.docx`, `.txt`, `.md`, and `.csv` (configurable size limit via `MAX_UPLOAD_SIZE_MB`, default `15` MB).
- **Parsing & chunking:** Format-specific extraction (`pypdf`, `python-docx`, UTF-8 text/CSV cleaning) split into overlapping character chunks (`CHUNK_SIZE=800`, `CHUNK_OVERLAP=120`).
- **Embedding generation & FAISS retrieval:** Normalized `768`-d embeddings via Cloudflare Workers AI stored in `storage/faiss.index` with per-chunk metadata (`storage/chunk_metadata.json`).
- **User-level isolation:** Uploads, file paths (`data/sample_documents/<user_id>/`), FAISS search results, document details, deletions, and conversations are strictly scoped to the authenticated owner.
- **Source citations & duplicate detection:** SHA-256 content fingerprinting (`document_fingerprints`) prevents duplicate indexing per user with atomic upload reservations (`processing` -> `processed`) and recovery support (`recover_document_reservations.py`).

### Structured Data Analytics
Verified operations implemented in `backend/agents/structured_data/`:
- **Dataset profiling & hygiene:** Dataset `overview` (rows, columns, missing cells, duplicate rows, numeric/categorical summaries), `column_list`, `row_count`, `missing_values`, `duplicates`, and `unique` values.
- **Statistics & aggregations:** `mean`, `median`, `sum`, `minimum`, `maximum`, `standard_deviation`, `variance`, `percentile`, `count`, `percentage`, and `distribution`.
- **Comparative & relational analysis:** Multi-dimension `group_analysis`, filtering, `correlation` (Pearson), `top_n`, and `bottom_n` ranking.
- **Clarification & visualization:** Ambiguous or multi-column queries prompt structured clarification; results return validated Markdown tables and bar-chart breakdowns in the **Analytics** view.

### Multi-Agent Architecture
Initialized in `backend/orchestration/orchestrator.py`:
1. **Query Understanding (`QueryAgent`):** Normalizes queries and produces intent/topic metadata.
2. **Retrieval (`RetrievalAgent`):** Queries FAISS vector storage filtered by `user_id`, optional `document_id`, and `RETRIEVAL_MIN_SCORE` (`0.30` default).
3. **Clarification (`ClarificationAgent` & structured planner disambiguation):** Flags overly short (`< 4` chars) or ambiguous analytical queries before generation.
4. **Conversation Memory (`MemoryAgent`):** Persists conversation metadata and ordered user/assistant turns in SQLAlchemy (`conversations`, `conversation_messages`).
5. **Structured Data (`StructuredDataAgent`):** Inspects CSV schemas, plans operations (with optional Gemini/Groq assistance), executes pandas analytics locally, validates results, and formats Markdown tables.
6. **Response Generation (`ResponseAgent`):** Synthesizes grounded answers via **Google Gemini** (`gemini-2.5-flash` default) with automatic **Groq** (`openai/gpt-oss-20b` default) fallback and source citations.

### WhatsApp Integration
- **Account linking:** Generates 8-digit single-use SHA-256-hashed linking codes (`POST /api/whatsapp/link-code`) verified via `LINK <code>` inside WhatsApp, plus status (`GET /api/whatsapp/status`) and unlink (`DELETE /api/whatsapp/link`).
- **Webhook verification & security:** Supports Meta webhook verification (`GET /api/whatsapp/webhook`) and HMAC-SHA256 `X-Hub-Signature-256` validation (`POST /api/whatsapp/webhook`) via `WHATSAPP_APP_SECRET`.
- **Message, document & voice note workflows:** Handles text queries, document attachments (`.pdf`, `.docx`, `.txt`, `.md`, `.csv` downloaded from verified Meta media hosts with SHA-256 deduplication and user-scoped FAISS indexing), and incoming WhatsApp voice notes transcribed via Gemini (`backend/agents/transcription_agent.py`, supporting OGG, MPEG, MP4, AAC, AMR, WAV, WebM, FLAC).
- **Delivery tracking & retries:** Encrypts retry payloads using Fernet (`WHATSAPP_RETRY_ENCRYPTION_KEY`), runs a FastAPI lifespan scheduler every `30` seconds (recovering stale `processing` messages after `15` minutes and retrying `failed` jobs up to `3` automatic backoff attempts: `1m`, `5m`, final), and exposes manual retry (`POST /api/whatsapp/retry/{message_id}`) and dismiss (`DELETE /api/whatsapp/retry/{message_id}`) endpoints.

### Frontend Workspace
- **Views:** `Overview`, `Chat Workspace`, `Documents`, `Analytics`, `Agent Monitor`, `WhatsApp`, `Profile`, `Settings`, and `Help & Guide`.
- **Workspace UX:** Collapsible desktop navigation sidebar, mobile drawer (`<= 1023px`), optional right-hand `AI Assistant` context panel (`ContextPanel`), conversation switching/renaming/clearing/deleting, scoped document selection, voice input/speech synthesis controls (`Web Speech API`), CSV visual charts, and toast notifications.
- **Themes & density:** `Light`, `Dark`, and `System` theme modes alongside `Comfortable` and `Compact` density persisted in browser `localStorage`.
- **User identity & avatars:** Reusable `<UserAvatar />` component rendering uploaded authenticated profile pictures (`PNG`, `JPEG`, `WebP` up to `2 MB` with magic-byte verification) or derived initials across the sidebar, topbar, profile, settings, and chat message bubbles.
- **Notification preferences:** Account-persisted toggles (`product_updates`, `document_processing`, `query_alerts`, `security_alerts`) stored via `/api/profile/notifications`.

---

## Technology Stack

| Layer | Technologies Verified in Repository |
|---|---|
| **Frontend** | React, React DOM, Vite (`@vitejs/plugin-react`), `react-markdown`, `remark-gfm`, CSS design tokens & container queries |
| **Backend** | Python 3.12, FastAPI, Uvicorn (`uvicorn[standard]`), Pydantic, `python-multipart`, `python-dotenv`, `httpx` |
| **Database** | SQLAlchemy 2.x, SQLite (default `storage/app.db`), PostgreSQL (`psycopg2-binary`) |
| **AI / LLM Providers** | Google Gemini API (`google-genai`), Groq OpenAI-compatible fallback (`openai` client) |
| **Embeddings** | Cloudflare Workers AI (`@cf/baai/bge-base-en-v1.5`, 768 dimensions) |
| **Vector Search** | FAISS (`faiss-cpu`, `IndexFlatIP`) + JSON chunk metadata |
| **Document Processing** | `pypdf`, `python-docx`, SHA-256 fingerprinting |
| **Structured Data Analysis** | `pandas`, `numpy` |
| **Auth & Security** | `PyJWT` (HS256), `pwdlib[argon2]`, `email-validator`, `cryptography` (Fernet), Resend HTTP API, MSG91 HTTP API |
| **Testing & Infra** | `pytest`, Docker (`deploy/Dockerfile`, `docker-compose.yml`), Render backend + static frontend hosting |

---

## System Architecture

![IntelliQuery Implemented System Architecture](docs/architecture.png)

```mermaid
flowchart TB
    subgraph Client["Frontend & External Channels"]
        UI["React + Vite Workspace"]
        WA["WhatsApp Cloud API Webhook"]
    end

    subgraph API["FastAPI Backend"]
        AUTH["Auth & Security (JWT + Token Version + OTP + Signatures)"]
        ORCH["6-Agent Orchestrator"]
        INGEST["Upload & Ingestion Pipeline"]
        RET["Retrieval Agent (FAISS IndexFlatIP)"]
        SDA["Structured Data Agent (pandas + numpy)"]
        CLAR["Clarification & Memory Agents"]
        RESP["Response Agent (Gemini + Groq Fallback)"]
        TRANS["Transcription Agent (Gemini Audio)"]
    end

    subgraph Store["Persistence & Vector Storage"]
        DB["SQLAlchemy (SQLite / PostgreSQL)"]
        DOCS["Per-User Files & Avatars"]
        FAISS["FAISS Index + Chunk Metadata"]
    end

    UI -->|HTTPS JSON + Bearer JWT| AUTH --> ORCH
    WA -->|Signed Webhook| AUTH
    WA -->|Voice Note| TRANS --> ORCH

    ORCH --> CLAR
    ORCH --> RET
    ORCH --> SDA
    RET --> FAISS
    ORCH --> RESP
    RESP -->|Answer + Citations| UI
    ORCH <--> DB

    UI -->|Multipart Upload| INGEST
    WA -->|Media Document| INGEST
    INGEST -->|Validate & SHA-256 Reserve| DB
    INGEST -->|Parse & Chunk| DOCS
    INGEST -->|Cloudflare Workers AI Embeddings| FAISS
```

### Document Ingestion Pipeline
`Upload` -> `Extension, Size & SHA-256 Duplicate Reservation` -> `Format Extraction (.pdf/.docx/.txt/.md/.csv)` -> `Text Cleaning & Chunking` -> `Cloudflare Workers AI Embeddings (768-d)` -> `FAISS IndexFlatIP + Metadata Persist` -> `Scoped Semantic Retrieval`

---

## Project Directory Structure

```text
ai-query-resolution-system/
├── analytics/                  # Query logger, feedback, and gap-detection utilities
├── backend/
│   ├── agents/                 # Six orchestrator agents + transcription_agent.py
│   │   └── structured_data/    # Schema inspector, planner, pandas engine, validator, formatter
│   ├── api/                    # FastAPI routers (auth, upload, query, history, analytics, profile, feedback, whatsapp)
│   ├── database/               # SQLAlchemy engine, startup migrations (init_db), ORM models
│   ├── embeddings/             # Cloudflare Workers AI embedding client with retry/backoff
│   ├── ingestion/              # Document loaders, cleaner, chunker, pipeline, SHA-256 registry
│   ├── orchestration/          # Query router & multi-agent orchestrator
│   ├── retrieval/              # FAISS vector store wrapper & per-user search
│   ├── schemas/                # Pydantic request/response schemas
│   ├── security/               # JWT + Argon2 auth, keyed HMAC OTP, Resend/MSG91 delivery
│   ├── services/               # Citation & confidence utilities
│   ├── vectorstore/            # Vector store helper module
│   ├── config.py               # Path, upload, chunking, and extension configuration
│   └── main.py                 # FastAPI app, CORS, lifespan init_db & WhatsApp retry scheduler
├── data/
│   ├── processed/              # Cleaned extracted text artifacts (.gitkeep tracked; outputs ignored)
│   └── sample_documents/       # User-scoped uploaded document storage (.gitkeep tracked; uploads ignored)
├── deploy/
│   ├── aws/README.md           # AWS placeholder deployment note
│   └── Dockerfile              # python:3.12-slim backend container definition
├── docs/                       # Architecture diagram, contracts, notebooks & Week 1 report
│   ├── architecture.png        # Implemented IntelliQuery system architecture diagram
│   ├── api_contracts.md
│   ├── architecture.md
│   ├── integration_plan.md
│   ├── notebooks/              # Practice & reference notebooks (Python.ipynb, Sql.ipynb)
│   └── reports/                # Week_1_Progress_Report.pdf
├── frontend/
│   ├── index.html              # Responsive viewport & app shell HTML
│   ├── package.json            # Frontend dependencies and Vite scripts
│   └── src/
│       ├── components/         # ChatWindow, FileUploader, OverviewDashboard, ContextPanel, AgentMonitor, WhatsAppView, UserAvatar, etc.
│       ├── pages/              # AuthPage, ChatPage, AnalyticsPage, ProfilePage, SettingsPage, HelpPage
│       ├── services/           # Fetch & XHR API client (api.js)
│       ├── utils/              # Theme/density preferences, user initials, workspace helpers
│       ├── App.jsx
│       └── App.css
├── scripts/
│   └── rebuild_faiss_index.py  # Index rebuild utility
├── storage/                    # Runtime SQLite DB, FAISS index, metadata, avatars, backups (ignored)
├── tests/                      # Pytest backend & integration test suites
├── .dockerignore
├── .env.example
├── .gitignore
├── docker-compose.yml
├── LICENSE
├── migrate_whatsapp_*.py       # Standalone WhatsApp schema/data migration scripts
├── recover_document_reservations.py
├── requirements.txt
└── README.md
```

---

## Installation and Local Setup (Windows PowerShell)

### 1. Clone the Repository
```powershell
git clone https://github.com/Mukeshburdak/Development-of-AI-Based-Knowledge-Retrieval-Platform-with-Query-Resolution-System.git
cd Development-of-AI-Based-Knowledge-Retrieval-Platform-with-Query-Resolution-System
```

### 2. Backend Environment
Python **3.12** is recommended (`python:3.12-slim` container target). Create and activate a virtual environment, then install requirements:

```powershell
py -3.12 -m venv .venv312
.\.venv312\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
```

### 3. Environment Configuration
Copy `.env.example` to `.env` in the project root and populate required values:

```powershell
Copy-Item .env.example .env
```

Minimum variables needed to boot and use core chat + document RAG locally:
- **Required on startup:** `JWT_SECRET_KEY` (API raises `RuntimeError` if omitted).
- **Required for document indexing/retrieval:** `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`.
- **Required for AI answers:** `GEMINI_API_KEY` and/or `GROQ_API_KEY` (`ResponseAgent` raises `RuntimeError` if neither is configured).
- **Required for live OTP delivery (Forgot Password / Change Password):**
  - Email OTP: `RESEND_API_KEY`, `RESEND_FROM_EMAIL`
  - SMS OTP: `MSG91_AUTH_KEY`, `MSG91_OTP_TEMPLATE_ID`
  - Without a configured delivery provider, OTP request endpoints return **HTTP 503**. Mocked unit tests patch the sender functions and do **not** establish that live email/SMS delivery works.

Never commit `.env` or real secrets.

### 4. Database Initialization
No separate migration CLI step is required for local SQLite startup. Calling FastAPI startup (`uvicorn backend.main:app`) executes `init_db()` in `backend/database/connection.py`, which creates missing tables via `Base.metadata.create_all()` and runs built-in idempotent column/index migrations (`Migration 1` through `Migration 5` for verification columns, OTP metadata, WhatsApp retry scheduling, document fingerprint status, and user profile/notification columns).

Standalone helper scripts (`migrate_whatsapp_*.py` and `recover_document_reservations.py`) are available for legacy database upgrades or stalled document recovery.

### 5. Running the Backend
From the repository root:

```powershell
.\.venv312\Scripts\python.exe -m uvicorn backend.main:app --reload
```

- API root: `http://127.0.0.1:8000`
- Interactive Swagger docs: `http://127.0.0.1:8000/docs`
- Health endpoint: `http://127.0.0.1:8000/health`

### 6. Running the Frontend
In a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Vite runs the frontend locally on `http://localhost:5173` (default `CORS_ORIGINS` allows `http://localhost:5173` and `http://127.0.0.1:5173`).

- **Frontend API base URL:** `frontend/src/services/api.js` reads `import.meta.env.VITE_API_BASE_URL` and defaults to `http://127.0.0.1:8000`. For production builds pointing at a hosted backend, set `VITE_API_BASE_URL` in `frontend/.env` or your frontend hosting provider.
- **Production build:**
  ```powershell
  cd frontend
  npm run build
  ```

---

## API Documentation

Swagger / OpenAPI documentation is served automatically at **`/docs`** when the FastAPI app is running.

### System
| Method & Path | Auth | Purpose |
|---|---|---|
| `GET /` | Public | Basic API status and metadata |
| `GET /health` | Public | Health check returning `{"status": "ok", "message": "API is running"}` |

### Authentication, Sessions & Password OTP
| Method & Path | Auth | Purpose |
|---|---|---|
| `POST /api/auth/signup` | Public | Create user account without signup OTP |
| `POST /api/auth/login` | Public | Authenticate via OAuth2 form and return JWT bearer token |
| `GET /api/auth/me` | Bearer JWT | Return current authenticated user |
| `POST /api/auth/sessions/revoke-all` | Bearer JWT | Increment `token_version` to revoke older tokens and return a fresh JWT |
| `POST /api/auth/password/forgot/request` | Public | Issue and send 6-digit password-reset OTP (requires Resend/MSG91) |
| `POST /api/auth/password/forgot/verify` | Public | Verify forgot-password OTP and return short-lived `action_token` |
| `POST /api/auth/password/forgot/reset` | Public (`action_token`) | Set new password and increment `token_version` |
| `POST /api/auth/password/change/request` | Bearer JWT | Issue and send 6-digit password-change OTP for the logged-in user |
| `POST /api/auth/password/change/verify` | Bearer JWT | Verify change-password OTP and return `action_token` |
| `POST /api/auth/password/change/confirm` | Bearer JWT (`action_token`) | Update password, increment `token_version`, and return a fresh JWT |

### Profile & Notifications
| Method & Path | Auth | Purpose |
|---|---|---|
| `GET /api/profile` | Bearer JWT | Return profile metadata, avatar status, and notification preferences |
| `PATCH /api/profile` | Bearer JWT | Update full name and optional phone number |
| `PATCH /api/profile/notifications` | Bearer JWT | Persist boolean notification toggles |
| `POST /api/profile/avatar` | Bearer JWT | Upload profile photo (`.png`, `.jpg`, `.jpeg`, `.webp`, max `2 MB`, magic-byte verified) |
| `GET /api/profile/avatar` | Bearer JWT | Fetch the authenticated user's profile avatar image |
| `DELETE /api/profile/avatar` | Bearer JWT | Delete stored avatar image and revert to initials |

### Documents & Queries
| Method & Path | Auth | Purpose |
|---|---|---|
| `POST /api/upload` | Bearer JWT | Upload, SHA-256 deduplicate, parse, chunk, embed, and FAISS-index a document |
| `GET /api/documents` | Bearer JWT | List documents owned by the current user |
| `GET /api/documents/{document_id}` | Bearer JWT | Return chunk count and metadata for an owned document |
| `DELETE /api/documents/{document_id}` | Bearer JWT | Remove file, processed text, fingerprint record, and FAISS vectors |
| `POST /api/query` | Bearer JWT | Execute the 6-agent RAG/pandas query pipeline and persist conversation turns |
| `GET /api/analytics/summary` | Bearer JWT | Return per-user document, CSV, conversation, and query counts |
| `POST /api/feedback` | Bearer JWT | Accept query rating (`1-5`) and optional comment *(currently stateless acknowledgment)* |

### Conversations & History
| Method & Path | Auth | Purpose |
|---|---|---|
| `GET /api/conversations` | Bearer JWT | List saved conversations for the current user |
| `POST /api/conversations` | Bearer JWT | Create a new named conversation workspace |
| `PATCH /api/conversations/{conversation_id}` | Bearer JWT | Rename a conversation |
| `POST /api/conversations/{conversation_id}/clear` | Bearer JWT | Clear messages while keeping the conversation |
| `DELETE /api/conversations/{conversation_id}` | Bearer JWT | Delete a conversation and its stored messages |
| `GET /api/history/{conversation_id}` | Bearer JWT | Retrieve ordered message history for a conversation |

### WhatsApp Integration
| Method & Path | Auth | Purpose |
|---|---|---|
| `GET /api/whatsapp/status` | Bearer JWT | Return linking status, masked phone, active code expiry, and pending/failed messages |
| `POST /api/whatsapp/link-code` | Bearer JWT | Generate an 8-digit single-use linking code (`10`-minute expiry) |
| `DELETE /api/whatsapp/link` | Bearer JWT | Disconnect the linked WhatsApp account |
| `POST /api/whatsapp/retry/{message_id}` | Bearer JWT | Reset retry eligibility and queue a manual retry for an owned failed message |
| `DELETE /api/whatsapp/retry/{message_id}` | Bearer JWT | Dismiss a non-processing failed delivery entry |
| `GET /api/whatsapp/webhook` | Verify Token | Meta WhatsApp webhook challenge verification |
| `POST /api/whatsapp/webhook` | Meta HMAC Sig | Receive WhatsApp text, document, and audio messages |

---

## Configuration Reference

| Variable | Purpose | Required / Optional | Example Placeholder |
|---|---|---|---|
| `JWT_SECRET_KEY` | Signs and verifies JWT access tokens (also OTP HMAC fallback) | **Required** | `replace-with-32-plus-char-random-secret` |
| `OTP_SECRET_KEY` | Dedicated HMAC key for OTP hashes and OTP action tokens | Optional (falls back to `JWT_SECRET_KEY`) | `replace-with-otp-hmac-secret` |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID for Workers AI embeddings | **Required for RAG indexing/search** | `your-cloudflare-account-id` |
| `CLOUDFLARE_API_TOKEN` | Cloudflare Workers AI bearer token | **Required for RAG indexing/search** | `your-cloudflare-api-token` |
| `GEMINI_API_KEY` | Google Gemini API key for LLM answers and audio transcription | **Required** (unless `GROQ_API_KEY` is set) | `your-gemini-api-key` |
| `GEMINI_MODEL` | Gemini model ID for answer generation & planning | Optional (default: `gemini-2.5-flash`) | `gemini-2.5-flash` |
| `GEMINI_TRANSCRIPTION_MODEL` | Gemini model ID for WhatsApp voice transcription | Optional (default: `gemini-3.5-flash-lite`) | `gemini-3.5-flash-lite` |
| `LLM_PROVIDER` | Informational provider identifier | Optional (default: `gemini`) | `gemini` |
| `GROQ_API_KEY` | Groq API key for automatic OpenAI-compatible fallback | Optional | `your-groq-api-key` |
| `GROQ_MODEL` | Groq fallback model identifier | Optional (default: `openai/gpt-oss-20b`) | `openai/gpt-oss-20b` |
| `DATABASE_URL` | SQLAlchemy DB connection string (`postgres://` auto-normalized) | Optional (default: SQLite `storage/app.db`) | `postgresql://user:password@host:5432/db` |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins | Optional (default: `http://localhost:5173,http://127.0.0.1:5173`) | `https://your-frontend.example.com` |
| `APP_DATA_DIR` | Root directory for uploaded and processed document files | Optional (default: `./data`) | `/var/data` |
| `APP_STORAGE_DIR` | Root directory for SQLite DB, FAISS index, metadata, and avatars | Optional (default: `./storage`) | `/var/data/storage` |
| `MAX_UPLOAD_SIZE_MB` | Maximum document upload size in MB | Optional (default: `15`) | `15` |
| `CHUNK_SIZE` | Character window per text chunk | Optional (default: `800`) | `800` |
| `CHUNK_OVERLAP` | Character overlap between consecutive chunks | Optional (default: `120`) | `120` |
| `RETRIEVAL_MIN_SCORE` | Minimum cosine similarity score threshold in FAISS retrieval | Optional (default: `0.30`) | `0.30` |
| `RESEND_API_KEY` | Resend API key for live email OTP delivery | Optional (required for Email OTP) | `re_example_api_key` |
| `RESEND_FROM_EMAIL` | Verified sender email address for Resend | Optional (required for Email OTP) | `no-reply@yourdomain.com` |
| `MSG91_AUTH_KEY` | MSG91 authentication key for live SMS OTP delivery | Optional (required for SMS OTP) | `your-msg91-auth-key` |
| `MSG91_OTP_TEMPLATE_ID` | MSG91 approved OTP template ID | Optional (required for SMS OTP) | `your-msg91-template-id` |
| `MSG91_OTP_EXPIRY_MINUTES` | SMS OTP expiry in minutes (`1`–`10080`) | Optional (default: `5`) | `5` |
| `WHATSAPP_VERIFY_TOKEN` | Meta webhook verification token | Optional | `your-verify-token` |
| `WHATSAPP_ACCESS_TOKEN` | Meta Graph API bearer token for WhatsApp replies/media | Optional | `your-whatsapp-access-token` |
| `WHATSAPP_PHONE_NUMBER_ID` | WhatsApp Business phone number ID | Optional | `your-phone-number-id` |
| `WHATSAPP_APP_SECRET` | Meta app secret used for `X-Hub-Signature-256` verification | Optional | `your-whatsapp-app-secret` |
| `WHATSAPP_API_VERSION` | Meta Graph API version | Optional (default: `v27.0`) | `v27.0` |
| `WHATSAPP_RETRY_ENCRYPTION_KEY` | Fernet symmetric key for encrypted WhatsApp retry payloads | Optional | `base64-encoded-32-byte-fernet-key` |
| `VITE_API_BASE_URL` | Frontend API origin consumed by Vite (`frontend/.env`) | Optional (default: `http://127.0.0.1:8000`) | `https://ai-powered-intelligent-query-resolution-cgeo.onrender.com` |

---

## Testing

### Backend Test Suite
Run from the project root using your activated Python 3.12 virtual environment:

```powershell
python -m pytest -q
```

*(On Windows with `.venv312`, run `.\.venv312\Scripts\python.exe -m pytest -q` outside restricted sandboxes so the native `faiss` `_swigfaiss` extension initializes properly.)*

Covered test areas in `tests/`:
- **Authentication & OTP security:** `test_auth_otp.py`, `test_saas_endpoints.py`
- **User & cross-user isolation:** `test_user_isolation.py`, `test_cross_user_isolation.py`
- **Document parsing, chunking, registry & recovery:** `test_ingestion.py`, `test_chunker.py`, `test_document_registry.py`, `test_document_recovery.py`
- **Embeddings & FAISS retrieval:** `test_embeddings.py`, `test_retrieval.py`, `test_retrieval_demo.py`
- **Structured CSV analytics & planner generalization:** `test_structured_data_analytics.py`, `test_planner_generalization.py`
- **Agents, response synthesis & API endpoints:** `test_agents.py`, `test_response_agent.py`, `test_api.py`
- **WhatsApp webhook, linking, retries & idempotency:** `test_meta_webhook_signature.py`, `test_whatsapp_*.py`

### Frontend Build Verification
```powershell
cd frontend
npm run build
```

---

## Deployment

### Backend (Docker / Render)
The repository includes [deploy/Dockerfile](deploy/Dockerfile) (`python:3.12-slim`, exposing port `${PORT:-8000}` and running `uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-8000}`) and [docker-compose.yml](docker-compose.yml).

- **Render Backend URL:** https://ai-powered-intelligent-query-resolution-cgeo.onrender.com/
- **Health Check:** `https://ai-powered-intelligent-query-resolution-cgeo.onrender.com/health`
- **API Docs (Swagger UI):** `https://ai-powered-intelligent-query-resolution-cgeo.onrender.com/docs`
- **WhatsApp Webhook Callback URL:** `https://ai-powered-intelligent-query-resolution-cgeo.onrender.com/api/whatsapp/webhook`

For Render or containerized cloud deployments:
1. Mount a persistent disk (for example `/var/data`) and set `APP_DATA_DIR` and `APP_STORAGE_DIR` to directories on that persistent volume so uploaded documents, user avatars, and FAISS index/metadata files survive restarts.
2. Configure `DATABASE_URL` pointing to managed PostgreSQL (Render `postgres://` URLs are automatically normalized to `postgresql+psycopg2://` in `backend/database/connection.py`).
3. Configure `/health` as the service health-check path.
4. Set `CORS_ORIGINS` to the exact deployed frontend origin(s) without trailing slashes.
5. Set all required secrets (`JWT_SECRET_KEY`, `OTP_SECRET_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `GEMINI_API_KEY`, plus optional `GROQ_API_KEY`, `RESEND_*`, `MSG91_*`, `WHATSAPP_*`) through the platform secret manager.

### Frontend (Vercel / Static Host)
1. Set root directory to `frontend`, build command `npm run build`, and output directory `dist`.
2. Set `VITE_API_BASE_URL=https://ai-powered-intelligent-query-resolution-cgeo.onrender.com` before building.

*(Note: AWS infrastructure manifests in `deploy/aws/` are not configured yet; see [deploy/aws/README.md](deploy/aws/README.md).)*

---

## Security and Privacy

- **Password & token security:** Passwords are hashed with Argon2id (`pwdlib[argon2]`). JWTs expire after `30` minutes and verify `User.is_active` and `User.token_version` on every authenticated request.
- **OTP protection:** Six-digit OTPs are never logged or returned in API responses; they are stored as keyed SHA-256 HMAC digests with `5`-minute expiry, `60`-second cooldown, hourly request limits (`5/hour`), max `5` verification attempts, and purpose-bound action tokens.
- **User-level isolation:** Document uploads, FAISS retrieval filters, file deletion, conversation history, analytics counts, avatars, and WhatsApp retries enforce strict ownership checks against `current_user.id`.
- **Upload & webhook validation:** Document extensions and byte sizes (`MAX_UPLOAD_SIZE_MB`) are enforced, avatar uploads validate magic bytes (`PNG`, `JPEG`, `WebP`) and restrict filenames to safe per-user paths, WhatsApp webhooks validate `X-Hub-Signature-256`, and WhatsApp retry payloads are Fernet-encrypted when `WHATSAPP_RETRY_ENCRYPTION_KEY` is configured.
- **Secret hygiene:** `.env`, local databases, user uploads, avatars, and generated FAISS indexes are excluded via `.gitignore` and `.dockerignore`.

---

## Limitations and Future Improvements

- **Implemented vs. configuration-dependent features:**
  - Document indexing/retrieval depends on valid Cloudflare Workers AI credentials (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`).
  - Answer generation and WhatsApp audio transcription depend on `GEMINI_API_KEY` (and optional `GROQ_API_KEY` fallback for chat generation).
  - Live password-reset/change OTP delivery depends on configured Resend (email) or MSG91 (SMS) credentials.
  - Live WhatsApp ingestion and replies depend on configured Meta Cloud API credentials and webhook registration.
- **Feedback persistence:** `POST /api/feedback` currently validates and acknowledges ratings/comments without persisting rows to the database, and `GET /api/analytics/summary` currently reports `feedback_count: 0`.
- **Future improvements:**
  - Persist query feedback ratings in SQLAlchemy and surface feedback trends in Analytics.
  - Code-split the frontend production bundle to reduce the single JS chunk size below Vite's 500 kB advisory threshold.
  - Add Alembic migrations for production PostgreSQL schema evolution beyond startup `init_db()` migrations.

---

## Screenshots

No screenshot image files are currently committed in this repository. UI verification screenshots are captured locally during QA outside version control.

---

## License and Contribution

This project is licensed under the **MIT License** — see [LICENSE](LICENSE).

Contributions are welcome via feature branches and pull requests:
1. Keep `.env`, uploaded user files, local databases, and generated indexes outside Git.
2. Run `python -m pytest -q` and `npm run build` (inside `frontend/`) before opening a pull request.
