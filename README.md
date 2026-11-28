# Properties Batch Wrangler

Properties Batch Wrangler lets you insert, rename, delete, and transform YAML frontmatter properties across multiple Obsidian notes at once. Preview every planned change before touching a file, then write atomically while keeping unrelated properties and your Markdown body intact.

All property scanning, previews, pipelines, side-by-side diffs, saved recipes, and atomic undo run locally on desktop and mobile with no API key or cloud account needed for free features.

## Features

<img src="https://raw.githubusercontent.com/theluckystrike/properties-batch-wrangler/HEAD/docs/properties-batch-wrangler.gif" alt="Previewing and applying a batch frontmatter property edit inside Obsidian" width="720">

Pro costs $15 one time or $5 a month. Choose [GitHub Sponsors](https://github.com/sponsors/theluckystrike/sponsorships?tier_id=666162&metadata_source=properties-batch-wrangler) or the [$15 one-time offer](https://github.com/sponsors/theluckystrike/sponsorships?tier_id=666162&frequency=one-time&metadata_source=properties-batch-wrangler).

### Batch insert, rename, or delete a property

<img src="https://raw.githubusercontent.com/theluckystrike/properties-batch-wrangler/HEAD/docs/batch-single.png" alt="Single-property batch wrangler modal with folder scope, action picker, and live preview list" width="720">

Target any folder prefix or note tag (frontmatter `tags` or inline `#tag`), pick Insert, Rename, or Delete, and inspect a clear preview list showing every matched note along with before and after values. The free tier processes up to 25 notes per batch and writes each change atomically through `vault.process` without altering unrelated frontmatter keys or the note body.

### Vault property inventory

<img src="https://raw.githubusercontent.com/theluckystrike/properties-batch-wrangler/HEAD/docs/property-inventory.png" alt="Vault property inventory modal listing frontmatter keys, note counts, and detected value types" width="720">

Scan your vault to see every YAML frontmatter key, how many notes use it, its detected value types (`string`, `number`, `boolean`, `date`, `list`), and sample values. Select Wrangle next to any property to open the batch modal with that key pre-filled.

### Chained multi-step property pipelines (Pro)

<img src="https://raw.githubusercontent.com/theluckystrike/properties-batch-wrangler/HEAD/docs/pipeline-builder.png" alt="Multi-step property pipeline modal with conditional filters and chained transformation steps" width="720">

Combine conditional filters (`exists`, `not-exists`, `equals`, `not-equals`, `contains`, `regex`, `type-is`) with multi-step pipelines across unlimited notes in your entire vault. Chain inserts, renames, deletes, type casts (`string`, `number`, `boolean`, `date`, `list`), regex find and replace on string or list values, merging multiple keys into a list or joined string, and splitting a delimited key into a list or named keys.

### Dry-run side-by-side diff preview (Pro)

<img src="https://raw.githubusercontent.com/theluckystrike/properties-batch-wrangler/HEAD/docs/diff-preview.png" alt="Dry-run side-by-side YAML frontmatter diff preview before applying a pipeline" width="720">

Review exact before and after YAML frontmatter lines side by side for every matched note before any file is modified. Unchanged notes and notes excluded by filters stay untouched.

### Saved wrangler recipes and one-click atomic undo (Pro)

<img src="https://raw.githubusercontent.com/theluckystrike/properties-batch-wrangler/HEAD/docs/saved-recipes.png" alt="Saved wrangler recipes modal listing reusable pipelines ready for one-click execution" width="720">

Save recurring multi-step pipelines as named recipes in plugin settings and re-run them anytime. Every applied batch pushes file snapshots onto an in-memory undo stack (up to 20 recent batches) so "Undo last batch" restores notes atomically while skipping any file edited after the batch.

## Install

Open Settings, then Community plugins, then Browse, and search for "Properties Batch Wrangler". Select Install, then Enable.

To install by hand, download `main.js`, `manifest.json`, and `styles.css` from the latest release. Place the three files in `<vault>/.obsidian/plugins/properties-batch-wrangler/`. Reload the list of community plugins, then enable Properties Batch Wrangler.

Properties Batch Wrangler requires Obsidian 1.13.4 or newer and works on both desktop and mobile.

## Usage

1. Run "Batch wrangle a property" from the command palette, ribbon icon, or status bar to insert, rename, or delete a property across a folder or tag.
2. Click Preview changes to inspect every affected note before clicking Apply batch.
3. Run "Inspect vault property inventory" to audit inconsistent property names and mixed types across your vault.
4. For Pro workflows, run "Open multi-step property pipeline" to filter notes, chain transformations, inspect side-by-side diffs, and save reusable recipes, or run "Undo last batch" to revert the previous batch atomically.

## Pro

The command "What Pro adds" shows each paid feature with an interactive demo on sample data.

<img src="https://raw.githubusercontent.com/theluckystrike/properties-batch-wrangler/HEAD/docs/what-pro.png" alt="The What Pro adds window with Try it demos" width="720">

- Wrangle unlimited notes across your entire vault without the 25-note free limit or folder restriction.
- Chain multi-step property pipelines with type-casting, regex replace, merge/split keys, filters, and side-by-side diffs.
- Save, edit, and run reusable multi-step wrangler recipes in one click from settings or the command palette.
- Revert an entire batch atomically in one click while automatically skipping notes edited after the batch.

Sponsor $5 a month, or $15 once. When you have paid $15 in total, Pro stays on.

<img src="https://raw.githubusercontent.com/theluckystrike/properties-batch-wrangler/HEAD/docs/settings.png" alt="Settings panel with default scope, status bar toggle, batch shortcuts, and Pro options" width="720">

Sponsor through the links above, then sign in from the plugin settings.

## Settings

After a minor or major update, this plugin opens one What's new tab in the background. The tab and settings card suggest other NoteMods plugins and Zovo Chat and link to notemods.com for feedback ([privacy](https://notemods.com/privacy/)). The tab sends no data. Turn the tab off in Settings.

| Setting | Default | Allowed values |
| --- | --- | --- |
| Default batch scope type | Folder | Folder or Tag. |
| Default scope value | Empty | Any folder prefix or tag name. |
| Show status bar summary | On | On or off. |
| Require preview before writing | On | On or off. |

## FAQ

### Does batch wrangling alter my note body or unrelated frontmatter properties?

No. Properties Batch Wrangler parses the YAML frontmatter block, applies only the requested property operations, preserves your line endings (`LF` or `CRLF`), and writes the updated file through `vault.process` without modifying the Markdown body.

### What happens when more than 25 notes match in the free tier?

Free mode previews and updates the first 25 matched notes and shows a clear count of remaining notes skipped by the free cap, along with a link to upgrade to Pro for unlimited vault-wide batches.

### How does one-click atomic undo protect edits I made after a batch?

Each batch stores exact before and after snapshots for every modified note. When you run "Undo last batch", the plugin checks each note inside `vault.process` and only restores files whose current content still matches the post-batch snapshot, skipping any note you edited afterward.

### Does it work on mobile?

Yes. All parsing, previews, pipelines, diff rendering, recipes, and undo run in pure JavaScript inside Obsidian with no native binaries or desktop-only APIs.

## Payment, account and network

The core features are free. Pro features need a GitHub Sponsors sponsorship of theluckystrike: $5 a month or more, or $15 once. A total payment of $15 meets the payment requirement for Pro without further payment. Sign-in and the checks below still apply. Your notes stay readable and editable with or without Pro.

[One payment turns on Pro in every NoteMods plugin](https://notemods.com/pro/).

GitHub handles the payment. Sponsor at https://notemods.com/pro/go?p=properties-batch-wrangler&s=readme. You need no account for the free features. Pro needs the GitHub account that sponsors.

Until you select "Sign in with GitHub" in the settings, Properties Batch Wrangler makes no network requests. Sign in uses the GitHub device flow. Properties Batch Wrangler sends its public client ID and the scope `read:user` to `https://github.com/login/device/code` and shows you a code. While you enter the code at https://github.com/login/device, it asks `https://github.com/login/oauth/access_token` every few seconds to check the sign-in status. The scope permits profile reads only. GitHub needs this access to show the sponsorship tier. It grants no repository scope and no write access.

After sign in, Properties Batch Wrangler sends one query to `https://api.github.com/graphql`. It checks if the signed-in account sponsors theluckystrike. It asks for the tier and the total payment to theluckystrike. The plugin reuses a successful check for 7 days. Failed checks can retry after 6 hours. Select Refresh to request an earlier check. It sends no note content, file names or other vault data, and it has no telemetry.

After a successful check, Pro can work offline for up to 14 days. Sign out or a negative sponsorship answer turns Pro off. The plugin stores the GitHub token through the secret storage API of Obsidian. It does not put the token in its saved settings or its local sponsorship data. The local storage of this device keeps your GitHub login, the tier and the time of the last check. Sign out clears the token. You can also revoke the access in your GitHub settings, under Applications.

## More tools from the same developer

If you also work in Visual Studio Code, browse [vscode.zovo.one](https://vscode.zovo.one/) for 145 offline VS Code extensions that each do one job.

## Support

Plugin page: [properties-batch-wrangler](https://notemods.com/plugins/properties-batch-wrangler/).

Report a bug or ask for a feature in the issue tracker of this repository. Include your Obsidian version and a minimal sample note.

To build from source:

```
npm ci
npm run build
npm test
```

## License

MIT

## Community

Questions, bugs or plugin ideas? Talk to me and other Obsidian users in [Zovo Chat](https://t.me/+k2MM-BIc7SQ5OWM0) on Telegram. It has a topic for these plugins. You can also open an issue here.
