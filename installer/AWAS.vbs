' AWAS server helper (installed app). The AWAS window itself is AWAS.exe.
'   AWAS.vbs          start the server in the background if needed, then open AWAS in Edge (fallback)
'   AWAS.vbs /server  start the server only (used at Windows start-up)
'   AWAS.vbs /stop    stop the server
' The server is the bundled node\node.exe; data is kept in %ProgramData%\AWAS\data.
Option Explicit

Dim sh, fso, appDir, dataDir, port, url, mode
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)
dataDir = sh.ExpandEnvironmentStrings("%ProgramData%") & "\AWAS\data"
port = "3001"
' Optional overrides (testing, or a second copy on one computer).
If sh.ExpandEnvironmentStrings("%AWAS_DATA_DIR%") <> "%AWAS_DATA_DIR%" Then dataDir = sh.ExpandEnvironmentStrings("%AWAS_DATA_DIR%")
If sh.ExpandEnvironmentStrings("%AWAS_PORT%") <> "%AWAS_PORT%" Then port = sh.ExpandEnvironmentStrings("%AWAS_PORT%")
url ="http://localhost:" & port & "/"
mode = ""
If WScript.Arguments.Count > 0 Then mode = LCase(WScript.Arguments(0))

If mode = "/stop" Then
  StopServer
  WScript.Quit 0
End If

If Not IsUp() Then
  If Not StartServer() Then
    MsgBox "AWAS could not start." & vbCrLf & vbCrLf & _
      "Details are in:" & vbCrLf & dataDir & "\awas-server.log" & vbCrLf & vbCrLf & _
      "If another program uses port " & port & ", close it and try again.", vbCritical, "AWAS"
    WScript.Quit 1
  End If
End If
If mode <> "/server" Then OpenApp

Function IsUp()
  Dim http
  IsUp = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 1500, 1500, 1500, 1500
  http.open "GET", url & "api/health", False
  http.send
  If Err.Number = 0 Then
    If http.status = 200 Then IsUp = True
  End If
  On Error GoTo 0
End Function

Sub MakeFolders(p)
  If Not fso.FolderExists(p) Then
    MakeFolders fso.GetParentFolderName(p)
    fso.CreateFolder p
  End If
End Sub

Function StartServer()
  Dim env, cmd, i
  MakeFolders dataDir
  Set env = sh.Environment("Process")
  env("DATA_DIR") = dataDir
  env("PORT") = port
  sh.CurrentDirectory = appDir
  cmd = "cmd /c """"" & appDir & "\node\node.exe"" --disable-warning=ExperimentalWarning server\index.ts > """ & dataDir & "\awas-server.log"" 2>&1"""
  sh.Run cmd, 0, False
  StartServer = False
  For i = 1 To 60
    WScript.Sleep 500
    If IsUp() Then
      StartServer = True
      Exit For
    End If
  Next
End Function

Sub StopServer()
  Dim wmi, procs, p, exe
  exe = LCase(appDir & "\node\node.exe")
  Set wmi = GetObject("winmgmts:\\.\root\cimv2")
  Set procs = wmi.ExecQuery("SELECT * FROM Win32_Process WHERE Name = 'node.exe'")
  For Each p In procs
    If Not IsNull(p.ExecutablePath) Then
      If LCase(p.ExecutablePath) = exe Then p.Terminate
    End If
  Next
End Sub

' Opens AWAS in its own window (Microsoft Edge app mode); otherwise in the default browser.
Sub OpenApp()
  Dim edge, candidates, c
  candidates = Array( _
    sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe", _
    sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Microsoft\Edge\Application\msedge.exe")
  edge = ""
  For Each c In candidates
    If edge = "" And fso.FileExists(c) Then edge = c
  Next
  If edge <> "" Then
    sh.Run """" & edge & """ --app=" & url, 1, False
  Else
    sh.Run url, 1, False
  End If
End Sub
