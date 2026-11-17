@echo off
rem `desktop` FR-09 from any shell: `selo --restart`, `selo --mode build|dev`, sent to the installed app.
rem Started through `start`, detached: it returns at once, whether the app runs or not.
set "EXE=%ProgramFiles%\Selo Ops\selo-ops.exe"
if not exist "%EXE%" (
  echo selo : Selo Ops n'est pas installe ^(%EXE% introuvable^) 1>&2
  exit /b 1
)
start "" "%EXE%" %*
