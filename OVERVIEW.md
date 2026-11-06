Sessions adds a panel to the workspace Explorer listing your Paseo agents. This local version opens All by default and groups active sessions by their top-level project directory, with every workspace expanded initially. Status stays on each session row rather than splitting sessions into status sections. Recently archived sessions stay in a separate collapsed section. Search by session title, directory, workspace name, host, model, or session ID; every search word must match. Search covers the sessions loaded in the selected scope, including recently archived sessions, and temporarily expands matching groups. Clear it to restore saved collapsed groups.

On mobile, swipe a session left to reveal Archive and Delete; swipe right or tap the row to close the controls. Vertical swipes keep scrolling the list. Only one row is revealed at a time. On desktop, right-click a row for an Archive/Delete context menu; Shift+F10 also opens it, and Escape or clicking outside closes it. Delete asks for confirmation and cannot be undone; archived sessions offer Delete only. Long-press and the accessibility action also reveal controls. Deletion is available from the plugin on the owning host; remote-host rows show a disabled Delete control. Archive uses the session's own host. Failed operations show an error and can be retried.

Use New session beside a directory group to enter a session name and open a separate empty session using Codex GPT-6.1 Sol (`codex/gpt-6.1-sol`) in the project root. The top New session button creates within the currently open workspace, including when its list is empty. No prompt is sent automatically. Requests are guarded against repeated taps, and retries reuse a creation key. Favorites are no longer shown or used for ordering; sessions follow recent activity.

Collapsed groups are saved on the host and shared by its authorized clients, including mobile. New directory groups start expanded; archived sessions start collapsed. Preferences survive plugin reloads and daemon restarts. The panel reports loading and save failures and offers Reload preferences after a failure or conflict.

The Needs attention badge counts sessions awaiting permission, reporting an error, or flagged for attention, such as an unreviewed completion. Each session counts once; archived sessions do not count. The top badge covers the selected scope regardless of search; group badges count visible matches. Clicking a row opens the agent's tab. Opening Sessions also adds its Explorer panel to all current workspaces on this host, then returns to the starting workspace. This setup happens separately on each connected client.

A switch at the top shows either the agents of the current workspace or those of every workspace on every host connected to the app, with each agent's project and, when there is more than one host, its host. Open the panel from the Command Center with "Open sessions panel". The interface follows the system language and is available in English and Spanish.

Clicking an archived agent unarchives it first and then opens its tab. Unarchiving reloads the agent's conversation without sending it any message. While it runs the row says "Restoring", and if it fails the reason appears below the row.

## How unarchiving works

The plugin API can't unarchive agents yet, so the plugin's server part uses the Paseo CLI that ships with the daemon, either the npm package or the copy bundled in the desktop app. It loads the CLI's connection module once to talk to the local daemon. If that fails, it runs `paseo agent reload` with the agent's ID as a subprocess. It runs nothing else and never downloads or installs software. No setup is needed.

## Data access

The panel reads the agent list (titles, status, model, project, workspace and timestamps) and the providers' model names through the app's existing connection to each host. The server part connects only to the daemon on the same machine. To do so it reads the daemon's address, its local credential and the CLI's client ID from the Paseo home directory, creating the client ID file if it doesn't exist, exactly as the Paseo CLI does. The plugin uses the host settings API to persist collapsed groups, creates named empty sessions, and archives, restores or permanently deletes sessions when requested. Empty-session creation sends no initial prompt.

## Limitations

- It lists up to 200 agents per host, the most recent ones.
- Paseo doesn't tell plugins which tab is focused, so the highlighted row is the last one opened from the panel.
- Unarchiving is done by the daemon where the plugin is installed, so it may fail for an archived agent on another host.
- If the Paseo CLI can't be found, unarchiving fails with "Paseo CLI not found" and the rest of the panel keeps working.
- The fast path relies on the CLI's internal connection module. If a Paseo update changes it, the plugin falls back to `paseo agent reload`, which takes about 2 seconds instead of about 150 ms.
