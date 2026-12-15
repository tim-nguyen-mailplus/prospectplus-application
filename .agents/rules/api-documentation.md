# External API Documentation Rule

Whenever you add a new external API call (outbound HTTP `fetch`, SDK client, webhook integration, or third-party service) to the ProspectPlus application, or modify an existing external API's endpoint, parameters, or response handling:

1. **Update the API Inventory Generator:**
   - Edit `scripts/generate-api-docs.mjs` to add or update the entry under the appropriate platform category in `API_CATEGORIES`.
   - Include all required fields for each API:
     - `name`: Descriptive API name
     - `method`: HTTP method(s) or SDK protocol
     - `endpoint`: Exact URL or endpoint pattern
     - `auth`: Authentication mechanism / header / env var name (never include raw secret values)
     - `params`: Query parameters, headers, and request body fields passed
     - `returns`: Expected response payload / return shape
     - `whyWhenHow`: Short explanation of **Why** it is called, **When** it is triggered, and **How** it is invoked
     - `sources`: Calling file paths in `src/`

2. **Regenerate the Word Document:**
   - Run `node scripts/generate-api-docs.mjs` to regenerate `docs/ProspectPlus_External_API_Inventory.docx`.
   - Verify the command exits with code `0` and updates `docs/ProspectPlus_External_API_Inventory.docx`.
