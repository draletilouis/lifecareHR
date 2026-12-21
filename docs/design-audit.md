# Application design audit

## Shared patterns

Use the organisation’s blue for the main action and selected tab. Give the page a short title, place its actions in the command bar, and put filters next to the list they affect. Keep operational counts in lists and summaries. Avoid coloured metric cards.

| Area | Inconsistency found | Shared approach |
| --- | --- | --- |
| People, contracts and administration | Small command buttons and search controls used different heights from operational lists | Shared control height, title scale, focus outline and table heading colour |
| Tasks and organisation modules | Filled filters looked like primary actions. Creation used a typed plus sign | Underlined active filter and a Fluent Add icon |
| Attendance, leave and duty roster | Creation, import and correction buttons occupied the filter row | The command bar contains page actions. Filters stay above the register |
| Payroll | Navigation and page actions used different button treatments | Shared Back, New and Refresh commands |
| Inventory, purchases, sales and finance | Line actions mixed plain links, buttons and typed symbols | Consistent Add line and Remove line buttons |
| Finance | Special pages used separate navigation links for Back and Refresh | Common command bar, with the existing section navigation retained |
| Platform, sign-in and Role Center | Varying type sizes, shadows, spacing and button dimensions | Shared control dimensions, spacing and flatter work surfaces |

## For new screens

- Use `ActionBar` for commands and set `primary` on the main action. Only the first visible primary action receives the filled style. Supply a Fluent icon, a descriptive caption and a stable key. On narrow screens, common utilities in busy bars can collapse to labelled icons.
- Use the variables in `src/app/controls.css`. The standard command height is 34 px, increasing to 38 px at 760 px and below. Buttons inside tables that open records remain text links.
- Use the native button type appropriate to the action. Keep the destructive confirmation distinct from the default action. Avoid relying on colour alone.
- Use the shared grid for operational data. Wide tables can scroll inside their containers. Check the page at 320, 768 and 1366 px, including keyboard focus and long text.
- Keep the organisation and user permission checks in the existing page and server logic.

## Regression checks

Run `tests/design-smoke.mjs` against a disposable local demo with Chrome, Playwright and `LIFECARE_TEST_PORT` set. Set `FINANCE_SCREENSHOTS=1` to capture desktop and mobile views under `.data`. The test checks command dimensions, visible button labelling, off-screen controls, page overflow and browser errors. The workflow smoke tests exercise record changes, approvals and exports separately.

This survey uses sample users and data. It does not certify screen reader behaviour, all permissions, every dialog or all possible record lengths.
