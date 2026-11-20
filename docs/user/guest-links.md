# Guest links

Share a single thread with a teammate in their browser—no account required. Guests see messages and agent activity stream live, and any message they send waits for your approval before running.

## Prerequisites and sharing

Guest links are a beta. Turn on **Settings → Labs → Guest links** for the machine that runs the
thread. By default, links use [T3 Connect](./remote-access.md): sign in and link that machine.
You can instead configure your own HTTPS endpoint below, without a T3 Connect account.
The machine must stay online while the guest uses the link.
While the setting is off, every guest link on that machine stops working; links that have not
expired work again when you turn it back on.

1. Open the thread's menu (or command palette / mobile long-press) and choose **Share with guest**.
2. Send the copied link to one person (works in one browser and expires after 24 hours).
3. Guest messages appear at the end of the thread (**Request** in the sidebar). Choose **Send** to run as a normal turn (in the thread's current permission mode—review text and files first) or **Dismiss**.

Choose **Stop sharing** to end the link at once. Archiving or deleting the thread, or creating a new
link, also ends it. Unlinking T3 Connect also ends the link when using T3 Connect. You can send or
dismiss guest messages and stop sharing from the mobile app.

## Use your own HTTPS endpoint

Forward your HTTPS endpoint to the machine's T3 Code server, including streaming responses and
attachment requests. Guests must be able to open `/guest` without owner pairing or a separate proxy
login. Keep owner pairing enabled for the rest of T3 Code.

Set `guestLinkBaseUrl` in that server's T3 home `userdata/settings.json`, preserving its other settings:

```json
{
  "guestLinkBaseUrl": "https://guest.example.com"
}
```

Use only an HTTPS origin, with an optional port such as `:8443`. Credentials, paths other than `/`,
query strings, and fragments are not accepted. Host casing, port 443, and a trailing `/` normalize to
the same endpoint. The custom endpoint takes precedence over T3 Connect; it does not configure a
proxy or change owner pairing. Turn on **Settings → Labs → Guest links** after configuring it.

Set `guestLinkBaseUrl` to `null`, or remove it, to use T3 Connect again. A link works only while its
saved host and port match the selected endpoint. Changing the endpoint stops guest requests and closes
open streams at their next access check, within 30 seconds. Restoring the same endpoint lets the same
browser return until expiry, unless you stopped sharing or replaced the link. With no custom endpoint,
disconnecting T3 Connect pauses access; reconnecting on the same hostname restores it.

## What guests can see and attach

- **Visible**: Thread messages, files, agent replies, images, reasoning, plans, questions, and command output. Anything the agent printed is visible—only share threads you're comfortable exposing.
- **Restricted**: No diffs, file browser, model switching, forking, reverting, or answering approvals/questions.
- **Attachments**: Up to 4 files (10 MB total) per message (PNG, JPEG, GIF, WebP images + other files), up to 20 MB total across pending unapproved messages. Dismissing or ending the link deletes pending files.
