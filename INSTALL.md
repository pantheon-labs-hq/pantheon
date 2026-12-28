# Installing Pantheon

Pantheon needs no installer and no administrator rights. It runs with Windows' own PowerShell and opens in a window of its own (drawn by Microsoft's WebView2, which comes with Microsoft Edge), or in your web browser where that is missing.

## Install
1. Download two files from the [newest release](https://github.com/pantheon-labs-hq/pantheon/releases/latest), under **Assets**: **Pantheon-<version>.zip** and **Pantheon-<version>.zip.sha256.txt**. The [website](https://pantheon-labs-hq.com/download) leads to the same files.
2. Check the zip is exactly what was published. Open PowerShell in the folder with the files and run:
   ```powershell
   Get-FileHash .\Pantheon-<version>.zip -Algorithm SHA256
   ```
   The long code it prints must match the code in the `.sha256.txt` file. If it doesn't, don't use the zip; download both again.
3. Right-click the zip, choose **Properties**, tick **Unblock** if it's there, then **OK**. (Windows marks downloaded files; unblocking stops it asking about every script.)
4. Right-click the zip, **Extract All…**, and pick a folder you'll keep, for example `Documents\Pantheon`.
5. In that folder, double-click **Start-Pantheon.cmd**. If Windows SmartScreen asks, choose **More info**, then **Run anyway**. If Windows 11 blocks it with no **Run anyway** (its Smart App Control does that to downloaded scripts), delete the folder, do step 3, and extract the zip again.
6. A small window says **Pantheon is starting**, then Pantheon opens in its own window. (Started from this file, a console window can show for about a second first; from the shortcuts Pantheon makes, it doesn't.) The first start downloads the game data, which takes a few seconds.

To stop Pantheon, close its window. (If you switched on "Keep Pantheon running in the background" in Settings, or Pantheon is open in your browser, choose **Quit Pantheon** at its icon near the clock.) Pantheon only listens on your own PC (`127.0.0.1`); nothing on your network can reach it.

## Check your copy
**Settings → About Pantheon → Check Pantheon's files** compares every file with the package's manifest and lists anything missing or changed.

## Update
Pantheon looks for new versions and installs them by itself, outside missions. The first update makes an installed copy in `%LOCALAPPDATA%\Programs\Pantheon`. Your shortcuts then start that one. Once the new version has run for a minute, Pantheon deletes the older version, and also the folder you unpacked: only the files that came with Pantheon and are unchanged, so a file of your own in it stays. If a new version stops with an error in its first minute, the one before starts again by itself. **Settings > Update** installs a version at once when you press **Update to ...**, and has the switch **Install updates by themselves** if you would rather choose yourself.

To update by hand, close Pantheon, then replace the Pantheon folder with the new version's folder (repeat steps 1–4). An older folder that your shortcuts still start is deleted the same way, and the shortcuts then start the new one. Your settings, game data and account snapshots are kept: they live in `%APPDATA%\Pantheon` and `%LOCALAPPDATA%\Pantheon`, not in the Pantheon folder.

## Uninstall
Close Pantheon, then double-click **Uninstall-Pantheon.cmd** in the Pantheon folder (an installed copy has it in `%LOCALAPPDATA%\Programs\Pantheon`). It asks what to keep:
- **1** removes Pantheon and everything it can fetch again, and keeps what is yours: settings, builds, accounts, missions and recordings. Your sign-ins to websites in Iris go.
- **2** removes your own files too. You type DELETE first, because this can't be undone. If you use Mitra's relay, press **Forget me on this relay** (Mitra, You tab) before you uninstall: this removes your keys, and only they can ask the relay to delete what it holds about you.

Either way its shortcuts, the `pantheon://` link and the task that wakes the PC go too. If you unpacked Pantheon yourself, delete its folder afterwards. A copy the updater installed is a separate one; the window names it when it is still there. A data folder that is a link to another place is left alone and named. A pin on the taskbar is yours to unpin, and files you put in a shared folder stay there. `docs/reference/what-pantheon-keeps.md` lists every file.

## If something doesn't work
Look in `docs/troubleshooting.md` or on [the website's help page](https://pantheon-labs-hq.com/help), ask on [Discord](https://pantheon-labs-hq.com/discord), or [report it](https://pantheon-labs-hq.com/report).

## AlecaFrame
If you use AlecaFrame, Pantheon reads its inventory file automatically (read only). Without it, **Inventory** in the sidebar has two more ways: your Warframe sign-in (Mastery Rank, lifetime stats and what you have equipped) or an inventory file. Builds, World and Look up need no account. See `docs/security.md` for exactly what Pantheon reads and sends.

## Tested on
| System | Version | Hardware | What was tried |
|---|---|---|---|
| Windows 10 Home | 22H2 (19045) | Desktop PC | Development copy and an extracted release zip, stand-in tests only (not yet on a friend's PC) |
