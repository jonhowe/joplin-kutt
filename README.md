# Kutt for Joplin

## Overview

Shorten a published Joplin note URL with your self-hosted Kutt server. Joplin still publishes the note; this plugin only shortens its existing public URL. Kutt outages do not block native publishing.

## Supported versions

- Joplin Desktop 3.7.24 or later with Joplin Server, Joplin Cloud, or Joplin Server SAML as the sync target.
- Kutt 3.2.x with `/api/v2` and `X-API-KEY` authentication.

The publishing workflow has been tested on Linux with Joplin Desktop 3.7.24, self-hosted Joplin Server 3.7.6, and Kutt 3.2.6. Joplin Cloud and SAML have not been verified end to end.

Local-only Joplin and sync targets such as Dropbox or WebDAV do not provide a public note URL for Kutt to shorten.

## Install

Download `com.jhowe.joplin-kutt.jpl` from [GitHub Releases](https://github.com/jonhowe/joplin-kutt/releases/latest). In Joplin, go to **Options → Plugins → gear → Install from file**, select the downloaded file, and restart Joplin.

## Configuration

In **Options → Kutt**, set the Kutt server URL (for example `https://go.example.com`) and API key. Leave **Custom short domain** blank to use the Kutt default. Automatic shortening, copying, and reuse are on by default. Title-based slugs and automatic deletion are off by default. **Tools → Kutt → Test Kutt connection** checks credentials without creating or deleting a link.

Use `https://` for remote Kutt and Joplin servers, including servers on your LAN. To allow remote `http://` for both services, check **I accept the risk of using plain HTTP** in **Options → Kutt**. It is off by default. Anyone who can observe plain HTTP traffic can read your Kutt API key or Joplin password and session token. The checkbox does not bypass HTTPS certificate checks or change Joplin’s own sync or publishing behavior. HTTP on `localhost` and loopback IP addresses (`127.0.0.0/8` or `::1`) does not require the checkbox.

Leave **Joplin Server password** blank if you only create, copy, or view short links. On Joplin Server and Joplin Cloud, Kutt needs your Joplin account password only to sign in for **Unpublish and remove shortened URL**. The **Test Kutt connection** command also checks that login if a password is set. Joplin does not expose the password saved in its sync settings to plugins. With Joplin Server SAML, Kutt uses the existing session instead.

## Kutt API key

In Kutt, open **Settings → API key → Generate key**, then paste the key into Joplin. Regenerating the key replaces the previous key.

## Usage

- Publish with Joplin's **Publish note…** dialog as usual. If you start with **Generate shortened URL** on a private note, choose **Continue to Publish** to open Joplin’s publishing screen. With automatic shortening and clipboard copying on, Kutt copies the short URL after Joplin records the new share.
- In the Markdown editor, right-click a published note to **Copy shortened URL** if it has one, or **Generate shortened URL** if it doesn't. You can also unpublish from that menu. A private note has no Kutt items unless it still has a saved short link, in which case you can remove it.
- **Tools → Kutt** keeps Generate, Copy, Open, and **Test Kutt connection** one level up. **Link management** groups statistics, unpublishing, link removal, and cleanup. Generate is also on the note toolbar and in the note list menu.
- To remove a short link without unpublishing the note, choose **Tools → Kutt → Link management → Remove shortened URL**. This deletes a link the plugin created, or forgets the mapping if the link was reused.
- To take a note offline from Kutt, choose **Tools → Kutt → Link management → Unpublish and remove shortened URL**. This removes the Joplin share and deletes a Kutt link the plugin created. You can still unpublish through Joplin’s own **Publish note…** dialog without giving Kutt your Joplin password.

## Dialog mockup

```text
Kutt
Note: Home Lab Documentation
Public URL: https://notes.example.com/shares/abc
Short URL:  https://go.example.com/home-lab-documentation
[Copy short URL] [Close]
```

## Limitations

- The plugin cannot change the URL Joplin's publish dialog copies. With copy enabled, the plugin copies the short URL afterward, which replaces the clipboard.
- The plugin cannot tell that a note is published until Joplin's share list (`sync.shareCache`) contains it. Sync if Generate says the share is not listed yet.
- Automatic shortening does not backfill shares that already existed the first time the plugin read the share list.
- Title changes do not change an existing short URL.
- The conditional right-click actions are only available in the Markdown editor. Use **Tools → Kutt** in the rich-text editor.
- Automatic cleanup deletes only Kutt links this plugin created and only when that setting is on. After confirmation, the Unpublish command also deletes plugin-created links when automatic cleanup is off. Neither command deletes reused Kutt links.
- A deleted note's short URL can be removed on this desktop only if this desktop has the local index entry. Another desktop that never loaded the note cannot see that index.
- Notebook publishing is not shortened.
- Encrypted notes still follow Joplin's own rule: publishing requires unencrypted upload to be allowed. This plugin does not change that.

## Troubleshooting

- **Kutt 401:** Re-paste or regenerate the Kutt API key.
- **Joplin Server 401:** Re-enter the Joplin Server password, or reconnect in Joplin's sync settings if you use SAML.
- **Connection error:** Run **Test Kutt connection** from **Tools → Kutt** or the Joplin command palette. A failed test opens a log with the attempted endpoint and HTTP status or transport error. **Copy log** puts the redacted text on the clipboard. Kutt failing does not undo native Joplin publishing.
- **Share not listed:** Sync once, then try Generate again.
- **Email sign-in disabled:** Unpublish from Joplin's Publish dialog, then use **Remove shortened URL**.
- **Joplin share removed but Kutt deletion failed:** Restore the Kutt connection, then run **Unpublish and remove shortened URL** again or use **Remove shortened URL**.

## Security

The Kutt API key and Joplin Server password are secure Joplin settings, stored in the system keychain when available. Neither is written to notes or logs. TLS certificate verification stays on. Kutt receives the public URL and, if enabled, a slug rather than the title or note body. Joplin Server receives the password only on `POST /api/sessions`; the returned session ID authenticates requests to list or delete shares. The link mapping syncs as note user data, not as part of the note body.

## Development

```sh
npm install
npm test
```

Tests run offline with fake HTTP responses.

## Build

Run `npm run dist`. The packaged plugin is `publish/com.jhowe.joplin-kutt.jpl`.

## Upgrade and uninstall

Releases use [Semantic Versioning](https://semver.org/) and `vMAJOR.MINOR.PATCH` tags. Install a newer `.jpl` over the existing plugin to upgrade. Settings and synced note user data remain.

Uninstall from **Options → Plugins**. This leaves Kutt links in place and does not erase synced mappings. Use **Remove shortened URL** on each note before uninstall to clear those mappings. Otherwise they remain on the notes until removed or replaced when a note is shortened again after reinstalling.
