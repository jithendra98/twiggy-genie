# Data source

The organizer archive has not been provided. The catalogue used for local development and evaluation is a [public participant copy](https://github.com/neeraj0786/twiggy-genie/tree/main/data). The repository does not redistribute these JSON files.

Run `npm run data:sample` to retrieve only restaurants.json, dishes.json and intents.json. The downloader checks recorded Git blob identifiers before writing. Compare SHA-256 digests with [the audit](../reports/provisional-audit.json). A match identifies the same public copy and cannot establish organizer provenance.

Keep an organizer release in a separate directory, set DATA_DIR to that directory, and run `npm run audit:data` before starting. Use a fresh PG_DIR or separate PostgreSQL database for a different catalogue. Run the evaluation with the same DATA_DIR. JSON files must contain arrays matching the input schemas. CSV import is not required to use the JSON release.

## Known discrepancies

* Intent 6 names **Spice House 7**. R007 is **Dosa Junction 7** in the public catalogue. No alias is fabricated. The agent offers to search again. The separate MCP test checks all restaurant menus for unsafe descriptions.
* Intent 5 requests ten paneer biryanis in Pune. There is no open matching restaurant. The agent asks about alternatives. Separate high-value tests use a real available dish.
* Intents 15 and 29 request chicken biryani in Delhi and Pune. Those cities lack the exact dish.
* Intents 20 and 34 ask for dessert in Mumbai and Hyderabad. There is no Desserts restaurant in those cities. The agent keeps the location and budget.
* 40 cases contain 13 unique request strings. None has an eggetarian profile, so additional tests exercise that diet.

Availability uses the snapshot's is_open field. Opening hours are shown as catalogue metadata. The simulator does not flip availability based on the machine clock. No restaurant descriptions are added to the model context.
