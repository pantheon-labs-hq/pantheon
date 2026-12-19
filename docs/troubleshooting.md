# Troubleshooting

| Problem | Fix |
|---|---|
| The page says "Helper not connected" | The console window was closed. Start Pantheon again with **Start-Pantheon.cmd**. |
| Pantheon opens in the browser, not in its own window | Open **Settings > Window**: it says why. Usually Microsoft's WebView2 runtime is missing (it comes with Microsoft Edge: install or update Edge), or the two files in Pantheon's `helper\webview2` folder are gone (download Pantheon again). |
| Pantheon stops when I close its window | That is the default. To keep it running in the background, switch on **Keep Pantheon running in the background when the window is closed** in **Settings > Window**. |
| "Port in use" in the console | Another program uses port 47811. Close it, or set `PANTHEON_PORT` to another number before starting. |
| Muninn says AlecaFrame's file or the game's log "isn't on this PC yet" | Settings > Data and sites > **Game files** says where Pantheon looks and what to do. Start AlecaFrame once and let it sync with the game (it saves your inventory then), or start the game once (it writes its log when it starts). Pantheon must run as the same Windows user as the game and AlecaFrame. If your files are somewhere else, use **Choose file** or paste the path; **Let Pantheon find it** goes back to looking by itself. |
| Game build shows "unknown" | Pantheon couldn't reach the world state. Check your internet connection; it retries on the next refresh. |
| Mímir says "Some files failed" | The download was refused by Pantheon's checks or the connection dropped. The previous data stays in use. Press **Update game data now** to try again; details are in `%LOCALAPPDATA%\Pantheon\logs\requests.jsonl`. |
