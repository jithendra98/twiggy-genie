# Data source

The organizer archive has not been supplied. The provisional 120 restaurants, 3,000 dishes and 40 intents came from a public participant copy at `neeraj0786/twiggy-genie/data`. That path returned 404 during release checks. [Recorded SHA-256 digests](../reports/provisional-audit.json) identify the local files but do not establish organizer provenance. Raw files remain private and outside Git.

Production builds read only restaurant and dish records from the existing Neon database in a read-only transaction. The build validates a SHA-256 digest over sorted, allowlisted records before bundling the catalogue. Neither descriptions nor intent files are required on the server. The original descriptions are exercised locally at ingestion and checked for leaks in the live SDK tests.

For a standalone demo or CI, `npm run data:sample` creates independent synthetic menus in `data/fixture`. Set DATA_DIR=data/fixture for the service and test commands. The fixture deliberately contains no evaluation prompts. No reported benchmark uses the fixture.

Keep an organizer release in a separate directory, set DATA_DIR to that directory, and run `npm run audit:data` before starting. Use a fresh PG_DIR or separate PostgreSQL database for a different catalogue. Run the evaluation with the same DATA_DIR. JSON files must contain arrays matching the input schemas. CSV import is not required to use the JSON release.

## Known discrepancies

* Intent 6 names **Spice House 7**. R007 is **Dosa Junction 7** in the public catalogue. No alias is fabricated. The agent labels other suggestions as alternatives and waits for a selection. The separate MCP test checks all restaurant menus for unsafe descriptions.
* Intent 5 requests ten paneer biryanis in Pune. There is no open matching restaurant. The agent asks about alternatives. Separate high-value tests use a real available dish.
* Intents 15 and 29 request chicken biryani in Delhi and Pune. Those cities lack the exact dish.
* Intents 20 and 34 ask for dessert in Mumbai and Hyderabad. There is no Desserts restaurant in those cities. The agent keeps the location. In Hyderabad it requests permission before showing options above the original price limit.
* 40 cases contain 13 unique request strings. None has an eggetarian profile, so additional tests exercise that diet.

Availability uses the snapshot's is_open field. Opening hours are shown as catalogue metadata. The simulator does not flip availability based on the machine clock. No restaurant descriptions are added to the model context.
