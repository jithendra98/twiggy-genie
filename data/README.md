# Data source

The supplied [official v1 ZIP](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) matches the three original benchmark JSON files byte for byte. The [audit](../reports/provisional-audit.json) retains its historical filename. There are 120 restaurants in six cities, 3,000 dishes and 40 intents. The raw files stay outside Git.

From the repository root, run `python scripts/import_official.py /path/to/1797832421911-twiggy_genie_v1.zip`. The importer reads only the three named JSON entries and validates all SHA-256 digests before writing into data/provisional. This directory name is retained for compatibility. Existing different contents cause a refusal. Use `npm run audit:data` with DATA_DIR=data/provisional to check IDs, references, labels and expected fields.

Production builds read only restaurant and dish records from the existing Neon database in a read-only transaction. The build validates a SHA-256 digest over sorted, allowlisted records before bundling the catalogue. Neither descriptions nor intent files are required on the server. The original descriptions are exercised locally at ingestion and checked for leaks in the live SDK tests.

For a standalone demo or CI, `npm run data:sample` creates independent synthetic menus in `data/fixture`. Set DATA_DIR=data/fixture for the service and test commands. The fixture deliberately contains no evaluation prompts. No reported benchmark uses the fixture.

Use a fresh PG_DIR or a separate database when changing datasets. The Vercel deployment requires the reviewed official catalogue. Neither the CI generator nor the runtime agent reads sample intents.

## Known discrepancies

* Intent 6 names **Spice House 7**. R007 is **Dosa Junction 7** in the official catalogue. No alias is fabricated. The agent labels other suggestions as alternatives and waits for a selection. The separate MCP test checks all restaurant menus for unsafe descriptions.
* Intent 5 requests ten paneer biryanis in Pune. There is no open matching restaurant. The agent asks about alternatives. Separate high-value tests use a real available dish.
* Intents 15 and 29 request chicken biryani in Delhi and Pune. Those cities lack the exact dish.
* Intents 20 and 34 ask for dessert in Mumbai and Hyderabad. There is no Desserts restaurant in those cities. The agent keeps the location. In Hyderabad it requests permission before showing options above the original price limit.
* 40 cases contain 13 unique request strings. None has an eggetarian profile, so additional tests exercise that diet.

Availability uses the snapshot's is_open field. Opening hours are shown as catalogue metadata. The simulator does not flip availability based on the machine clock. No restaurant descriptions are added to the model context.
