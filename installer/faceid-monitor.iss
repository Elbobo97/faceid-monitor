; Face ID nazorati: Windows o'rnatuvchisi (Inno Setup 6).
; To'g'ridan-to'g'ri emas, shu buyruq bilan yig'iladi:   npm run setup-exe
; U avval internetsiz paketni (dist\faceid-monitor-<versiya>-windows) yasaydi, keyin ISCC ni shu o'zgaruvchilar bilan chaqiradi.

#ifndef AppVer
  #define AppVer "0.0.0"
#endif
#ifndef Src
  #error "Src berilmagan: npm run setup-exe bilan yig'ing"
#endif
#ifndef OutDir
  #define OutDir "..\dist"
#endif

[Setup]
AppId={{8C1F2D4A-5B6E-4F70-9A1B-0FACE1D00001}
AppName=Face ID nazorati
AppVersion={#AppVer}
AppVerName=Face ID nazorati {#AppVer}
AppPublisher=Face ID nazorati
VersionInfoVersion={#AppVer}
VersionInfoDescription=Face ID nazorati o'rnatuvchisi
DefaultDirName=C:\FaceID
UsePreviousAppDir=yes
DirExistsWarning=no
DisableProgramGroupPage=yes
DefaultGroupName=Face ID nazorati
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir={#OutDir}
OutputBaseFilename=FaceID-Monitor-Setup-{#AppVer}
SetupIconFile=faceid.ico
UninstallDisplayIcon={app}\windows\faceid.ico
UninstallDisplayName=Face ID nazorati
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=no
ShowLanguageDialog=yes

[Languages]
Name: "uz"; MessagesFile: "compiler:Default.isl,uz.isl"
Name: "ru"; MessagesFile: "compiler:Languages\Russian.isl"

[CustomMessages]
uz.TaskDesktop=Ish stolida "Face ID nazorati" yorlig'i
uz.TaskTray=Soat yonida holat belgisi (yashil, sariq yoki qizil)
uz.TaskLan=Panelni ichki tarmoqdagi boshqa kompyuterlardan ham ochish (firewall'da port ochiladi)
uz.GroupExtra=Qo'shimcha:
uz.OpenPanel=Panelni ochish (birinchi marta: o'rnatish ustasi)
uz.StatusInit=Sozlamalar fayli tayyorlanmoqda...
uz.StatusService=Fon xizmati yoqilmoqda...
uz.StatusProtect=Baza himoyalanmoqda...
uz.IconTray=Holat belgisi
uz.IconGuide=Qo'llanma
uz.IconRestart=Qayta ishga tushirish
uz.IconReset=Parolni tiklash
uz.AskDeleteData=Baza, sozlamalar va zaxira nusxalar ham o'chirilsinmi?%n%n"Yo'q" ni bossangiz, ular %1 papkasida qoladi va keyin qayta o'rnatilganda shu ma'lumotlar bilan davom etadi.
ru.TaskDesktop=Ярлык "Face ID nazorati" на рабочем столе
ru.TaskTray=Значок состояния у часов (зелёный, жёлтый или красный)
ru.TaskLan=Открывать панель с других компьютеров локальной сети (порт в брандмауэре)
ru.GroupExtra=Дополнительно:
ru.OpenPanel=Открыть панель (в первый раз: мастер настройки)
ru.StatusInit=Подготовка файла настроек...
ru.StatusService=Включение фоновой службы...
ru.StatusProtect=Защита базы...
ru.IconTray=Значок состояния
ru.IconGuide=Руководство
ru.IconRestart=Перезапуск
ru.IconReset=Сброс пароля
ru.AskDeleteData=Удалить также базу, настройки и резервные копии?%n%nЕсли нажать "Нет", они останутся в папке %1 и будут использованы при повторной установке.

[Tasks]
Name: "desktopicon"; Description: "{cm:TaskDesktop}"; GroupDescription: "{cm:GroupExtra}"
Name: "tray"; Description: "{cm:TaskTray}"; GroupDescription: "{cm:GroupExtra}"
Name: "lan"; Description: "{cm:TaskLan}"; GroupDescription: "{cm:GroupExtra}"; Flags: unchecked

[InstallDelete]
; Yangilashda eski dastur fayllari to'liq almashtiriladi. .env, data, logs, secret.key tegilmaydi.
Type: filesandordirs; Name: "{app}\src"
Type: filesandordirs; Name: "{app}\sql"
Type: filesandordirs; Name: "{app}\docs"
Type: filesandordirs; Name: "{app}\windows"
Type: filesandordirs; Name: "{app}\node"
Type: filesandordirs; Name: "{app}\node_modules"
; ORNATISH.bat yaratgan eski yorliq (yangisi .lnk).
Type: files; Name: "{autodesktop}\Face ID nazorati.url"
Type: files; Name: "{userdesktop}\Face ID nazorati.url"

[Files]
Source: "{#Src}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "faceid.ico"; DestDir: "{app}\windows"; Flags: ignoreversion
Source: "tayyorlash.ps1"; Flags: dontcopy

[Icons]
Name: "{autoprograms}\Face ID nazorati\Face ID nazorati"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\windows\panel.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\windows\faceid.ico"
Name: "{autoprograms}\Face ID nazorati\{cm:IconTray}"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\windows\tray.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\windows\faceid.ico"
Name: "{autoprograms}\Face ID nazorati\{cm:IconRestart}"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\windows\xizmat.ps1"" -Action restart"; WorkingDir: "{app}"; IconFilename: "{app}\windows\faceid.ico"
Name: "{autoprograms}\Face ID nazorati\{cm:IconGuide}"; Filename: "{app}\QOLLANMA.html"
Name: "{autoprograms}\Face ID nazorati\{cm:IconReset}"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\windows\parol-tiklash.ps1"""; WorkingDir: "{app}"; IconFilename: "{app}\windows\faceid.ico"
Name: "{autodesktop}\Face ID nazorati"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\windows\panel.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\windows\faceid.ico"; Tasks: desktopicon

[Registry]
; Soat yonidagi belgi har bir foydalanuvchi Windows'ga kirganda ochiladi.
Root: HKLM; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "FaceIdMonitorTray"; ValueData: """{sys}\wscript.exe"" ""{app}\windows\tray.vbs"""; Flags: uninsdeletevalue; Tasks: tray

[Run]
Filename: "{app}\node\node.exe"; Parameters: "--import tsx src\init.ts"; WorkingDir: "{app}"; Flags: runhidden; StatusMsg: "{cm:StatusInit}"
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\windows\himoya.ps1"""; Flags: runhidden; StatusMsg: "{cm:StatusProtect}"
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\windows\avtostart.ps1"" -Quiet"; Flags: runhidden; StatusMsg: "{cm:StatusService}"; Tasks: not lan
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\windows\avtostart.ps1"" -Quiet -Lan"; Flags: runhidden; StatusMsg: "{cm:StatusService}"; Tasks: lan
Filename: "{sys}\wscript.exe"; Parameters: """{app}\windows\tray.vbs"""; Flags: nowait runasoriginaluser; Tasks: tray
Filename: "{sys}\wscript.exe"; Parameters: """{app}\windows\panel.vbs"" ornatish"; Description: "{cm:OpenPanel}"; Flags: postinstall nowait runasoriginaluser skipifsilent

[UninstallRun]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\windows\xizmat.ps1"" -Action stop -Tray"; Flags: runhidden; RunOnceId: "StopAll"
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\windows\avtostart.ps1"" -Remove"; Flags: runhidden; RunOnceId: "RemoveTask"

[UninstallDelete]
Type: files; Name: "{app}\port.txt"
Type: files; Name: "{app}\VERSIYA.txt"

[Code]
// Yangilash: fayllar ko'chirilishidan oldin xizmat to'xtatiladi va bazaning nusxasi olinadi.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
  Dir: String;
begin
  Result := '';
  Dir := WizardDirValue;
  if FileExists(AddBackslash(Dir) + '.env') or FileExists(AddBackslash(Dir) + 'data\faceid.db') then
  begin
    ExtractTemporaryFile('tayyorlash.ps1');
    Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
      '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{tmp}\tayyorlash.ps1') + '" -Root "' + RemoveBackslash(Dir) + '"',
      '', SW_HIDE, ewWaitUntilTerminated, Code);
  end;
end;

// O'chirishda ma'lumotlar faqat so'rab o'chiriladi (odatiy javob: yo'q).
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  App: String;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    App := ExpandConstant('{app}');
    if (not UninstallSilent) and DirExists(App + '\data') and
       (MsgBox(FmtMessage(CustomMessage('AskDeleteData'), [App]), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES) then
    begin
      DelTree(App + '\data', True, True, True);
      DelTree(App + '\logs', True, True, True);
      DeleteFile(App + '\.env');
      DeleteFile(App + '\secret.key');
      DeleteFile(App + '\devices.json');
      RemoveDir(App);
    end;
  end;
end;
