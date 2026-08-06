# Architecture Diagrams

The canonical diagram set. Topical documents link here rather than duplicating,
so there is one place to keep correct.

All diagrams are Mermaid and render natively on GitHub.

| # | Diagram | Answers |
|---|---------|---------|
| 1 | [System architecture](#1-system-architecture) | What are the pieces and who talks to whom? |
| 2 | [Authentication flow](#2-authentication-flow) | How does a user prove identity? |
| 3 | [Authorization flow](#3-authorization-flow) | How is a request allowed or refused? |
| 4 | [Database schema](#4-database-schema) | What is stored and how does it relate? |
| 5 | [RBAC model](#5-rbac-model) | Which role may do what? |
| 6 | [Retrieval and extraction](#6-retrieval-and-extraction-ai-flow) | How does a document become a cited answer? |
| 7 | [Obligation lifecycle](#7-obligation-lifecycle-workflow) | How does work move through states? |
| 8 | [Document ingestion](#8-document-ingestion-workflow) | What happens to an uploaded file? |
| 9 | [Deployment topology](#9-deployment-topology) | What runs where in production? |
| 10 | [Security architecture](#10-security-architecture) | Where are the trust boundaries? |
| 11 | [User journey](#11-user-journey) | What does a person actually do here? |
| 12 | [Request lifecycle](#12-request-lifecycle) | What happens between click and response? |

---

## 1. System architecture

```mermaid
flowchart TB
    subgraph client["Browser"]
        UI["React 19 UI<br/>Server + Client Components"]
    end

    subgraph vercel["Vercel Edge and Serverless"]
        MW["Middleware<br/>session, maintenance, route guard"]
        RSC["Server Components<br/>data reads"]
        API["Route Handlers<br/>/api/ai, /api/documents, /api/cron"]
    end

    subgraph supabase["Supabase"]
        AUTH["Auth (GoTrue)<br/>JWT issuance"]
        PG[("Postgres<br/>+ Row Level Security<br/>+ pgvector")]
        STORE["Storage<br/>documents, evidence"]
    end

    subgraph ai["Google Gemini"]
        CHAT["Chat model<br/>extraction and answers"]
        EMB["Embedding model<br/>768-dim vectors"]
    end

    UI -->|"authenticated session"| MW
    MW --> RSC
    MW --> API
    UI -->|"direct reads, RLS enforced"| PG
    RSC --> PG
    API --> PG
    API --> STORE
    API -->|"server-side only,<br/>key never reaches browser"| CHAT
    API --> EMB
    MW --> AUTH
    AUTH -.->|"JWT carries user id + role"| PG

    classDef trust fill:#0f766e,stroke:#134e4a,color:#fff
    class PG trust
```

**The load-bearing detail:** the browser talks to Postgres directly. That is only
safe because Row Level Security — not application code — decides which rows come
back. The database is the trust boundary, marked above.

---

## 2. Authentication flow

```mermaid
sequenceDiagram
    actor U as User
    participant B as Browser
    participant M as Middleware
    participant A as Supabase Auth
    participant DB as Postgres

    U->>B: Submit credentials
    B->>DB: check_login_rate_limit(ip)
    alt Rate limit exceeded
        DB-->>B: rejected
        B-->>U: Too many attempts, try later
    else Within budget
        B->>A: signInWithPassword
        alt Invalid credentials
            A-->>B: 400 invalid
            B-->>U: Generic failure message
        else Valid
            A-->>B: access token + refresh token
            B->>B: Store session in cookies
            B->>M: Request protected route
            M->>A: Refresh session once per request
            A-->>M: Verified user
            M->>DB: SELECT role, is_active FROM profiles
            alt Account deactivated
                M->>A: signOut
                M-->>B: Redirect to login (account_inactive)
            else Active
                M-->>B: Continue to route
            end
        end
    end
```

Two decisions worth naming. The failure message is deliberately generic so it
cannot be used to enumerate which email addresses exist. And the session is
refreshed exactly once per request — with refresh-token rotation enabled, a
second refresh in the same request would invalidate the first token and sign the
user out.

---

## 3. Authorization flow

```mermaid
flowchart TD
    REQ["Incoming request"] --> STATIC{"Static asset<br/>or /api route?"}
    STATIC -->|Yes| PASS["Pass through"]
    STATIC -->|No| SESSION["Refresh session once"]

    SESSION --> MAINT{"Maintenance mode on?"}
    MAINT -->|"Error reading flag"| FAILOPEN["Treat as OFF<br/>fail open"]
    MAINT -->|Yes| OWNER{"Is system owner?"}
    OWNER -->|No| MPAGE["Serve maintenance page"]
    OWNER -->|Yes| AUTHED
    MAINT -->|No| AUTHED
    FAILOPEN --> AUTHED

    AUTHED{"Authenticated?"}
    AUTHED -->|No| PUBLIC{"Public route?"}
    PUBLIC -->|Yes| ALLOW["Render"]
    PUBLIC -->|No| LOGIN["Redirect to login<br/>preserve intended path"]

    AUTHED -->|Yes| ACTIVE{"Account active?"}
    ACTIVE -->|No| SIGNOUT["Sign out and redirect"]
    ACTIVE -->|Yes| ROLE{"Role permitted<br/>for this route?"}
    ROLE -->|No| FORBID["Redirect to dashboard<br/>error=forbidden"]
    ROLE -->|Yes| PERM{"Permission slug<br/>satisfied?"}
    PERM -->|No| FORBID
    PERM -->|Yes| ALLOW

    ALLOW --> RLS["Every query still passes<br/>Row Level Security"]

    classDef gate fill:#7c2d12,stroke:#431407,color:#fff
    class RLS gate
```

**Route checks are UX. RLS is the gate.** Everything above the highlighted node
exists so users see sensible pages instead of errors. If every check above were
removed, the data would still be protected — that is the test of whether an
authorization model is real.

---

## 4. Database schema

```mermaid
erDiagram
    profiles ||--o{ obligations : "owns"
    profiles ||--o{ controls : "owns"
    profiles ||--o{ evidence : "uploaded"
    profiles ||--o{ attestations : "signed"
    profiles ||--o{ audit_events : "acted"
    profiles ||--o{ tasks : "assigned"

    frameworks ||--o{ documents : "published as"
    frameworks ||--o{ obligations : "defines"

    documents ||--o{ document_chunks : "split into"
    documents ||--o{ obligations : "source of"

    obligations }o--o{ controls : "mapped via obligation_controls"
    controls ||--o{ evidence : "demonstrated by"
    controls ||--o{ attestations : "attested in"

    obligations ||--o{ tasks : "raises"
    controls ||--o{ tasks : "raises"

    profiles {
        uuid id PK
        text email UK
        text full_name
        user_role role
        boolean is_active
        boolean is_system_owner
    }
    frameworks {
        uuid id PK
        text name
        text version
        text publisher
        text source_url
    }
    documents {
        uuid id PK
        uuid framework_id FK
        text title
        text storage_path
        text mime_type
        int page_count
        doc_status status
        uuid uploaded_by FK
    }
    document_chunks {
        uuid id PK
        uuid document_id FK
        text content
        int page_from
        int page_to
        vector embedding
    }
    obligations {
        uuid id PK
        uuid document_id FK
        text clause_ref
        text text
        obligation_status status
        criticality criticality
        int page_from
        int page_to
        uuid owner_id FK
        uuid created_by FK
    }
    controls {
        uuid id PK
        text key UK
        text title
        control_status status
        uuid owner_id FK
    }
    evidence {
        uuid id PK
        uuid control_id FK
        text title
        text storage_path
        date valid_from
        date valid_until
        review_status review_status
        uuid uploaded_by FK
    }
    attestations {
        uuid id PK
        uuid control_id FK
        uuid attested_by FK
        timestamptz attested_at
        date period_start
        date period_end
    }
    audit_events {
        uuid id PK
        uuid actor_id FK
        text action
        text entity_type
        uuid entity_id
        jsonb metadata
        timestamptz created_at
    }
```

`obligations` to `controls` is many-to-many on purpose: one control frequently
satisfies the same requirement across several frameworks, and that overlap is
the most useful thing the system can show you.

---

## 5. RBAC model

```mermaid
flowchart LR
    subgraph roles["Roles"]
        O["owner"]
        CM["compliance_manager"]
        CO["control_owner"]
        AUD["auditor"]
        V["viewer"]
    end

    subgraph caps["Capability groups"]
        SYS["System<br/>maintenance, roles"]
        MANAGE["Manage<br/>frameworks, obligations, mapping"]
        EVID["Evidence<br/>upload, attest owned controls"]
        READ["Read<br/>all obligations and controls"]
        EXPORT["Export<br/>reports, audit trail"]
    end

    O --> SYS
    O --> MANAGE
    O --> EVID
    O --> READ
    O --> EXPORT

    CM --> MANAGE
    CM --> EVID
    CM --> READ
    CM --> EXPORT

    CO --> EVID
    CO --> READ

    AUD --> READ
    AUD --> EXPORT

    V --> READ

    classDef owner fill:#7c2d12,stroke:#431407,color:#fff
    class O owner
```

`control_owner` sees everything but may only attach evidence to controls they
own — enforced by policy, not by hiding a button. `auditor` is read-plus-export
and can never write, which is what makes an audit trail credible.

---

## 6. Retrieval and extraction (AI flow)

```mermaid
sequenceDiagram
    actor U as User
    participant API as Route Handler
    participant RL as Rate limiter
    participant DB as Postgres + pgvector
    participant EMB as Embedding model
    participant LLM as Chat model

    U->>API: Ask a question
    API->>RL: check_rate_limit(user, route)
    alt Over budget
        RL-->>API: denied
        API-->>U: 429 with retry hint
    else Within budget
        API->>EMB: Embed the question
        EMB-->>API: 768-dim vector
        API->>DB: Vector search, RLS applied
        Note over DB: Only chunks the user is<br/>already entitled to read
        DB-->>API: Top-k chunks with page refs
        API->>API: Fence each chunk as untrusted<br/>numbered BEGIN/END blocks
        API->>LLM: System prompt + guard + fenced blocks
        Note over API,LLM: Instructions live OUTSIDE the fence.<br/>Document text lives INSIDE it.
        LLM-->>API: Answer with [1] [2] citations
        API-->>U: Answer, sources, page numbers
    end
```

**The security claim, stated precisely:** fencing reduces the blast radius of a
malicious document, it does not eliminate it. The hard boundary is the RLS-
filtered retrieval step — the model physically cannot be handed a chunk the user
was not already allowed to read, so a successful injection cannot cross a user
boundary. That is why the guarantee lives in the database and not in the prompt.

---

## 7. Obligation lifecycle (workflow)

```mermaid
stateDiagram-v2
    [*] --> extracted: Model extracts from source

    extracted --> triaged: Human confirms it is a real obligation
    extracted --> not_applicable: Out of scope for this organisation

    triaged --> mapped: Linked to one or more controls
    triaged --> accepted_risk: Documented decision not to comply

    mapped --> evidenced: Evidence attached to every mapped control
    mapped --> in_review: Sent for review without full evidence

    evidenced --> in_review: Submitted for reviewer sign-off
    in_review --> evidenced: Reviewer requests changes
    in_review --> attested: Reviewer signs off

    attested --> mapped: Evidence expired, re-work needed
    accepted_risk --> triaged: Risk decision revisited
    not_applicable --> triaged: Scope changed

    attested --> [*]
```

Every terminal state is reversible except deletion. Compliance status changes
when evidence expires or scope shifts, so a one-way state machine would model
the domain incorrectly.

---

## 8. Document ingestion workflow

```mermaid
flowchart TD
    UP["User selects file"] --> SIZE{"Within size limit?"}
    SIZE -->|No| REJ1["Reject: too large"]
    SIZE -->|Yes| MIME{"MIME type<br/>allow-listed?"}
    MIME -->|No| REJ2["Reject: unsupported type"]
    MIME -->|Yes| MAGIC{"Magic bytes match<br/>the declared type?"}

    MAGIC -->|No| REJ3["Reject: content mismatch"]
    MAGIC -->|Yes| RATE{"Upload budget<br/>remaining?"}
    RATE -->|No| REJ4["Reject: 429"]

    RATE -->|Yes| STORE["Write to Storage<br/>path scoped to the org"]
    STORE --> ROW["Insert documents row<br/>uploaded_by pinned by trigger"]
    ROW --> TEXT["Extract text<br/>preserve page markers"]
    TEXT --> CHUNK["Chunk on clause boundaries"]
    CHUNK --> EMBED["Embed each chunk"]
    EMBED --> INDEX["Store vectors with page range"]
    INDEX --> EXTRACT["Model proposes obligations<br/>each carrying a page citation"]
    EXTRACT --> REVIEW["Queued as 'extracted'<br/>awaiting human triage"]

    classDef reject fill:#7f1d1d,stroke:#450a0a,color:#fff
    class REJ1,REJ2,REJ3,REJ4 reject
```

**Why magic bytes matter:** the `Content-Type` header is set by the client and
therefore means nothing. A `.exe` renamed to `.pdf` announces itself as a PDF.
The only trustworthy signal is the first few bytes of the file itself.

Note also that `uploaded_by` is pinned by a `BEFORE INSERT` trigger rather than
accepted from the request body — a client that could name someone else as the
uploader could forge the audit trail.

---

## 9. Deployment topology

```mermaid
flowchart TB
    subgraph edge["Vercel Edge Network"]
        CDN["Static assets and cache"]
        MWE["Middleware<br/>runs at the edge"]
    end

    subgraph fn["Vercel Serverless (region-pinned)"]
        SSR["Server Components"]
        RH["Route handlers"]
        CRON["Scheduled job<br/>daily 09:00 UTC"]
    end

    subgraph sb["Supabase (managed)"]
        PGP[("Postgres + pgvector")]
        AUTHP["Auth"]
        STORP["Storage"]
    end

    GEM["Google Gemini API"]

    USER["User"] --> CDN
    CDN --> MWE
    MWE --> SSR
    MWE --> RH
    SSR --> PGP
    RH --> PGP
    RH --> STORP
    RH --> GEM
    MWE --> AUTHP
    CRON -->|"Bearer CRON_SECRET"| RH

    classDef closed fill:#7f1d1d,stroke:#450a0a,color:#fff
    class CRON closed
```

The scheduled route **fails closed** — without `CRON_SECRET` it returns 401 and
does nothing. That is the opposite of the maintenance check, which fails open. A
missed reminder is an inconvenience; an unauthenticated job that can write is a
vulnerability. A broken availability check that takes the whole site down is
worse than the check not running. Direction of failure is a decision, made
per-control.

---

## 10. Security architecture

```mermaid
flowchart TB
    subgraph untrusted["Untrusted"]
        BROWSER["Browser and user input"]
        DOCS["Uploaded document content"]
    end

    subgraph semi["Semi-trusted — validates, never authorises alone"]
        MW2["Middleware<br/>route guard, session"]
        ROUTES["Route handlers<br/>Zod validation, rate limits"]
        PROMPT["Prompt assembly<br/>fencing and guard"]
    end

    subgraph trusted["Trusted — the real boundary"]
        RLS["Row Level Security policies"]
        TRIG["Attribution triggers"]
        SD["SECURITY DEFINER functions"]
    end

    subgraph secrets["Never reaches the browser"]
        SRK["service_role key"]
        GK["Gemini API key"]
        CS["CRON_SECRET"]
    end

    BROWSER --> MW2 --> ROUTES --> RLS
    DOCS --> PROMPT
    PROMPT -.->|"cannot widen access"| RLS
    ROUTES --> TRIG
    ROUTES --> SD
    ROUTES -.-> SRK
    ROUTES -.-> GK

    classDef t fill:#0f766e,stroke:#134e4a,color:#fff
    classDef u fill:#7f1d1d,stroke:#450a0a,color:#fff
    class RLS,TRIG,SD t
    class BROWSER,DOCS u
```

Uploaded document content sits in the same trust tier as raw user input. Treating
model input as trusted because it "came from our own storage" is the mistake this
diagram exists to prevent.

---

## 11. User journey

```mermaid
journey
    title Compliance manager onboarding a new framework
    section Bring the standard in
      Sign in: 5: Manager
      Create framework entry: 4: Manager
      Upload the published standard: 4: Manager
      Wait for extraction: 3: Manager
    section Make it real
      Review extracted obligations: 3: Manager
      Discard false positives: 2: Manager
      Map obligations to controls: 3: Manager
      Assign control owners: 4: Manager
    section Prove it
      Owner attaches evidence: 4: Control owner
      Manager reviews and signs off: 5: Manager
      Auditor reads the trail: 5: Auditor
    section Keep it true
      Evidence expiry reminder: 4: Manager
      Re-attest for the period: 5: Manager
```

The low scores are honest. Triage is the least pleasant step in the product —
reviewing machine-extracted obligations one by one is tedious work, and pretending
otherwise would hide the place most worth improving.

---

## 12. Request lifecycle

```mermaid
sequenceDiagram
    participant B as Browser
    participant E as Edge middleware
    participant S as Server component
    participant D as Postgres
    participant C as Client component

    B->>E: GET /obligations
    E->>E: Refresh session once
    E->>D: maintenance_active()
    D-->>E: false
    E->>D: SELECT role, is_active
    D-->>E: compliance_manager, active
    E->>E: Route permitted
    E->>S: Continue

    S->>D: Query obligations
    Note over D: RLS filters to rows<br/>this user may read
    D-->>S: Permitted rows only
    S-->>B: Streamed HTML with data

    B->>C: Hydrate
    C->>D: Subsequent reads, same session
    Note over C,D: The same policies apply.<br/>A client-side query cannot<br/>see more than the server did.
```

The final note is the whole architecture in one sentence: because authorization
lives in the database, a client-side query and a server-side query return exactly
the same rows. There is no privileged path to forget to protect.
