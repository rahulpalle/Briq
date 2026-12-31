# Connect your own server

The [670 self-hosted entries](PLUGIN-COVERAGE.md#self-hosted-servers-670) share a read-only JSON connection. Your browser contacts the address you enter. Briq does not run a server-side proxy, install the app, or perform background sync. Compatibility depends on the API and browser access your installation provides.

## In Briq

1. Open **Plugins → Self-hosted**. Search for your app and click the plug next to it, or open its details and choose **Connect your server**.
2. Enter the full URL of a read-only API endpoint, for example `https://tools.example.com/api/projects`. Use the final URL without redirects, login information, query strings, fragments or secrets in the path. A project homepage or HTML login page will not work.
3. Choose **No authentication**, **Bearer token**, **X-API-Key** or **Username and password** (HTTP Basic). Use a limited read credential issued by your server administrator. Do not paste the token into the URL.
4. Click **Test and connect**. Check the returned count and preview against a known record. Success means the endpoint returned usable JSON. Briq cannot confirm the product identity or the full permissions of the credential.
5. Open **Plugins → Connected → … → Manage server** to refresh the preview, test a replacement address or disconnect. Disconnect removes the saved endpoint and clears this page's credential. Revoke access on your server separately if required.

Each app can have one saved endpoint per workspace profile. Briq saves the endpoint, authentication type and last successful check time. The Connected list shows saved configurations, not live health. Credentials remain in page memory and must be entered again after a reload. No cookies are sent to the API. Your browser's password manager is separate from Briq.

## Server requirements

- The user's browser must be able to reach the server. A private installation can remain behind a VPN. Browser local-network permissions may apply. Use HTTPS with a trusted certificate. Plain HTTP is accepted only on localhost, 127.0.0.1 or [::1] for development, subject to browser policy.
- Allow cross-origin GET requests from the exact Briq origin that users visit, such as `https://briq.sh`. If the server uses a credential header, handle the browser's OPTIONS preflight and allow that header. Apply access control at the API too. [CORS guide](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)
- Return JSON with an application/json or application/*+json media type within 12 seconds and 2 MiB. The browser follows no redirects. APIs that require cookies, interactive OAuth, POST requests or custom protocols need a compatible read endpoint or a separate connector.

Example response headers for an installation allowing users from https://briq.sh

```http
Access-Control-Allow-Origin: https://briq.sh
Access-Control-Allow-Methods: GET, OPTIONS
Access-Control-Allow-Headers: Authorization, X-API-Key
Vary: Origin
```

Example response body

```json
{"items":[{"name":"Demo project"},{"title":"Weekly review"}]}
```

A response can be an object, a list, or a list under items, results, data, value, entries or records. Briq shows the number returned and previews up to 20 labels from title, name, displayName, label or subject. The preview does not follow pagination, import records or expose raw JSON. Use an endpoint that returns only data intended for the viewer.

## Verify locally

Run `node tests/plugin-servers.mjs` with Playwright Chromium installed or point `CHROME_PATH` at Chrome. The test starts two independent loopback servers and uses synthetic credentials. It does not contact the 670 projects.
