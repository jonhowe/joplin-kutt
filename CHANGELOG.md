# Changelog

## Unreleased

Added an explicit opt-in for plain HTTP to remote Kutt and Joplin servers. The risk acknowledgment is off by default and does not bypass HTTPS certificate checks.

## 0.1.8

Kutt and Joplin API requests now require HTTPS unless the endpoint is on the same computer. Plain HTTP remains available on localhost and loopback IP addresses.

## 0.1.7

Added project links to the plugin manifest, clarified installation and Joplin account requirements, and removed the unused submission script and its dependencies.

The Markdown right-click menu now offers actions based on the note's publish state and saved short link. Tools → Kutt keeps frequent actions visible and groups statistics, unpublishing, removal, and cleanup under Link management.

## 0.1.6

Unpublish now shows the note and its short link separately, explains what will stop working, and offers **Unpublish Note** or **Cancel**.

## 0.1.5

Generate shortened URL now explains why a private note needs to be published and offers **Continue to Publish** or **Cancel**. Publishing still requires confirmation in Joplin.

## 0.1.4

Restored the Tools → Kutt menu on Joplin 3.7.24. Test Kutt connection now opens a copyable failure log with the attempted endpoint and HTTP status or transport error, without credentials.

## 0.1.3

The note list menu keeps Generate shortened URL only. Copy and Unpublish appear on the markdown editor right-click menu when the note is published or has a short URL.

## 0.1.2

The note context menu now has Generate, Copy, and Unpublish only. Open, statistics, and Remove shortened URL stay under Tools → Kutt.

## 0.1.1

Initial release. Shorten published notes with Kutt on Joplin Desktop 3.7.24 or later.
