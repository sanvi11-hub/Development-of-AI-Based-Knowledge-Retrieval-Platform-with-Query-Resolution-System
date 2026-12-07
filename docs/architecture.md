# System Architecture

**Status:** Implemented architecture matching the current FastAPI + React/Vite codebase.

```mermaid
flowchart LR
    A[Document Upload] --> B[Validation & SHA-256 Deduplication]
    B --> C[Parsing, Cleaning & Chunking]
    C --> D[Cloudflare Workers AI Embeddings]
    D --> E[FAISS IndexFlatIP + Metadata]
    F[User / WhatsApp Question] --> G[Query Understanding & Memory]
    G --> H{Structured CSV or RAG?}
    H -->|CSV| I[Structured Data Agent - pandas]
    H -->|Document RAG| J[Retrieval Agent - FAISS]
    E --> J
    G --> K[Clarification Check]
    I --> L[Response Agent - Gemini / Groq]
    J --> L
    K --> L
    L --> M[Grounded Answer, Citations & History]
```

All document uploads, FAISS vector lookups, CSV analytics, conversation histories, profile updates, and WhatsApp retries enforce strict authenticated `user_id` isolation.
