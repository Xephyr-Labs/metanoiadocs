# Read-only access for AI clients

On a single server, set `MCP_OAUTH=1` and `BASE_URL` to the public HTTPS origin. Local testing also accepts HTTP on localhost or 127.0.0.1. Restart the server after changing these settings.

1. Sign in to MetanoiaDocs in the browser your client uses.
2. In a client supporting Model Context Protocol (MCP) browser authorization, add the server URL ending in `/mcp`.
3. Check the callback origin on the consent page. Choose **Allow read access** only if you trust that destination.

The client can search and read accessible pages, including private pages, and list projects, tasks, spaces, folders, sprints and comments. It cannot use these credentials to edit pages or call the ordinary web API.

Access ends after one hour, when you sign out of that browser session, or when the server restarts. Reconnect for another hour. Registrations live in memory for up to a day. Use a single server instance. Existing personal tokens and the local runner keep their own permissions.
