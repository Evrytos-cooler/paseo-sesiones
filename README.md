# Sessions for Paseo

*English · [Español](README.es.md)*

A [Paseo](https://paseo.sh) plugin that adds a **Sessions** panel listing all your agents, sorted by
what they need from you. At a glance you see which agent is waiting for a permission, which one
failed, which one finished and you haven't reviewed yet, and which ones are still working. Click a
row to open its tab, even if the agent was archived.

It works with any agent provider you use in Paseo, and it shows in English or Spanish depending on
your system language.

## What it looks like

Sketch of the panel in English (agent and model names are examples):

```
  [ This workspace ]   All

  ▾ NEEDS ATTENTION  2
  ┃ Fix the API tests                           Permission
  ┃ Permission pending · 3 min ago
  ┃ Review the signup form                      Done
  ┃ Finished, not reviewed · now

  ▾ IN PROGRESS  1
  ┃ Migrate the database                        Working
  ┃ Model X · 1 min ago

  ▾ IDLE  1
  ┃ Document the deployment                     Idle
  ┃ Model Y · 2 h ago

  ▸ RECENTLY ARCHIVED  12
```

## Installation

You need Paseo 0.12 or later (tested on 0.13.0-beta.1).

From GitHub:

```bash
paseo plugin add https://github.com/sPablorc/paseo-sesiones.git
```

From a folder, for example after downloading and unzipping the ZIP:

```bash
paseo plugin add /path/to/paseo-sesiones
```

When you install it, Paseo warns that the plugin's code runs unsandboxed on the daemon's machine. To
update it, `paseo plugin update sesiones`. To remove it, `paseo plugin remove sesiones`.

## Where to find the panel

Open any workspace, open Paseo's Command Center and choose **Open sessions panel**. The panel shows
up in the workspace's Explorer with the title **Sessions**. It can also be placed in the main area of
the workspace.

## How to use it

At the top there is a switch:

- **This workspace** shows only the agents of the workspace where the panel is open.
- **All** shows those of every workspace on every host connected to the app, with the host (if there
  is more than one) and the project of each agent.

In this local version, All is selected by default. Active sessions are grouped by their top-level project directory and each group starts expanded. Groups and sessions are ordered by recent activity. Directories with identical names stay separate by project ID and host. Task workspace names never become group headings. Each row keeps its status badge. Recently archived sessions stay in a separate collapsed section. This workspace shows a flat list for the panel's own workspace.

Clicking a row opens that agent's tab and highlights the row. If the agent was archived, the plugin
unarchives it first, which reloads its conversation without sending it any message, and then opens
the tab. Meanwhile the row says **Restoring**, and if something fails the reason appears below the
row.

If a connected host is down, the bottom of the panel says so.

The language is picked when the app loads: the first of your preferred system languages that is
English or Spanish. If neither is among them, it shows in English.

## What it does and doesn't do

The panel reads session and model information from connected hosts, and saves collapsed-group preferences on its host. On mobile, swipe left for Archive and Delete; on desktop, right-click a session for the same menu. Delete requires confirmation and permanently removes the session. Archived sessions offer Delete only. Deletion is restricted to the host owning the plugin panel; archive targets the session's own host.

New session asks only for the session name, then opens an empty Codex GPT-6.1 Sol (`codex/gpt-6.1-sol`) session in the selected project directory or current workspace. It does not send an initial prompt. Opening an archived session restores it first. Favorites are no longer shown or used for sorting.

## Limitations

- The active list loads only the sessions Paseo reports as active, one page at a time through a small parallel pipeline. Archived sessions are fetched on demand when the recently archived dialog opens, newest first, so a host with thousands of historical closed sessions never slows the main list.
- Paseo doesn't tell the plugin which tab you have focused, so the highlighted row is the last one
  you opened from the panel, not necessarily the one you are looking at.
- Listing doesn't require installing the plugin on every host, because it uses the app's
  connection. Unarchiving, however, is done by the daemon where the plugin is installed, so it may
  fail for an archived agent from another host. In that case the reason shows below the row.
- Paseo's plugin API can't unarchive yet, so the plugin uses the Paseo CLI that comes with the
  daemon: the npm one, or the one bundled inside the desktop app. It doesn't need to be on your
  `PATH`. It reuses the CLI's connection, so each unarchive takes about 150 ms. If that fails, it
  runs `paseo agent reload`, which works the same but takes about 2 s. If it can't find the CLI at
  all, the row says "Paseo CLI not found" and the rest of the panel keeps working.

## Reliability and mobile behavior

Collapse preferences update immediately and save through a serialized, rebasing queue. Temporary load/save failures retry automatically with capped backoff; pending changes are kept. Invalid documents are not reset automatically. Manual-order saves also retry automatically and share one host store. Workspace provider defaults use the same per-key recovery principle: an already-created workspace opens immediately, while its selected provider is saved in the background without recreating the workspace.

Archive hides the selected session tree immediately. On the plugin's owning host, a persistent daemon-side queue archives independent descendants concurrently (at most four requests per host), waits for descendants before their parent, and retries transient failures after fresh state reads. You can keep using the panel or close the app while the daemon works. Pending jobs resume after a plugin/daemon restart on the first Sessions status or enqueue request. Failed jobs restore remaining active rows and offer Retry. Selecting a parent and its children creates one tree job, not one job per selected child. Archive actions show a five-second undo notice per archived session, stacked when several archives happen together; each entry has Undo and a dismiss button, and hover reveals the full stack. Undo cancels that job and restores members already archived in its window.

Remote-host archives retain the in-app compatibility engine: they continue across panel switches, but closing the app stops that fallback. Server-side queues are restricted to the owning host. Archive never deletes TASK files or worktrees.

Delete checks the target's state and sends only one destructive request. After an uncertain response it reads state rather than automatically resending deletion. The five-second Undo window remains. Errors retain the actual cause instead of a generic failure message.

Compact web layouts use mobile controls too. Active and archived trees use bounded virtual lists, with single-line ellipsized titles and touch-sized actions. Hovering a title reveals its full name in desktop and compact web layouts. Recently archived sessions are listed newest first and start at the latest 20. Section toggles match the sidebar's trailing hover/touch chevron. Dragging uses a floating preview and placeholder; native long-press arming gives way to scrolling/swiping before activation. Reduce Motion disables preview entry animation.

Name dialogs focus their input as soon as the visible form is laid out, without waiting for provider loading. Rename selects the current name. A single post-layout focus attempt recovers from sheet keyboard dismissal; typing, Tab or clicking another control cancels it. Deletion confirmations do not acquire name-input focus.

## Development

```bash
npm install
npm run typecheck
paseo plugin add /path/to/paseo-sesiones
paseo plugin reload sesiones   # after every change
paseo plugin logs sesiones
```

Layout:

- `index.client.tsx` registers the panel and the Command Center entry.
- `client/sesiones.tsx` is the panel and `client/textos.ts` holds its English and Spanish texts.
- `index.server.ts` and `server/desarchivar.ts` do the unarchiving on the daemon.
- `shared/desarchivar.ts` defines the call between the panel and the daemon.
