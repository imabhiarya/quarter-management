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
url = "http://127.0.0.1:" & port & "/"
mode = ""
If WScript.Arguments.Count > 0 Then mode = LCase(WScript.Arguments(0))

If mode = "/stop" Then
  StopServer
  WScript.Quit 0
End If

Dim problem, state, i
problem = ""
state = Probe()
If state = "other" Then
  ' A server that is still starting (AWAS.exe opened at the same moment) gets a little time first.
  For i = 1 To 20
    WScript.Sleep 1000
    state = Probe()
    If state <> "other" Then Exit For
  Next
  If state = "other" Then problem = "Another program is using port " & port & ", which AWAS needs." & vbCrLf & _
    "Close that program (or restart the computer) and open AWAS again."
End If
If state = "none" Then problem = StartServer()
If problem <> "" Then
  MsgBox "AWAS could not start." & vbCrLf & vbCrLf & problem & vbCrLf & vbCrLf & _
    "--- Last lines of " & dataDir & "\awas-server.log ---" & vbCrLf & LogTail(16) & vbCrLf & vbCrLf & _
    "Please send a photo of this message (or the log file above) to your AWAS support contact.", vbCritical, "AWAS"
  WScript.Quit 1
End If
If mode <> "/server" Then OpenApp


' "awas" = the AWAS server answers; "other" = something else holds the port; "none" = nothing listens.
Function Probe()
  Dim http
  Probe = "none"
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 2000, 2000, 2000, 2000
  http.open "GET", url & "api/health", False
  http.send
  If Err.Number = 0 Then
    If http.status = 200 And InStr(http.responseText, """ok""") > 0 Then Probe = "awas" Else Probe = "other"
  ElseIf Err.Number = &H80072EE2 Then
    Probe = "other" ' connected but no answer (timeout)
  End If
  On Error GoTo 0
End Function

Function IsUp()
  IsUp = (Probe() = "awas")
End Function

Function LogTail(n)
  Dim f, lines, text, k, start
  LogTail = "(the log is empty)"
  On Error Resume Next
  Set f = fso.OpenTextFile(dataDir & "\awas-server.log", 1)
  If Err.Number <> 0 Then
    LogTail = "(could not read the log: " & Err.Description & ")"
    Exit Function
  End If
  text = f.ReadAll
  f.Close
  On Error GoTo 0
  text = Trim(Replace(text, vbCr, ""))
  If text = "" Then Exit Function
  lines = Split(text, vbLf)
  start = UBound(lines) - n + 1
  If start < 0 Then start = 0
  LogTail = ""
  For k = start To UBound(lines)
    LogTail = LogTail & lines(k) & vbCrLf
  Next
End Function

Function ServerRunning()
  Dim wmi, procs, p, exe
  ServerRunning = False
  exe = LCase(appDir & "\node\node.exe")
  Set wmi = GetObject("winmgmts:\\.\root\cimv2")
  Set procs = wmi.ExecQuery("SELECT * FROM Win32_Process WHERE Name = 'node.exe'")
  For Each p In procs
    If Not IsNull(p.ExecutablePath) Then
      If LCase(p.ExecutablePath) = exe Then ServerRunning = True
    End If
  Next
End Function

Sub MakeFolders(p)
  If Not fso.FolderExists(p) Then
    MakeFolders fso.GetParentFolderName(p)
    fso.CreateFolder p
  End If
End Sub

' Starts the server and waits up to 120 s (a first start can be slow while antivirus scans the files).
' Returns "" when it is up, otherwise the reason it is not.
Function StartServer()
  Dim env, cmd, i, nodeExe
  StartServer = ""
  nodeExe = appDir & "\node\node.exe"
  If Not fso.FileExists(nodeExe) Then
    StartServer = "A program file is missing:" & vbCrLf & nodeExe & vbCrLf & _
      "It may have been removed by antivirus software. Reinstall AWAS."
    Exit Function
  End If
  On Error Resume Next
  MakeFolders dataDir
  If Err.Number <> 0 Then
    StartServer = "AWAS cannot write to its data folder:" & vbCrLf & dataDir & vbCrLf & Err.Description
    Exit Function
  End If
  On Error GoTo 0
  Set env = sh.Environment("Process")
  env("DATA_DIR") = dataDir
  env("PORT") = port
  sh.CurrentDirectory = appDir
  cmd = "cmd /c """"" & nodeExe & """ --disable-warning=ExperimentalWarning server\index.ts > """ & dataDir & "\awas-server.log"" 2>&1"""
  sh.Run cmd, 0, False
  For i = 1 To 240
    WScript.Sleep 500
    If IsUp() Then Exit Function
    ' The server stopped by itself: no need to wait the full two minutes.
    If i >= 4 And i Mod 2 = 0 Then
      If Not ServerRunning() Then
        If IsUp() Then Exit Function ' another copy started it meanwhile
        StartServer = "The AWAS server stopped while starting."
        Exit Function
      End If
    End If
  Next
  StartServer = "The AWAS server did not answer within 120 seconds."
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
