@echo off
rem Makes the Music Box server start (with no window) every time you sign in to Windows, by putting a shortcut to
rem "pythonw serve.pyw" in your Startup folder. Run it again after moving this folder.
rem To undo: press Win+R, type shell:startup, and delete "Music Box server".
where pythonw >nul 2>nul
if errorlevel 1 (
  echo Python was not found. Install it from python.org and tick "Add python.exe to PATH", then run this again.
  pause
  exit /b 1
)
powershell -NoProfile -Command "$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Music Box server.lnk'; $s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk); $s.TargetPath = (Get-Command pythonw.exe).Source; $s.Arguments = '\"%~dp0serve.pyw\"'; $s.WorkingDirectory = '%~dp0'; $s.IconLocation = '%~dp0icons\music-box.ico'; $s.Description = 'Music Box local server'; $s.Save(); Write-Host ('Done. Music Box will start at sign-in: ' + $lnk)"
pause
