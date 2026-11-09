# Phase 02: Release Ask Prospect+ to Non-Franchisee Users & Interactive AI Training Process — Research & Architecture

## 1. Domain & Codebase Analysis

### Current State of Ask Prospect+ Access Control
1. **Hardcoded Private Beta Whitelist (`ALLOWED_ASK_UIDS`):**
   - Currently, [`src/lib/constants.ts`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/constants.ts#L123-L129) restricts Ask Prospect+ to 5 hardcoded UIDs (`ALLOWED_ASK_UIDS`).
   - This whitelist is checked in 4 places on the client:
     - [`src/app/ask/page.tsx`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/app/ask/page.tsx#L16) (`!ALLOWED_ASK_UIDS.includes(user.uid)` renders a "Feature Coming Soon / Private Beta" gate).
     - [`src/app/ask/ask-client.tsx`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/app/ask/ask-client.tsx#L145) (`const isAllowed = !!user && ALLOWED_ASK_UIDS.includes(user.uid)`).
     - [`src/components/ask/ask-chatbot.tsx`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/components/ask/ask-chatbot.tsx#L44) (`const isAllowed = ALLOWED_ASK_UIDS.includes(user.uid)`).
     - [`src/app/app-layout.tsx`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/app/app-layout.tsx#L1033) (`const canAccessAsk = !!userProfile?.uid && ALLOWED_ASK_UIDS.includes(userProfile.uid)`).
2. **Role & Permission Architecture (`canAccessAskProspectPlus`):**
   - **Target Requirement:** Release Ask Prospect+ (`/ask` workbench + floating `AskChatbot` drawer + `/api/ask/*` endpoints) to **all authenticated users EXCEPT Franchisees** (`activeRole === 'Franchisee'` / `isFranchiseeRole(userProfile)`).
   - **Centralized Helper (`canAccessAskProspectPlus` in [`src/lib/lead-permissions.ts`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/lead-permissions.ts)):**
     - Returns `false` if `!userProfile` or if the user's active role (including role-switched or impersonated Franchisee sessions) is `'franchisee'` (`activeRoleLower === 'franchisee' || isFranchiseeRole(userProfile)`).
     - Returns `true` for all other authenticated internal roles (`admin`, `superadmin`, `super user`, `Sales Manager`, `Account Manager`, `Account Managers`, `Marketing Manager`, `Customer Success`, `Customer Service`, `Operations`, `Operations Manager`, `Outbound Admin`, `Lead Gen`, `Lead Gen Admin`, `Field Sales`, `Field Sales Admin`, `Dashback`, `Finance`, `Finance Manager`, `user` / `Dialer`, etc.).
   - **Navigation & Route Blocking:**
     - Add `/ask` to `blockedFranchiseePaths` in `isBlockedForUserRole` ([`src/app/app-layout.tsx`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/app/app-layout.tsx#L3844)).
     - Hide the floating `AskChatbot` button completely when `!canAccessAskProspectPlus(userProfile, isSuperAdmin)` so Franchisees never see an inaccessible floating widget.
     - Register `'askProspectPlus'` in `DEFAULT_ROLE_ACCESS` and `canView('askProspectPlus')` in [`src/hooks/use-permissions.tsx`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/hooks/use-permissions.tsx).
   - **Server-Side API Enforcement:**
     - Enforce non-Franchisee access across `/api/ask`, `/api/ask/chats`, `/api/ask/training`, `/api/ask/training/assist`, and `/api/ask/quick-task` (returning HTTP `403 Forbidden` if a Franchisee user calls any Ask Prospect+ API endpoint).

---

## 2. Process Design: How Users Train the AI When It Cannot Find Something

### Why the AI Fails to Find Something Today (3 Failure Modes)
When a user asks a question in Ask Prospect+ and the AI "can't find" the answer, it falls into one of three scenarios:

| Scenario | Example User Query | What Happens Today | Gap in Current UX |
| :--- | :--- | :--- | :--- |
| **1. Zero Results Found (`rows.length === 0` or `value === 0`)** | *"Show active customers in NSW"*, *"Show Sarah's trials this month"*, *"Show NDIS leads"* | Query runs against Firestore (e.g. `customerStatus == 'Active'`) and returns `0` rows. Table simply says *"No matching records found for this query."* | User doesn't know **why** 0 rows matched (e.g., status in DB is `'Won'` not `'Active'`, or record is in `companies` not `leads`), and there is no guided prompt to teach the AI what their phrase means. |
| **2. Unrecognized Term / Query Translation Failure (`error` state)** | *"Show golden tickets from yesterday"*, *"List tier 1 VIP accounts"* | AI guesses an invalid field or throws an error. Chat displays a red error alert and 3 generic suggestions. | `ResultsView` is not rendered on error messages, so the **"Correct AI / Teach AI"** button isn't even available when a query fails! |
| **3. Misinterpreted Intent or Wrong Collection/Field** | *"Show active LPOs"* (AI queries `lpo_leads` with `status == 'Active'` instead of `isConverted == true && inactive != true`) | Returns wrong subset or 0 rows. User must click `Correct AI` and manually type database field names in raw text. | Non-technical users (Sales Reps, AMs, CS, Ops) don't know internal Firestore collection/field names (`lpo_leads`, `isConverted`, `customerStatus`), making manual rule writing difficult. |

---

### End-to-End Interactive AI Training & Knowledge Gap Resolution Process

To make training effortless for non-technical users whenever Ask Prospect+ cannot find something, we design a **4-Stage Closed-Loop Training Process**:

```mermaid
flowchart LR
  A["1. Detect 'Can't Find' State\n(0 Results, Error, or User Clicks 'Teach AI')"] --> B["2. Smart Diagnostic & Trigger\nExplain what AI searched + why it missed"]
  B --> C["3. Guided AI Training Assistant\nPlain-English -> AI Schema Mapper OR Visual Builder"]
  C --> D["4. Save (Personal / Global) & Auto Re-Run\nImmediately re-runs query with new rule"]
```

#### Stage 1: Automatic Detection & Smart Diagnostics (`/api/ask`)
When `/api/ask` executes a `QuerySpec` and gets **0 results** (`rows.length === 0` or `count === 0`) or **fails validation**:
- The backend generates a structured **`searchDiagnostic`** object returned alongside the response:
  - `searchedCollection`: e.g. `"leads"` (and human label `"Leads & Prospects"`)
  - `appliedFiltersSummary`: e.g. `customerStatus == "Active", state == "NSW"`
  - `possibleReasons`: Automated checks explaining why 0 records matched:
    - **Enum mismatch detection**: If a filter on `customerStatus`, `bucket`, `status`, or `accountType` used a non-standard value or near-miss, suggest the closest valid enum values (e.g., *"In `leads`, signed/active accounts use `customerStatus == 'Won'` or reside in the `companies` collection"*).
    - **Cross-collection hint**: If searching `leads` by company/customer name or status returned 0 rows, hint that signed customers live in `companies` (or `lpo_leads` for LPOs).
    - **Date window hint**: If a narrow `dateRange` was applied, note the date filter that restricted results.

#### Stage 2: In-Chat "Couldn't Find It? Teach Ask Prospect+" Resolution Card
Whenever a message has **0 results** (`rows.length === 0` or `intent === 'count' && value === 0`) OR an **error** (`msg.error`):
- Render an interactive **Knowledge Gap / Teach AI Banner** directly inside the chat bubble (both in `/ask` and in the `AskChatbot` slide-out drawer):
  - Shows **What Ask Prospect+ Searched** (Collection + Filters + Date Range pills).
  - Shows **Smart Diagnostic Hints** (e.g., 1-click chips to *"Try searching in Signed Companies (`companies`) instead"* or *"Broaden date range"*).
  - Provides a prominent **"Teach AI How to Find This"** button that opens the **Guided Training Wizard** pre-populated with the exact failed/0-result question and its attempted `QuerySpec`.

#### Stage 3: AI-Assisted "Teach AI" Wizard (`/api/ask/training/assist` + Visual Rule Builder)
Instead of forcing users to know Firestore field names, the upgraded `AskTrainingDialog` features a new **"Teach When Not Found" (Guided AI Trainer)** flow with two modes:
1. **Plain-English AI Rule Translator (Recommended for all users):**
   - **Pre-filled Question / Term:** e.g., `"Show active customers in NSW"`
   - **User Explains in Plain English:** *"When I ask for active customers, look in Signed Companies where status is Won"* (or *"When I say 'VIP', I mean leads with total score 80 or above"*).
   - **"Translate to AI Rule" (`POST /api/ask/training/assist`):**
     - Uses Genkit + the 34-collection schema dictionary to convert the user's plain-English explanation into a validated training artifact:
       - **Rule Type:** `vocabulary` (reusable business term shorthand), `correction` (few-shot query mapping), or `instruction` (default role/territory scoping).
       - **Mapped Schema Rule:** e.g. `Query collection 'companies' with filter customerStatus == 'Won' and state == 'NSW'`.
       - **Preview & Edit:** Shows the user the exact collection badge (`companies`), field badges (`customerStatus == 'Won'`), and plain-English summary before saving.
2. **Visual Point-and-Click Schema Mapper (No-Code Dropdown Builder):**
   - Users can also pick from friendly dropdowns:
     - **Target Collection:** (`Leads`, `Signed Companies`, `LPO+ Leads`, `CS Requests`, `Invoices`, `Tickets`, `Packages`, etc.)
     - **Key Field:** Dynamically lists fields for the chosen collection (`COLLECTION_FIELDS[collection]`)
     - **Condition:** (`equals`, `is one of`, `greater than`, etc.) + **Value** (with autocomplete pills for known statuses/buckets/states).
   - Auto-generates the exact training rule string without typing a single field name.

#### Stage 4: Personal + Shared Global Knowledge Base & Instant Re-Run
1. **Dual-Layer Training Storage:**
   - **Personal AI Training (`users/{uid}/ai_training/preferences`):** Every user's personal custom instructions, vocabulary, bookmarks, and corrections.
   - **Global Shared Team Knowledge (`settings/ask_global_training` + `ask_training_GapLogs`):**
     - Users can toggle **"Share this rule with the whole team"**:
       - If the user is an **Admin / Superadmin / Manager** (`admin`, `superadmin`, `super user`, `Sales Manager`, `Marketing Manager`, `Operations Manager`, `Outbound Admin`), they can save directly to **Global Team Training** (`settings/ask_global_training`) so Ask Prospect+ immediately learns the term/rule for **all users across the company**!
       - Any user's "can't find" training submission is also recorded in `ask_training_submissions` so Admins can see what terms/questions users are teaching the AI.
     - `/api/ask` merges both `settings/ask_global_training` (team-wide vocabulary & corrections) and `users/{uid}/ai_training/preferences` (user-specific overrides) when calling `askQueryFlow`.
2. **Save & Immediately Re-Run Query:**
   - Clicking **"Save & Re-Run Query"** in the training dialog saves the new rule, closes the modal, and automatically re-triggers `handleAsk(prefillQuestion)` in the active chat so the user immediately sees the corrected results!
