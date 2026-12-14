Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
strPath = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = strPath

' Si ya había un monitor de Roomy corriendo, lo cerramos automáticamente antes de abrir el nuevo
pidFile = strPath & "\monitor.pid"
If fso.FileExists(pidFile) Then
    On Error Resume Next
    Set ts = fso.OpenTextFile(pidFile, 1)
    oldPid = Trim(ts.ReadAll)
    ts.Close
    If IsNumeric(oldPid) And oldPid <> "" Then
        WshShell.Run "taskkill /PID " & oldPid & " /F", 0, True
    End If
    On Error GoTo 0
End If

nodeExe = "C:\Program Files\nodejs\node.exe"
If Not fso.FileExists(nodeExe) Then
    nodeExe = "node"
End If

scriptJs = strPath & "\monitor.js"
WshShell.Run """" & nodeExe & """ """ & scriptJs & """", 0, False
WshShell.Popup "Monitor Roomy iniciado en segundo plano." & vbCrLf & "Para reiniciarlo tras cambiar MACs, simplemente vuelve a abrir este archivo.", 3, "Roomy Monitor", 64
