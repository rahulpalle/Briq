# Connect apps to Briq

[See all 757 catalog entries](PLUGIN-COVERAGE.md). This guide covers the original 37 apps across 15 provider registrations. See [the 50 additional apps](PLUGIN-ACCESS.md) for token readers, OneDrive file browsers, imports and playback. See [self-hosted setup](SELF-HOSTED-APPS.md) for the 670 user-configured JSON endpoints. Live authorization still needs testing.

## Start here

1. Check the existing Briq project in [Vercel](https://vercel.com/dashboard) under Settings → Environment Variables. Check variable names without copying values into chat or source files. Reuse existing registrations when you control them. The local server reported Google and Notion configured. That does not verify production.
2. Keep the existing `SYNCHRONOUS_PROVIDER_KEY` on the hosted server. Only if absent, generate one locally with `openssl rand -hex 32` and save it in the server secret store. Changing it can make saved grants unreadable.
3. Use a web application with a server-side OAuth callback. For each provider prefix below, enter **two** server variables, replacing PROVIDER in `SYNCHRONOUS_PROVIDER_CLIENT_ID` and `SYNCHRONOUS_PROVIDER_CLIENT_SECRET`. For example, use `SYNCHRONOUS_GOOGLE_CLIENT_ID` and `SYNCHRONOUS_GOOGLE_CLIENT_SECRET`. Use the secret value. A provider may call this pair an app key and app secret. Personal access tokens and generic API keys do not fit this flow.
4. Register the exact production callbacks below if the app is served from `https://briq.sh`. For other domains replace the origin with the host that serves the callback. For local testing, use the actual development origin, such as `http://127.0.0.1:8080`, only where the provider accepts it. Use a separate HTTPS test deployment for providers such as Slack. [Slack redirect rules](https://docs.slack.dev/authentication/installing-with-oauth/) · [Microsoft redirect rules](https://learn.microsoft.com/en-us/entra/identity-platform/reply-url)
5. Deploy the changed code with the variables in the right environment. Restart a local server after changing its environment. [Vercel environment changes require redeployment](https://vercel.com/docs/environment-variables).
6. In **Personal → Plugins → Integrations**, choose one app, check the requested access, and sign in. In **Connected**, open its menu and check a known record. For the new readers use **Manage connection**. Check disconnect and reconnect before expanding to other users. Admin approval may be required. Organization workspaces currently block these personal connections.

## Google · GOOGLE

Open [Google Cloud](https://console.cloud.google.com/auth/clients), select the existing project, and edit the Web application client. Configure the audience and test users in Google Auth Platform. Enable the APIs in the [API Library](https://console.cloud.google.com/apis/library). Add each desired authorized redirect URI. [Google web OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server)

| API | Redirect URI | Permission used by Briq |
| --- | --- | --- |
| Drive | `https://briq.sh/api/accounts/drive/callback` | drive.readonly |
| Gmail | `https://briq.sh/api/accounts/gmail/callback` | gmail.modify |
| Calendar | `https://briq.sh/api/calendars/google/callback` | calendar.events |
| [Tasks](https://developers.google.com/workspace/tasks/reference/rest/v1/tasklists/list) | `https://briq.sh/api/accounts/googletasks/callback` | tasks.readonly |
| [Chat](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces/list) | `https://briq.sh/api/accounts/googlechat/callback` | chat.spaces.readonly |
| [Meet REST API](https://developers.google.com/workspace/meet/api/reference/rest/v2/conferenceRecords/list) | `https://briq.sh/api/accounts/googlemeet/callback` | meetings.space.readonly |

Drive also covers Docs, Sheets, Slides, Drawings, Forms, Sites and Vids. The last three browse and open originals only. [Drive file types](https://developers.google.com/workspace/drive/api/guides/mime-types). Chat lists spaces and Meet lists conference records. Neither reads message bodies or transcripts. Review [Chat configuration](https://developers.google.com/workspace/chat/configure-chat-api) and [Google verification requirements](https://support.google.com/cloud/answer/9110914) before public release.

## Microsoft · MICROSOFT

In [Microsoft Entra](https://entra.microsoft.com/), open App registrations, register a Web app or use an existing one, and choose an audience compatible with the common endpoint. Use the Application (client) ID. In Certificates & secrets, create a client secret and save its value and expiration date. Add the Web redirects below. Choose delegated Microsoft Graph permissions for the features you use. Some features require a work or school account. [Register an app](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app) · [Create credentials](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials)

| Feature | Redirect URI | Permission |
| --- | --- | --- |
| OneDrive, Word, Excel, PowerPoint, Visio | `https://briq.sh/api/accounts/onedrive/callback` | Files.Read |
| Outlook mail | `https://briq.sh/api/accounts/outlook/callback` | Mail.ReadWrite, Mail.Send, User.Read |
| Outlook calendar in Briq Calendar | `https://briq.sh/api/calendars/microsoft/callback` | Calendars.ReadWrite |
| OneNote | `https://briq.sh/api/onenote/callback` | Notes.ReadWrite |
| [To Do lists and tasks](https://learn.microsoft.com/en-us/graph/api/todo-list-lists?view=graph-rest-1.0) | `https://briq.sh/api/accounts/todo/callback` | Tasks.Read |
| [Planner assignments](https://learn.microsoft.com/en-us/graph/api/planneruser-list-tasks?view=graph-rest-1.0) | `https://briq.sh/api/accounts/planner/callback` | Tasks.Read |
| [Joined Teams](https://learn.microsoft.com/en-us/graph/api/user-list-joinedteams?view=graph-rest-1.0) | `https://briq.sh/api/accounts/teams/callback` | Team.ReadBasic.All |
| [Followed SharePoint sites](https://learn.microsoft.com/en-us/graph/api/sites-list-followed?view=graph-rest-1.0) | `https://briq.sh/api/accounts/sharepoint/callback` | Sites.Read.All |

SharePoint requests broad site access even though the current view only lists followed sites. Skip that grant if the scope is too broad. Persistent Microsoft sessions also request offline_access.

## Notion · NOTION

Open [Notion integrations](https://www.notion.so/my-integrations), choose a public OAuth connection, register `https://briq.sh/api/notion/callback`, and use its OAuth client ID and secret. Allow reading pages and databases. Enable insertion for copying notes to Notion. Share only the intended pages during authorization. [Notion authorization guide](https://developers.notion.com/docs/authorization)

## Additional providers

Each row is a separate app registration. Follow the linked provider instructions, register the exact callback, and save the two credentials using the prefix in column two. Limit permissions to the scope shown. The new readers display the first page and filter loaded records locally. They do not sync in the background, send messages, or edit provider records.

| Registration and documentation | Prefix | Redirect URI | Access and result |
| --- | --- | --- | --- |
| [GitHub OAuth Apps](https://github.com/settings/developers) · [guide](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app) | GITHUB | `https://briq.sh/api/accounts/github/callback` | No additional scope requested. Public repositories only. |
| [GitLab.com](https://gitlab.com/-/user_settings/applications) · [guide](https://docs.gitlab.com/integration/oauth_provider/) | GITLAB | `https://briq.sh/api/accounts/gitlab/callback` | read_api is broad. Briq lists projects you belong to. |
| [Asana developer console](https://app.asana.com/0/my-apps) · [guide](https://developers.asana.com/docs/oauth) | ASANA | `https://briq.sh/api/accounts/asana/callback` | workspaces:read for workspace names |
| [Linear](https://linear.app/developers/oauth-2-0-authentication) | LINEAR | `https://briq.sh/api/accounts/linear/callback` | read for assigned issues |
| [Todoist](https://developer.todoist.com/api/v1/) | TODOIST | `https://briq.sh/api/accounts/todoist/callback` | data:read for active tasks |
| [Dropbox App Console](https://www.dropbox.com/developers/apps) · [guide](https://developers.dropbox.com/oauth-guide) | DROPBOX | `https://briq.sh/api/accounts/dropbox/callback` | files.metadata.read for top-level items in the authorized folder or account |
| [Box Developer Console](https://app.box.com/developers/console) · [scope guide](https://developer.box.com/guides/api-calls/permissions-and-errors/scopes/) | BOX | `https://briq.sh/api/accounts/box/callback` | root_readonly grants file read access. Briq lists top-level metadata only. |
| [Canva](https://www.canva.dev/docs/connect/authentication/) | CANVA | `https://briq.sh/api/accounts/canva/callback` | design:meta:read for design titles |
| [Slack apps](https://api.slack.com/apps) · [guide](https://docs.slack.dev/authentication/installing-with-oauth/) | SLACK | `https://briq.sh/api/accounts/slack/callback` | User token scope channels:read for public channel names and purposes. Use HTTPS. |
| [Discord developer portal](https://discord.com/developers/applications) · [guide](https://discord.com/developers/docs/topics/oauth2) | DISCORD | `https://briq.sh/api/accounts/discord/callback` | guilds for server names |
| [Zoom Marketplace](https://marketplace.zoom.us/) · [guide](https://developers.zoom.us/docs/integrations/oauth/) | ZOOM | `https://briq.sh/api/accounts/zoom/callback` | User OAuth app with meeting:read:list_meetings for scheduled meetings |
| [Typeform](https://www.typeform.com/developers/get-started/applications/) | TYPEFORM | `https://briq.sh/api/accounts/typeform/callback` | forms:read for form titles and update times |

## Before collecting additional keys

For each self-hosted app you actually run, identify the installation URL, product version, and API documentation. A public source repository is not an account endpoint. For other unsupported apps, decide what records the connector should read or change before requesting credentials. Do not send secrets in chat.

## Verification

Run `node --test tests/plugin-readers.mjs tests/drive-plugin-kinds.mjs tests/guest-provider-session.mjs tests/agent-connections.mjs` for simulated grant and data checks. Then test each registration with a non-sensitive test account. A connector appearing in the list only establishes that code exists. A successful read of an expected record is the live check.
