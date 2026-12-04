@echo off
rem Puts an "AWAS" shortcut on the desktop that runs Start-AWAS.bat.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'AWAS.lnk'));" ^
  "$s.TargetPath=(Join-Path '%~dp0' 'Start-AWAS.bat'); $s.WorkingDirectory='%~dp0'; $s.Description='AWAS - Govt Married Accommodation Management System';" ^
  "$ico=(Join-Path '%~dp0' 'awas.ico'); if (Test-Path $ico) { $s.IconLocation=$ico }; $s.Save()"
if errorlevel 1 ( echo Could not create the shortcut. ) else ( echo AWAS shortcut created on the desktop. )
pause
