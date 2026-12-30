' Panelni brauzerda ochadi. Port .env dagi WEB_PORT dan olinadi (bo'lmasa 8090).
' Tizim endi ishga tushayotgan bo'lsa, 30 soniyagacha kutadi.
'   wscript panel.vbs            bosh sahifa
'   wscript panel.vbs ornatish   o'rnatish ustasi (sozlangan bo'lsa panel o'zi bosh sahifaga o'tkazadi)
Option Explicit
Dim fso, sh, root, port, path, f, line, url, http, i, ok
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
port = "8090"
If fso.FileExists(root & "\port.txt") Then
  ' Setup.exe bilan o'rnatilganda .env faqat administratorga ochiq, port shu faylda.
  Set f = fso.OpenTextFile(root & "\port.txt", 1)
  If Not f.AtEndOfStream Then port = Trim(f.ReadLine)
  f.Close
ElseIf fso.FileExists(root & "\.env") Then
  Set f = fso.OpenTextFile(root & "\.env", 1)
  Do Until f.AtEndOfStream
    line = Trim(f.ReadLine)
    If UCase(Left(line, 9)) = "WEB_PORT=" Then port = Trim(Mid(line, 10))
  Loop
  f.Close
End If
path = ""
If WScript.Arguments.Count > 0 Then path = WScript.Arguments(0)
url = "http://localhost:" & port & "/"

ok = False
For i = 1 To 30
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 1000, 1000, 1000, 1000
  http.open "GET", url & "health", False
  http.send
  If Err.Number = 0 And http.status = 200 Then ok = True
  On Error GoTo 0
  If ok Then Exit For
  WScript.Sleep 1000
Next
If Not ok Then
  MsgBox "Face ID nazorati javob bermayapti (" & url & ")." & vbCrLf & _
    "Soat yonidagi belgidan ""Qayta ishga tushirish"" ni bosing yoki jurnalga qarang: " & root & "\logs\faceid.log", 48, "Face ID nazorati"
  WScript.Quit 1
End If
sh.Run url & path, 1, False
