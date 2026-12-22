# Windows test plan (manual)

Everything in the automated suites ran on Linux against a fake Core and a throwaway MeshCentral. Nothing below has been run on real Windows yet. Work through it top to bottom; record PASS/FAIL and, for any FAIL, attach `console.log` (Help > Open log folder; it holds no passwords or tokens).

Setup: a Windows 10 or 11 test machine for the console (snapshot first) and a second Windows machine, VM or Sandbox running the MeshAgent as the controlled device. Sandbox: set ClipboardRedirection to Disable or the clipboard tests prove nothing. Server: your MeshCentral server (valid certificate, WebSockets must pass any proxy) (valid certificate, WebSockets pass the proxy).

## A. Install (console machine)
| # | Step | Expect |
|---|---|---|
| A1 | Copy the installer, run it (SmartScreen: More info > Run anyway while unsigned) | No UAC prompt; per-user install |
| A2 | Finish the wizard | Start menu and desktop shortcuts; entry in Settings > Apps |
| A3 | Start the app yourself (not from a Connect link) | A small status window "Rivet Console is ready..." and NO sign-in screen (direct mode is off by default) |
| A4 | Help > Open log folder | Opens `%APPDATA%\bg-console\logs`; `console.log` has a "start v0.1.0 ..." line |
| A5 | Admin PowerShell: `New-Item HKLM:\Software\RivetConsole -Force; New-ItemProperty HKLM:\Software\RivetConsole -Name AllowDirectMode -Value 1 -PropertyType DWord -Force`, restart the app | Sign-in screen appears (log: "direct mode ON (machine policy)") |
| A6 | Delete the value, restart | Back to the status window |

## B. Direct mode (until Core's launch flow exists; needs A5)
| # | Step | Expect |
|---|---|---|
| B1 | Sign in with the MeshCentral account | Device list; the controlled device has a green dot |
| B2 | Remote (desktop), someone signed in on the device | Window "<host> Connected  fps:N"; the picture matches the device |
| B3 | Remote with nobody signed in or the screen locked | "Waiting for a desktop on the device..." (not an error, not closed) |
| B4 | Mouse, keyboard, Win key, Ctrl+Alt+Del button | Reach the device |
| B5 | Copy text here, paste on the device; copy there, paste here | Both directions (clipboard text only) |
| B6 | Drag a file from Explorer onto the desktop window | Uploads; lands in `C:\Users\Public\Desktop` on the device; progress shown |
| B7 | Files: both panes, drive roots on the remote side | Drives listed; Send/Receive/rename/delete/new folder work; a 1 GB transfer has a matching SHA-256 |
| B8 | Terminal and PowerShell (admin) | Opens, runs a command, resize works |
| B9 | Responsiveness: open a folder with thousands of files, keep a desktop session open, minimise and restore it | No "Not Responding"; list scrolls; the session resumes |
| B10 | Chat (direct mode only in v1) | A chat page opens in the end user's browser on the device (needs a signed-in user) |

## C. Launch flow (needs Core's redeem/events branch)
| # | Step | Expect |
|---|---|---|
| C1 | Click Connect in Rivet (switch on) with direct mode OFF | The console opens; first launch asks "Allow Rivet at <origin>..." then the Mesh server/domain; no sign-in |
| C2 | Same link again (replay) | "This link has expired or was already used. Launch again from Rivet." |
| C3 | Wait over 60 s, then open the link | Same message |
| C4 | Policy "approve" client | The console shows Core's message; no session |
| C5 | Console older than `min_console_version` | "Update Rivet Console" |
| C6 | Win+R `rivetconsole://connect?v=1&origin=https%3A%2F%2Fexample.com&code=AAAA` | Refused (bad code); nothing sent to example.com |
| C7 | Click Connect with the console not installed | The edition offers the download and "Open in browser instead" |
| C8 | After a session: Core audit view | Issued, Redeemed, session start/end and file events (marked "reported by console (unverified)") with the technician's account |
| C9 | Switch off in Core, click Connect | Behaves exactly as before the console existed |

## D. Update and uninstall
| # | Step | Expect |
|---|---|---|
| D1 | Install a newer build over the old one | Upgrades; approved origins kept |
| D2 | Uninstall in Settings > Apps | Shortcuts and `HKCU\Software\Classes\rivetconsole` removed; `%APPDATA%` kept |

## E. What to measure on Windows (not measurable on Linux)
Idle CPU of the app with a static desktop session open; fps with a busy screen; behaviour with display scaling at 125/150%; first-launch time (antivirus scanning the install folder); drive listing with a disconnected network drive mapped (must not freeze).

## F. rc.2 manual checks (Windows, installed Rivet Console 0.1.0-rc.2)
| # | Step | Expect |
|---|---|---|
| F1 | Open a remote desktop; copy text in a local app; click into the session; press Ctrl+V on the device | Text pastes. Toolbar shows "Clipboard sync: on (sent hh:mm)". |
| F2 | On the device select text, press Ctrl+C; click out of the session window (or just paste locally while still focused) | Local paste gives the device text. Indicator shows "received hh:mm". |
| F3 | Repeat F1 five times with the SAME text | Only the first paste sends (indicator time does not change); no loops, no flicker |
| F4 | Watch the device screen during F1/F2 | Note whether a console window flashes. EXPECTED on a service agent (upstream MeshAgent, `docs/CLIPBOARD.md`). Report how often and how long |
| F5 | Press Ctrl+Shift+V with text in the local clipboard (cursor in Notepad on the device) | Text is typed (line breaks as Enter). Watch for any flash: there should be none |
| F6 | Turn sync off (Ctrl+Alt+Shift+C), paste on device | Old device clipboard pastes; indicator says off. Close and reopen the session: still off |
| F7 | View only on, copy locally, focus the window | Nothing sent; indicator unchanged |
| F8 | Drag one file from Explorer onto the session | Blue drop overlay, then a list with progress and "Saved on the device in C:\Users\Public\Desktop"; file is there |
| F9 | Drag a folder with sub-folders and a few files | Whole tree arrives; Cancel during the transfer stops it; closing the window mid-transfer asks first |
| F10 | Drop a file with the session's file transfer switched off by policy | A red message says file transfer is not enabled |
| F11 | Unplug the network cable for 10 s during a session (or stop the device agent) | "Disconnected: ... Reconnecting in N s (attempt 1 of 3)", then it reconnects by itself; Stop trying works |
| F12 | Ctrl+Alt+Shift+F, again Ctrl+Alt+Shift+F | Fullscreen on and off |
| F13 | Ctrl+Alt+Shift+D | The session ends (asks first if a transfer runs) |
| F14 | Move and resize the session window, close, open the same device again | Same size, position (and maximised state) |
| F15 | Help > Check for updates | "Updates are not set up for this build..." (no feed). No network call |
| F16 | Tab through the toolbar with the keyboard | Visible focus outline on every control; menus announce expanded/collapsed |

## G. Feature-parity manual checks (Windows, Unreleased build)
All unverified on Windows. Automated coverage on Linux: `test/features-unit.js`, `test/desktop-renderer-smoke.js`, `test/renderer-extras-smoke.js`.
| # | Step | Expect |
|---|---|---|
| G1 | Special keys > Alt+Tab with two windows open on the device | The device switches windows (your own computer does not) |
| G2 | Special keys > Windows key, then Win+D, Win+L | Start menu opens; desktop shows; the device locks |
| G3 | Special keys > Ctrl+Shift+Esc | Task Manager opens on the device |
| G4 | Turn View only on; open Special keys | Menu button, Type text and Ctrl+Alt+Del are disabled; "View only" badge shows |
| G5 | Type text: open a Notepad on the device, put the text cursor in it, type a few lines in the box, Type it | Text appears with line breaks as Enter |
| G6 | Screenshot | Save dialog with `Desktop-<device>-<date>.png`; file opens and matches the session; Cancel saves nothing |
| G7 | Zoom: 50%, 200%, back to Scale to fit; close the window and reopen the same device | Canvas follows the choice (scrolls at 200%); the choice, quality preset and mouse options are still set after reopening |
| G8 | Swap mouse buttons on, right-click and left-click on the device | Buttons are swapped; wheel direction flips with Reverse wheel |
| G9 | Device with two monitors | Display selector lists each display with its resolution; All displays works |
| G10 | Details menu during a busy screen | Frame rate, bitrate and received data move; round trip shows in ms (a number after the first 10 s tick at the latest) |
| G11 | Stop the device agent mid-session | After the reconnect tries fail, the overlay shows "Session lasted mm:ss, received ..." |
| G12 | Terminal: A+ twice, close, open again | Font size is remembered; Ctrl+0 resets; Clear empties the window but not the device; Paste types the clipboard |
| G13 | Chat: switch to another window, have the user send a message | Window title shows "(1) ..." until you click back |
| G14 | File manager: click a pane, Ctrl+A, Esc | All rows selected (Send/Receive enabled), then none |

## H. Clipboard smoothness checks (Windows, Unreleased build)
All unverified on Windows. Automated coverage on Linux: `test/clipsync-smooth-unit.js`, `test/clipsync-unit.js`, `test/desktop-renderer-smoke.js`. Use a service-mode MeshAgent device (that is where the flash happens) and a stopwatch or screen recording of the device. Record times.
| # | Step | Expect |
|---|---|---|
| H1 | Copy a sentence in a local app. Click into the session, wait one second, press Ctrl+V in Notepad on the device | Pastes at once (no visible delay); toolbar went syncing then "sent hh:mm" before you pressed Ctrl+V |
| H2 | Copy text A locally, immediately click into the session and press Ctrl+V within half a second | Text A pastes (never the previous text); a short wait is acceptable, at most 2.5 s |
| H3 | Copy five different texts locally in quick succession (a second apart or less), then Ctrl+V | The last one pastes; the device was not hit by five helper starts per second |
| H4 | In Notepad on the device select text, Ctrl+C, then switch to a local app without waiting and paste | The device text pastes locally, even when the device is slow (it may take up to 1.5 s); toolbar "received hh:mm" |
| H5 | Watch the device screen through H1 to H4 | Note every cmd window flash: how many, and when (on a push, on a pull, on the copy retries). Flash count per action is the number this work wants |
| H6 | Copy text X locally; in the session press Ctrl+C on the device with nothing selected (device clipboard unchanged), then paste locally | X still pastes locally (nothing was overwritten) |
| H7 | Press Ctrl+C on the device, and within a second copy text Y in a local app | Y stays your local clipboard |
| H8 | Stop the agent service on the device (or disable the clipboard on the server), copy locally | Toolbar shows "problem: ..." and the status line says why; no repeated problem every 0.4 s. Restore the agent, copy again: the problem clears by itself |
| H9 | Disconnect the network for 20 s and reconnect while focused | After reconnect the first focus (or Ctrl+V) sends your clipboard once; no stuck "syncing" |
| H10 | Click out of the window and copy locally, click back in | The text is sent once after focus (no sends while the window was unfocused) |
| H11 | Sync off (Ctrl+Alt+Shift+C), copy locally, Ctrl+V on the device | Old device text pastes; nothing is sent |
| H12 | View only on, copy locally | Nothing is sent; toolbar unchanged |
| H13 | Right-click > Copy in a device application, then Ctrl+V locally | Not detected by design (see `docs/CLIPBOARD.md` known limits); it arrives when you leave the window. Record whether that is acceptable |

## I. Paste files / image, clean-up and history (Windows, rc.4 build)
All unverified on Windows. Automated coverage on Linux: `test/clipplus-unit.js`, `test/clipplus-electron.js`, `test/clipsync-unit.js`, `test/desktop-renderer-smoke.js`. Details: `docs/CLIPBOARD.md`.
| # | Step | Expect |
|---|---|---|
| I1 | In Explorer copy one file (Ctrl+C). In the session press Ctrl+Alt+Shift+V | The file appears in the transfer list and lands in the destination shown (Public Desktop on Windows); the shortcut is not typed on the device |
| I2 | Copy 3 files and a folder in Explorer, then Clipboard > Paste files or image | All are queued; the folder arrives with its contents. Note whether a multi-file copy works (the `CF_HDROP` check) |
| I3 | Take a screenshot (Win+Shift+S), then Ctrl+Alt+Shift+V | `Rivet-paste-<date>-<time>.png` arrives and opens as the screenshot |
| I4 | Copy text only, then Ctrl+Alt+Shift+V | A message says the clipboard has no file or image; nothing is sent |
| I5 | Copy a file from a network share or OneDrive (online-only) and paste | Either it sends or the message says why; it must not hang the window. Record what happens |
| I6 | With file transfer disabled for the session (Rivet policy), press Ctrl+Alt+Shift+V | The button is hidden, and the shortcut shows the "file transfer is not enabled" message |
| I7 | Paste an image larger than 25 MB (e.g. a big BMP) | A message states the 25 MB limit |
| I8 | Turn on "Plain quotes and dashes", copy text with curly quotes and an em dash from Word, Ctrl+V on the device | The device gets straight quotes and a hyphen. Turn it off: the original characters arrive |
| I9 | Turn on "Join into one line", copy a 3-line text, Ctrl+V and Ctrl+Shift+V | One line in both cases |
| I10 | Set Line endings to CRLF and LF in turn, paste into Notepad (and WordPad) on the device | Lines break correctly each time |
| I11 | Copy 12 different texts, open Clipboard history | The last 10, newest first; duplicates move to the top. Send puts the entry on the device (Ctrl+V pastes it); Copy puts it on this PC |
| I12 | Clear, then close and reopen the session | History is empty after Clear and after reopening. "Keep history" off stays off |
| I13 | Close the window and look for `rivet-paste-*` folders under `%TEMP%` after 30 minutes | None remain |

## J. Session notes and drag-out (Windows, rc.4 build)
Unverified on Windows. Automated coverage on Linux: `test/notes-dragout-unit.js`, `test/desktop-wiring-unit.js` (NOTES), `test/desktop-renderer-smoke.js`, `test/files-ui-main.js` (drag out).

| # | Step | Expect |
|---|---|---|
| J1 | In a remote desktop window open **Notes**, type a few lines, close the window, open the same device again | The text is back, and the button reads "Notes *" |
| J2 | Open a different device | Its notes are separate (empty if new) |
| J3 | In the notes box press Ctrl+Shift+V and type letters | Pastes as plain text in the box; nothing is typed on the device |
| J4 | **Add time**, **Copy**, **Save as file...** | A stamp like `[2026-12-18 14:05]` is added; Copy works; the saved .txt opens in Notepad with normal line breaks |
| J5 | **Clear** | Asks first, then empties the notes |
| J6 | In the file manager select one remote file, **Drag out...**, wait for the chip, drag it to the desktop | The file lands on the desktop intact |
| J7 | Select several files and a folder, Drag out, drag the chip into an open Explorer window | All items arrive, the folder with its contents. Record whether Explorer takes a multi-item drag |
| J8 | Drag the chip into a browser upload page or an email draft | It attaches like a normal file |
| J9 | Select over 1 GB and Drag out | A message points you to Receive |
| J10 | Close the file manager, then look in `%TEMP%` for `rivet-dragout-*` | The folder is gone |

## K. Terminal snippets (Windows, after rc.4)
Automated coverage on Linux: `test/snippets-unit.js`, `test/terminal-electron-main.js`.

| # | Step | Expect |
|---|---|---|
| K1 | Terminal > Snippets, add "Disk" = `Get-PSDrive -PSProvider FileSystem` (PowerShell), **Insert** | The text appears at the prompt, not run; Enter runs it |
| K2 | **Run** on the same snippet | It runs at once |
| K3 | Paste a two-line command into the Command box | It is flattened to one line (the box takes one line); nothing runs until you click |
| K4 | Delete a snippet, close and reopen the Terminal | The deleted one stays gone, the others are still there |
| K5 | Open a Terminal for another device | The same snippets are listed (they are yours, not per device) |

## L. Terminal tabs (Windows, after rc.4)
Automated coverage on Linux: `test/terminal-electron-main.js` (tabs section).

| # | Step | Expect |
|---|---|---|
| L1 | Terminal: click **+**, then run `echo %COMPUTERNAME%` (cmd) in tab 2 and something different in tab 1 | Separate sessions; output never mixes |
| L2 | Choose PowerShell (admin) in the selector while on tab 2 | Only tab 2 restarts as PowerShell; tab 1 is untouched and keeps its history |
| L3 | Run `ping -t localhost` in tab 1, switch to tab 2 | Tab 1 shows a green dot while it prints; the dot clears when you return |
| L4 | Ctrl+Shift+T, Ctrl+PageDown / Ctrl+PageUp, Ctrl+Shift+W | New tab, cycling, closing; focus goes to a remaining tab |
| L5 | Open 8 tabs, try a 9th | A message says at most 8 |
| L6 | Close the last tab | The window closes and the device sessions end (check `query user` / `who` on the device) |
| L7 | Use a snippet's Run while on tab 2 | It runs in tab 2, not tab 1 |

