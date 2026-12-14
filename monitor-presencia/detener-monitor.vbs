Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
strPath = fso.GetParentFolderName(WScript.ScriptFullName)
pidFile = strPath & "\monitor.pid"

If fso.FileExists(pidFile) Then
    On Error Resume Next
    Set ts = fso.OpenTextFile(pidFile, 1)
    oldPid = Trim(ts.ReadAll)
    ts.Close
    If IsNumeric(oldPid) And oldPid <> "" Then
        WshShell.Run "taskkill /PID " & oldPid & " /F", 0, True
        fso.DeleteFile pidFile, True
        WshShell.Popup "Monitor Roomy detenido (PID " & oldPid & ").", 3, "Roomy Monitor", 64
    Else
        WshShell.Popup "No había ningún monitor de Roomy activo.", 3, "Roomy Monitor", 48
    End If
    On Error GoTo 0
Else
    WshShell.Popup "No se encontró ningún monitor de Roomy en ejecución.", 3, "Roomy Monitor", 48
End If
