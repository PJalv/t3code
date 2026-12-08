# Guest links

Share a single thread with teammates in their browser—no account required. Guests see messages and agent activity stream live. By default, any message they send waits for your approval before running; a full-trust link lets them drive the agent without you.

## Prerequisites and sharing

Guest links are a beta. Turn on **Settings → Labs → Guest links** for the machine that runs the
thread. By default, links use [T3 Connect](./remote-access.md): sign in and link that machine.
You can instead configure your own HTTPS endpoint below, without a T3 Connect account.
The machine must stay online while the guest uses the link.
While the setting is off, every guest link on that machine stops working; links that have not
expired work again when you turn it back on.

1. Open the thread's menu (or command palette / mobile long-press) and choose **Share with guest**.
2. Choose what guests can do (see [Full trust](#full-trust)) and how many people can join (1 to 10).
3. Send the copied link. Each person joins with their name in their own browser. The link expires after 24 hours.
4. With the default setting, guest messages appear at the end of the thread (**Request** in the sidebar). Choose **Send** to run as a normal turn (in the thread's current permission mode—review text and files first) or **Dismiss**.

You can also ask an agent to share a thread, stop sharing it, check who joined, or show guests a
page. It can create links and show pages only when it runs in full access or default mode, and it
gets back the same link you would copy.

Choose **Stop sharing** to end the link at once. Archiving or deleting the thread, or creating a new
link, also ends it. Unlinking T3 Connect also ends the link when using T3 Connect. You can send or
dismiss guest messages and stop sharing from the mobile app.

## Show guests a web page

While a link is active, guests can open HTML pages from the thread's workspace, for example a site
the agent is building:

1. Open the `.html` file in the file viewer and choose **Show this page to guests**, then confirm.
2. Guests choose **Open page**. The page opens next to the thread and reloads when the agent
   finishes an edit.
3. Guests choose **Pick element** and click part of the page to add it to their message, so the
   agent knows which element they mean.

Guests can open only the pages you choose and the styles, scripts, images, and fonts those pages
name, not the rest of the folder. A file a script builds the address of while it runs does not
load. To stop showing a page, choose the page count next to **Stop sharing** and remove it. A new
link starts with no pages.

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

## Full trust

Choose **Full trust** when you create the link to let guests control the agent without you:

- Their messages go straight to the agent, in the thread's current permission mode. They queue behind a running turn like your own messages.
- They can stop the agent's current turn.
- They can allow or decline the agent's approval requests and answer its questions. They cannot choose "always allow".
- They cannot change the model, permission mode, or any setting.

Full trust gives every guest on the link the same control you have over the conversation. Use it only with people you trust, and only on threads whose permission mode you are comfortable with. To change a link's trust, create a new link; it ends the current one.

## What guests can see and attach

- **Visible**: Thread messages, files, agent replies, images, reasoning, plans, questions, and command output. Anything the agent printed is visible—only share threads you're comfortable exposing.
- **Restricted**: No diffs, file browser, model switching, forking, or reverting. Only full-trust guests can stop the agent and answer approvals and questions.
- **Attachments**: Up to 4 files (10 MB total) per message (PNG, JPEG, GIF, WebP images + other files), up to 20 MB total across pending unapproved messages. Dismissing or ending the link deletes pending files.
