; AWAS Windows installer (Inno Setup 6). Built by: npm run installer
; Expects the staged app in ..\release\AWAS (with node\node.exe added) – see scripts/installer.mjs.

#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#define AppName "AWAS"
#define AppLong "AWAS - Govt Married Accommodation Management System"
#define Stage "..\release\AWAS"

[Setup]
AppId={{6F2A1C3E-8B47-4D2E-9A51-3C7D2E5A9B10}
AppName={#AppLong}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=CWE Shillong
DefaultDirName={autopf}\AWAS
DefaultGroupName=AWAS
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\release
OutputBaseFilename=AWAS-Setup-{#AppVersion}
SetupIconFile=..\awas.ico
UninstallDisplayIcon={app}\awas.ico
UninstallDisplayName={#AppLong}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop icon"; GroupDescription: "Shortcuts:"
Name: "autostart"; Description: "Start the AWAS server when Windows starts (needed if other computers use AWAS)"; GroupDescription: "Server:"; Flags: unchecked
Name: "firewall"; Description: "Allow other computers in the office to open AWAS (Windows Firewall, port 3001)"; GroupDescription: "Server:"; Flags: unchecked

[Dirs]
; Data stays when AWAS is uninstalled or updated.
Name: "{commonappdata}\AWAS\data"; Permissions: users-modify; Flags: uninsneveruninstall

[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Excludes: "data\*,README.md,Start-AWAS.bat,Create-Desktop-Shortcut.bat"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Stage}\README.md"; DestDir: "{app}"; DestName: "README.txt"; Flags: ignoreversion
Source: "AWAS.vbs"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\AWAS"; Filename: "{app}\AWAS.exe"; WorkingDir: "{app}"; Comment: "{#AppLong}"
Name: "{group}\Stop AWAS Server"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\AWAS.vbs"" /stop"; WorkingDir: "{app}"; IconFilename: "{app}\awas.ico"
Name: "{group}\AWAS Data Folder"; Filename: "{commonappdata}\AWAS\data"
Name: "{group}\Uninstall AWAS"; Filename: "{uninstallexe}"
Name: "{autodesktop}\AWAS"; Filename: "{app}\AWAS.exe"; WorkingDir: "{app}"; Comment: "{#AppLong}"; Tasks: desktopicon
Name: "{commonstartup}\AWAS Server"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\AWAS.vbs"" /server"; WorkingDir: "{app}"; IconFilename: "{app}\awas.ico"; Tasks: autostart

[Run]
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""AWAS"""; Flags: runhidden; Tasks: firewall
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""AWAS"" dir=in action=allow protocol=TCP localport=3001"; Flags: runhidden; Tasks: firewall
Filename: "{app}\AWAS.exe"; WorkingDir: "{app}"; Description: "Open AWAS now"; Flags: postinstall nowait skipifsilent runasoriginaluser

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/F /IM AWAS.exe"; Flags: runhidden waituntilterminated; RunOnceId: "CloseAWAS"
Filename: "{sys}\wscript.exe"; Parameters: """{app}\AWAS.vbs"" /stop"; Flags: runhidden waituntilterminated; RunOnceId: "StopAWAS"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""AWAS"""; Flags: runhidden; RunOnceId: "DelFirewall"

[UninstallDelete]
Type: filesandordirs; Name: "{app}\node_modules"
Type: filesandordirs; Name: "{app}\dist"
Type: filesandordirs; Name: "{app}\resources"
Type: filesandordirs; Name: "{app}\locales"

[Messages]
FinishedLabel=AWAS is installed.%n%nThe first time it opens, choose "Create Administrator" (new office) or "Restore from Backup" (moving from another computer - all data and the same users come back).%n%nYour data is kept in C:\ProgramData\AWAS\data.

[Code]
// An update must close the AWAS window and stop the running AWAS server first, or their files cannot be replaced.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
  Vbs: String;
begin
  Result := '';
  if FileExists(ExpandConstant('{autopf}\AWAS\AWAS.exe')) then
    Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM AWAS.exe', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Vbs := ExpandConstant('{autopf}\AWAS\AWAS.vbs');
  if FileExists(Vbs) then
    Exec(ExpandConstant('{sys}\wscript.exe'), '"' + Vbs + '" /stop', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;
