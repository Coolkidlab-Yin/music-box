@echo off
rem Starts the Music Box server with no window, then opens the page as its own Chrome app window.
rem serve.pyw refuses to start twice, so running this again only opens the window.
rem The profile is pinned because playlists and the API key live in that profile's storage.
start "" pythonw "%~dp0serve.pyw"
timeout /t 1 /nobreak >nul
start "" chrome --profile-directory=Default --app=http://localhost:8765
