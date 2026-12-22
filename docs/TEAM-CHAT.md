# Team chat

Connects a team chat to the workspace: pages open beside a conversation, messages become tasks and pages, and mentions and assignments arrive as direct messages. Mattermost is supported through its [plugin](https://github.com/Xephyr-Labs/mattermost-plugin-metanoiadocs); its README has the setup steps. Off until an admin fills in **Settings > Team chat**.

## Writing a plugin for another chat

A chat server holds one shared secret (at least 24 characters) and sends it as `X-Chat-Secret` on every call.

**Link a person.** Send their browser to `/connect/chat?state=<16-200 letters, digits, - or _>`. After they confirm, they return to `<plugin address>/connect/done?code=&state=`. Check that `state` belongs to the chat user now signed in, then `POST /api/chat/token {code}` within two minutes to get their `token`.

**Act as them.** `Authorization: Bearer <token>` with the secret opens only these:

| Route | Does |
|---|---|
| `GET /api/chat/v1/preview?url=` | Title and details of a link. 404 when it is not theirs to see |
| `GET /api/chat/v1/options` | Projects and folders to choose from |
| `POST /api/chat/v1/tasks` | `{title, projectId, assignToMe, sourceUrl}` |
| `POST /api/chat/v1/pages` | `{title, content, folderId, visibility, sourceUrl}`. Private unless `visibility` is `team` |
| `POST /api/chat/v1/ticket` | `{path}`. Returns a one-minute, one-use address to put in an iframe |
| `DELETE /api/chat/v1/link` | Unlinks the person and ends their panel sessions |

**Receive notifications.** `POST <plugin address>/notify` with `{id, userId, title, body, url}`. Verify `X-Metanoia-Signature`: `sha256=` and the hex HMAC-SHA256 of `<X-Metanoia-Timestamp>.<raw body>` keyed with the secret. Refuse old timestamps, and ignore an `id` you have already handled.
