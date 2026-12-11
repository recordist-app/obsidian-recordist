# Recordist for Obsidian

Bring a meeting from [Recordist](https://recordist.app/?from=obsidian) into your vault as a note, with the words that were said and the notes and action items Recordist has written.

Recordist keeps the record of your conversations on your own devices. This plugin puts a meeting you choose beside the rest of your notes.

## What you need

The Recordist desktop app, installed and open on the same device: [get Recordist](https://recordist.app/download?from=obsidian&utm_source=obsidian). The plugin works in Obsidian on a desktop, from version 1.13.2.

The app is free to download and asks for an email address before a first recording. Recording and Markdown export are not limited. After your 7 days of Pro, the number of meetings Recordist writes notes for each month is limited without Pro, which is paid.

## Add a meeting

Open the command palette and choose one of these:

- **Recordist: Add a meeting** lists your recent meetings. Type to search by title or by what was said, then press Enter.
- **Recordist: Add the latest meeting** adds the most recent meeting that has ended.

The note opens as soon as it is written. It is the Markdown that Recordist gives to other programs: properties at the top (title, date, people, tags and `meeting_id`), then the notes, the action items and the transcript, with who spoke and when. Notes you wrote in a transcript's margin and captures you attached are not in it. To have those too, export the meeting from Recordist itself.

Names and words in a meeting can come from anyone. Where they hold something Obsidian or a plugin could load, run or hide, such as a remote image, an HTML tag or a query, the plugin writes it so that it shows as plain text.

If the meeting is already in your vault, the plugin opens that note, even if you have moved or renamed it. It never changes a note that is already there. If another note has the same name, the new one gets a number.

If Recordist is still writing a meeting's notes, the plugin tells you and adds nothing. Try again in a few minutes.

If a meeting is ready but Recordist has not written notes for it, the plugin adds the note with the transcript and tells you so. If Recordist writes the notes later, delete that note and add the meeting again to bring them in.

Just after Obsidian opens, it may still be reading your vault. The plugin waits a few seconds so that it can tell whether the meeting is already there. If Obsidian needs longer, the plugin says so and adds nothing.

## Settings

- **Folder for meeting notes** is where new notes go. It is `Meetings` until you change it, and the plugin creates it if it is missing.
- **Access token** is optional and normally left blank. See below.

## What the plugin connects to and reads

- **Network use.** The plugin talks to the Recordist app on the same device, at `http://127.0.0.1:47321`, to list your meetings and fetch the one you choose. It connects to nothing else, and only when you run one of its commands. A link to recordist.app opens in your browser if you select it.
- **A file outside your vault.** Recordist answers only to a program that has its access token. The app keeps a token for your own tools in a small file named `api_token`, and the plugin reads that file so there is nothing to set up. It reads no other file outside your vault. The file is here:
  - macOS: `~/Library/Application Support/app.recordist.desktop/api_token`
  - Windows: `%LOCALAPPDATA%\app.recordist.desktop\api_token`
  - Linux: `~/.local/share/app.recordist.desktop/api_token`, or the same folder under `$XDG_DATA_HOME`
- **The token.** It is sent to the program answering at the address above, which is Recordist when it is open, and nowhere else. The plugin first checks, without the token, that the program answers as Recordist does. The token is never written to a note.
- **What a token can do.** The token Recordist keeps for your tools cannot delete a meeting. A token you make yourself can do everything Recordist's local API allows, including deleting meetings. To use one, open Recordist, go to **Settings, Integrations, New token for another program**, and save it in the plugin's settings. Obsidian keeps it in its secret storage on your device. Your vault holds only the name you gave it.
- **No telemetry and no ads.** The plugin sends none and shows none. The Recordist app may count that a request was made, by its kind and never its content, while **Count how Recordist is used** is on in its **Settings, General**, and it sends those counts to us with your key and a one-way code for your device.

The notes the plugin adds are ordinary files in your vault. If you sync or share your vault, they go where the vault goes.

## Open source and closed source

This plugin is open source under the [MIT License](LICENSE). The Recordist desktop app it works with is closed source. Recordist's privacy policy is at [recordist.app/privacy](https://recordist.app/privacy).

## Build it yourself

```sh
npm ci
npm test
```

`npm test` builds `main.js` and runs the tests against a stand-in for Recordist, so your own meetings are never touched. To try the build, copy `main.js` and `manifest.json` to `.obsidian/plugins/recordist` in a test vault.

Questions and ideas are welcome at [hello@recordist.app](mailto:hello@recordist.app).
