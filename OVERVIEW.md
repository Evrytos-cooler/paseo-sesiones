Sessions adds an Explorer panel with a Project → Workspace → Session hierarchy, including empty projects and workspaces. The header shows the current workspace, a New workspace icon for its project, a search icon, and a New session button for the current workspace. Project plus buttons create workspaces; workspace plus buttons create sessions. This project shows every workspace in the current project; All shows all projects. All includes connected hosts and labels projects with their host when needed.

In the active tree, projects have a distinct group surface, folder icon and stronger title, without a type badge. Workspaces use a panel icon and an indented guide rail; their sessions sit one level deeper along that rail. Project, workspace and session titles remain on one line in every layout; overflow uses an ellipsis, and browser hover reveals the full name, including on compact web layouts. Compact layouts keep touch-sized controls. Collapse and drag ordering work as before, including when a project and workspace share a name.

Rename and both creation forms focus the name field when their visible content opens; rename selects the existing name. Provider loading does not defer focus. Subsequent typing, Tab or pointer interaction stops any pending initial-focus attempt, so it does not take focus back.

Both creation forms ask for a name and provider. A new workspace is empty and uses its project's existing root directory. Its provider choice becomes the default for later sessions. A new session stays in the chosen workspace and opens without sending a prompt. Codex uses GPT-6.1 Sol when available; other providers use their available default model. Creation and provider preferences belong to the panel's host, so creation buttons for other hosts are disabled. Open that host's Sessions panel to create there.

Session rows show the name, status color, and status tag. An outlined Empty badge marks ordinary sessions whose host reports no user message has been sent; delegated subagents never receive it. For ordinary sessions, it disappears after the first message. Missing message metadata is not treated as empty. Long names are truncated and show in full on desktop hover. On desktop, right-click for Archive/Delete, or use Shift+F10; Escape and clicking outside close the menu. On mobile, swipe left for actions and right to close them. Session deletion immediately hides the row and offers a non-blocking toast with a five-second undo window before permanent deletion. Repeated deletes merge and restart the window; navigation keeps the pending action. Only one row reveals actions at a time. Opening an archived session restores it before opening its tab.

Search matches project, workspace and session names and temporarily expands matching ancestors. Collapsed groups and workspace provider defaults are saved on the host and shared by authorized clients. The Archive icon in the header opens recently archived sessions in a separate dialog, grouped by project and workspace, within the current project/search scope. The regular tree shows active sessions and current workspaces. Favorites and attention-count badges are no longer displayed.

Opening Sessions adds its panel to every current workspace on the owning host, returning to the original workspace afterward. The panel also detects new workspaces. Panel setup runs separately on each connected client. Lists load every page through a bounded parallel pipeline and merge live directory updates into the same cache.

The panel reads project, workspace, session and provider metadata through existing app connections. Its backend connects to the local daemon using the installed Paseo CLI connection module and credentials. Host settings persist collapsed groups and provider defaults. Creation sends no initial prompt. Archive, restore, and permanent deletion run only when requested; deletion and restoration are limited to the plugin's owning host. Restoration falls back to the installed Paseo CLI if its connection module is unavailable.

Paseo does not report the focused agent tab to plugins, so the highlighted session is the last one opened from Sessions. That selection is shared across Workspace panel instances and connected host installations in the same client. Desktop hover and native mobile gestures still require verification on the intended clients.


Project, workspace and session order is manual. Use the small drag handle on desktop; on mobile, hold the handle briefly and drag vertically. Reordering stays within the same parent and section, preserves existing positions, and is disabled while searching. New sessions appear first; new projects and workspaces append after existing items. Activity, status and name updates do not reorder items. The owning host saves the order for its authorized desktop and mobile clients. Keyboard users can focus a handle and press Alt+Arrow Up/Down; accessibility actions provide the same movement. Saving failures show a retry action. Existing row click, context menus and mobile swipe actions remain available.

Use the Select sessions icon for batch actions. Check individual rows or select all in the current project/search scope; collapsed active groups are included. The archived dialog has its own selection controls for deleting archived sessions. Archive skips already archived sessions. Delete immediately hides the selected sessions and offers a non-blocking five-second undo toast for the batch; it is limited to the owning host. Operations show progress and retain failed selections for retry. Selection mode pauses dragging, context menus, swipe actions and workspace management.

Paseo-created subagents appear as stable, colored icons after their parent session instead of duplicate rows. Overflow shows +N; hover expands on desktop, and tapping +N expands on mobile. Each icon opens that session and shows its name/status on desktop hover. A selected icon has an accent outline; selection mode lets icons participate in batch actions. Descendants are collected under the visible root. Sessions whose parent is absent from the current search, scope or archive view remain accessible as rows. Provider-internal agents remain excluded.

Subagent artwork uses soft, transparent petal and heart clusters. The visible pattern is normalized and centered, with the same 18 px canvas on desktop and mobile. Child buttons sit inside the original full-row parent button; the parent row keeps its original height. Hover/tap opens a plugin-local floating list outside the row layout, without a global modal or backdrop. Inline SVG artwork requires Paseo client and host 0.15.2 or newer.

On Mac desktop, hold Command to reveal numbers for the first nine session rows in the current expanded view. Command+1–9 opens the corresponding session; project/workspace headers and child icons are not numbered. Command+Option+Minus selects This project; Command+Option+Plus selects All. Remove Paseo’s built-in Jump to workspace number binding first. Search, scope and collapse changes renumber the list. Shortcuts pause during creation, management and batch selection. Icons sit immediately after the title text.

Command number hints appear in the existing indent before each session’s drag handle, outside the title layout. This project and All show their Command+Option shortcuts while Command is held; the hint slots keep button widths stable.

## Approval reminders

Sessions listens to pending permission requests from every connected host and shows a small, nonblocking toast at the bottom right of its panel. Open the session from the toast, or use the request’s explicit approval actions. Questions requiring answers open the session instead. Requests are deduplicated across panel instances; resolved requests disappear. Each queued reminder lasts eight visible seconds, pauses while hovered/focused, and never approves automatically. Before submitting, Sessions refreshes the target session to verify that the request and selected action are still current. Failed submissions remain available for retry or opening the session.

This interactive toast stays within the Sessions panel: the public host toast API has no click/action extension. It is hidden while Sessions dialogs are open, and is raised above the deletion Undo toast. The public APIs do not provide background operating-system notifications.

Running subagent artwork uses a gentle 3.2-second opacity pulse (45% to 100%), without changing icon size or the parent row's hit area. Initializing agents pulse too; waiting-for-action, idle, error and archived agents stay static. The system Reduce Motion setting disables the animation.

Completed/inactive subagent artwork (idle/closed or archived) retains its original hues at 45% opacity, matching the faintest point of the running pulse. Resuming restores the normal colored pulse. Pending actions and errors retain their colors, so they remain visible for follow-up. Geometry, icon size and hit areas are unchanged.

Collapsed subagent strips prioritize running/initializing children, keep other unfinished states next, and collapse completed children first. Order stays stable within each priority and updates with live status changes. If the strip only fits one slot, a running icon remains visible with the overflow control overlaid inside that slot; the parent row and hit area do not grow.

## Interaction reliability

Plugin buttons, selection outlines (all four sides) and checkboxes use the theme foreground. Active drag handles and drop indicators use the sidebar-style accent, floating preview and dashed source placeholder. Semantic status colors and subagent artwork remain unchanged.

Approval submission no longer treats the SDK send promise as acceptance: it checks fresh pending-permission snapshots for up to 15 seconds before completing. A request that remains pending keeps its toast with a clear unconfirmed-delivery message and a manual retry; it is never resent automatically. Request comparisons ignore JSON object property ordering while preserving actual content-change checks.

Mobile long-press sorting locks native/manual scrolling as soon as the drag starts, restores it on release, cancellation, list changes and unmount, and still allows controlled edge auto-scroll. Desktop drag, keyboard routing and scroll handling retain their existing behavior.

## Archive descendants

Sessions archive actions immediately hide the selected session and its descendants. On the owning host, a persistent daemon-side queue archives independent descendants concurrently within each depth layer, at most four requests per host across all trees, and archives parents only after their descendants settle successfully. Selecting a parent and its children enqueues one tree job. The directory includes background workspaces and archived intermediates. Host ownership is checked, unrelated sessions are excluded, and duplicate in-flight requests are coalesced. A failed job restores remaining active rows and provides Retry.

Archive actions show a non-blocking undo toast for five seconds, mirroring deletion. Undo cancels the background job and restores members already archived in that window. The recently archived dialog lists archived sessions newest first, without project or workspace headings, starting at the latest 20 and offering Show more.

Transient archive/read failures retry after 1, 2, 4, 8, 16 and then at most 30 seconds, without an attempt limit. Each attempt reads fresh state and skips completed work. On the owning host, closing the app does not stop work while its daemon is running; jobs are persisted before enqueue acknowledgement and resume after plugin/daemon restart on the first Sessions status or enqueue request. Remote-host archives use the compatibility engine and stop if the app closes. Cycles or a missing target fail safely. Archive does not delete TASK files or worktrees.

Use the archive action inside Sessions for this ordering. The public plugin lifecycle only provides an after-archive notification, so the native app's archive action cannot be intercepted before it archives the target. The earlier after-archive cascade has been removed. This feature does not change parent/child restore behavior.

## Sorting save recovery

Collapse preferences respond immediately and save through a shared host operation queue, rebasing on the latest revision instead of discarding rapid clicks or overwriting other groups. Temporary preference and order failures retry automatically with capped backoff; invalid preferences are never reset automatically. Order-save errors keep a pinned notice and touch-sized manual Retry in the list and archive dialog. Pending moves survive panel changes, and retries merge remote groups and serialize reads/writes.
