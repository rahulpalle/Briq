# Briq • Setup for the 50 additional apps

The 50 entries have four different kinds of support. **41 read a provider API, three use OneDrive, five import files, and one embeds a recording.** The API readers request a preview of names or titles, up to 100 items from the first response. They do not edit records, run background sync or provide full access to the app. The browser filters the preview locally. The implementation was checked with fixtures, not live provider accounts.

## Connect a reader

1. Deploy the updated code or start the updated development server. For hosted connections configure the existing [Briq provider storage](PLUGIN-SETUP.md) first. Use HTTPS or a local development server.
2. Choose one provider below. Follow its linked documentation to obtain a credential for a test account with the minimum required read access. Some providers require an administrator or registered OAuth application. An access token is the result of the provider's authorization flow. A client secret cannot substitute for it.
3. In **Personal → Plugins → Integrations**, choose the app and press **+**. Check the host or subdomain before entering a credential. Enter it in the password field. Never put credentials in chat, screenshots, a CSV or a source file.
4. Check that a known record appears. Test **Connected → Manage connection → Disconnect**. Disconnect removes Briq's saved connection. Revoke the credential separately at the provider if you no longer need it.

The server makes the provider request. The browser does not save the submitted credential to web storage. The existing private provider store holds hosted credentials encrypted. The standalone local server uses its account session. The connection expires after eight hours or earlier if the provider token expires. An expired record is cleared on a subsequent status check. There is no automatic token renewal for these readers.

**For your own accounts only.** Before a public rollout, check each provider's distribution terms and use a registered OAuth flow where required. Treat personal tokens as sensitive even when Briq only performs a read. Test the target plan, region and permissions. An entry under Integrations is not proof of consent or service availability.

## 41 API readers

| Provider documentation | Credential | Other input or server setting | Preview |
| --- | --- | --- | --- |
| [Airtable](https://support.airtable.com/articles/6292134965-getting-started-with-airtables-web-api) | Personal access token | — | accessible bases |
| [Basecamp](https://github.com/basecamp/bc3-api/blob/master/sections/projects.md) | Access token | Account number | projects |
| [BigCommerce](https://docs.bigcommerce.com/developer/api-reference/rest/admin/catalog/products/get-products) | Access token | Store hash | catalog products |
| [Bitbucket](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-repositories/) | API token | Workspace slug, Atlassian email | workspace repositories |
| [Cal.com](https://cal.com/docs/api-reference/v2/event-types/list-event-types) | API key | — | event types |
| [Calendly](https://developer.calendly.com/api-docs/calendly-api/users/get-current-user) | Personal access token | — | your profile name |
| [ClickUp](https://developer.clickup.com/reference/getauthorizedteams) | Personal API token | — | authorized workspaces |
| [Coda](https://coda.io/developers/apis/v1) | API token | — | documents |
| [Egnyte](https://developers.egnyte.com/docs/File_System_Management_API_Documentation) | Access token | Egnyte subdomain | folders under Shared |
| [Figma](https://developers.figma.com/docs/rest-api/projects-endpoints/) | Personal access token | Team ID | team projects |
| [Google Keep](https://developers.google.com/workspace/keep/api/guides) | Google Workspace Keep access token | — | note titles |
| [Intercom](https://developers.intercom.com/docs/references/rest-api/api.intercom.io/tags/listtags) | Access token | — | tags |
| [Jira](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-projects/) | Unscoped Jira Cloud API token | Atlassian subdomain, Atlassian email | projects |
| [Jotform](https://www.jotform.com/developers/api/) | API key | — | forms |
| [Make](https://developers.make.com/api-documentation/api-reference/organizations) | API token | Zone (eu1, eu2, us1 or us2) | organizations |
| [Microsoft Lists](https://learn.microsoft.com/en-us/graph/api/list-list?tabs=http&view=graph-rest-1.0) | Microsoft Graph access token | SharePoint site ID | SharePoint site lists |
| [Microsoft Power Apps](https://learn.microsoft.com/en-us/rest/api/power-platform/powerapps/apps/get-admin-apps?source=docs) | Power Platform admin access token | Environment ID | environment apps |
| [Microsoft Power Automate](https://learn.microsoft.com/en-us/rest/api/power-platform/powerautomate/cloud-flows/list-cloud-flows) | Power Platform access token | Environment ID | cloud flows |
| [Microsoft Power BI](https://learn.microsoft.com/en-us/rest/api/power-bi/reports/get-reports) | Power BI access token | — | reports in My workspace |
| [Miro](https://developers.miro.com/reference/get-boards-1) | Access token | — | boards |
| [Monday.com](https://developer.monday.com/api-reference/docs/basics) | API token | — | boards |
| [n8n](https://docs.n8n.io/api/authentication/) | API key | n8n Cloud workspace subdomain | cloud workflows |
| [Penpot](https://help.penpot.app/technical-guide/integration/) | Personal access token | — | your profile name |
| [Postman](https://learning.postman.com/api-docs/api-reference/collections/get-collections/) | API key | — | collections |
| [Shopify](https://shopify.dev/docs/api/admin-graphql/2026-07) | Admin API access token | myshopify.com store subdomain | store products |
| [Square](https://developer.squareup.com/reference/square/locations-api/list-locations?redirect_hash=navsection-locations) | Production access token | — | business locations |
| [Stripe](https://docs.stripe.com/api/products/list) | Restricted key with Products read permission | — | products |
| [SurveyMonkey](https://api.surveymonkey.com/v3/docs/) | Access token | — | surveys |
| [Tableau](https://developers.tally.so/api-reference/endpoint/forms/list) | REST session token | BRIQ_TABLEAU_ORIGIN and Site LUID | site workbooks |
| [Tally](https://developers.tally.so/api-reference/introduction) | API key | — | forms |
| [Trello](https://developer.twist.com/v3/) | User token | API key | boards |
| [Twist](https://github.com/Doist/twist-sdk-typescript) | Access token | — | workspaces |
| [Unsplash](https://unsplash.com/documentation) | User OAuth access token | — | your profile name |
| [Vercel](https://vercel.com/docs/accounts/access-tokens) | Access token | — | projects |
| [Webex](https://developer.webex.com/docs/create-spaces-add-participants-post-messages-from-postman) | Access token | — | rooms |
| [Webflow](https://developers.webflow.com/data/reference/sites/list) | Site or OAuth token | — | sites |
| [Whereby](https://docs.whereby.com/reference/whereby-rest-api-reference/meetings) | Embedded API key | — | meeting rooms |
| [WooCommerce](https://developer.woocommerce.com/docs/apis/rest-api/authentication/) | Read-only consumer secret | BRIQ_WOOCOMMERCE_ORIGIN and Consumer key | products |
| [Zapier](https://docs.zapier.com/powered-by-zapier/api-reference/zaps/get-zaps-v1) | Workflow API OAuth access token | — | Zaps |
| [Zendesk](https://developer.zendesk.com/documentation/authentication/api-tokens-to-oauth/) | OAuth access token | Zendesk subdomain | ticket subjects |
| [Framer](https://www.framer.com/developers/server-api-quick-start) | Project API key from Site Settings | Project ID and Node 22+ with the Framer SDK | CMS collection names. CSV import is also available. |

**Tableau and WooCommerce.** Set the named server variable to a trusted HTTPS origin such as `https://store.example.com` with no trailing slash, path, embedded credentials or query. Confirm that the displayed site is yours. Tableau requires an active REST session token from [sign-in](https://help.tableau.com/current/api/rest_api/en-us/REST/rest_api_concepts_auth.htm). WooCommerce uses the store's consumer key and consumer secret.

**Google Keep.** The [Keep API](https://developers.google.com/workspace/keep/api/guides) requires suitable Google Workspace authorization. Use the [read-only notes permission](https://developers.google.com/workspace/keep/api/reference/rest/v1/notes/list). For a personal export, choose Import Google Takeout JSON. Existing Keep import skips attachments.

**Specific limitations.** Jira uses email and a compatible Cloud API token. Bitbucket uses [Atlassian email and API token](https://support.atlassian.com/bitbucket-cloud/docs/api-tokens). Jotform and Intercom use their default API hosts. n8n is for n8n Cloud. Make accepts eu1, eu2, us1 and us2. Microsoft Lists requires a site ID and Microsoft Graph access. Power Apps uses the administrator endpoint. Power Automate needs environment access. Zapier requires Workflow API access. For unsupported account types or regions do not paste a token into a different app.

## Three OneDrive browsers

Use the existing [Microsoft registration](PLUGIN-SETUP.md) with OneDrive Files.Read. Search and browse the signed-in user's accessible OneDrive files and open the original. This does not convert or edit them, or enumerate every SharePoint site.

| App | Files |
| --- | --- |
| [Microsoft Loop](https://learn.microsoft.com/en-us/microsoft-365/loop/loop-components-teams) | .loop and .fluid |
| [Microsoft Whiteboard](https://learn.microsoft.com/en-us/microsoft-365/whiteboard/manage-data-organizations) | .whiteboard |
| [Microsoft Clipchamp](https://support.microsoft.com/en-us/clipchamp/can-i-work-on-my-clipchamp-editing-project-on-a-different-computer) | .clipchamp |

## Six tools without account connection

You do not need API keys for these actions. The five imports save copies in Briq when you choose Import. They do not sync later changes. Spreadsheet formats require the full office editor.

| App | Action |
| --- | --- |
| Adobe Express | Download a design as PDF and import it into Briq. This does not embed the Adobe editor. |
| [Doodle](https://help.doodle.com/en/articles/9457344-how-do-i-export-a-group-poll-to-excel) | Export a group poll to Excel and choose its workbook. [Doodle API deprecation](https://help.doodle.com/en/articles/9457023-doodle-api-deprecation) |
| [Evernote](https://help.evernote.com/hc/en-us/articles/209005557-Export-Notes-and-Notebooks-as-ENEX-or-HTML) | Import an ENEX file of at most 16 MB and 500 notes. Titles and plain text only. Attachments, formatting and tags are omitted. |
| [Microsoft Forms](https://support.microsoft.com/en-us/forms/view-results-of-your-form) | Export responses to Excel and import the .xlsx file. |
| WeTransfer | Download the transfer yourself, unzip it and select supported documents. Briq does not retrieve transfer links. |
| [Loom](https://support.atlassian.com/loom/docs/does-loom-have-an-open-api) | Paste a Loom share URL and load the recording. Playback depends on Loom's sharing rules. Briq does not read the video library. |

## Checks

Run `node --test tests/catalog-accounts.mjs tests/drive-plugin-kinds.mjs tests/agent-connections.mjs tests/plugin-readers.mjs tests/guest-provider-session.mjs`. With Playwright Chromium or CHROME_PATH set to a Chrome executable, run `node tests/catalog-browser.mjs`. These checks use simulated records and block external browser requests. Validate live access with a test account before relying on a connector.
