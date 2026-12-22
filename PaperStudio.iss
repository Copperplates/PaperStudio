[Setup]
AppId=PaperStudio.Reader
AppName=PaperStudio
AppVersion=1.1.0
DefaultDirName={localappdata}\Programs\PaperStudio
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
SetupIconFile=assets\PaperStudio.ico
UninstallDisplayIcon={app}\PaperStudio.exe
OutputDir=dist
OutputBaseFilename=PaperStudio-Setup
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
[Files]
Source: "dist\PaperStudio\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion
[Icons]
Name: "{autoprograms}\PaperStudio"; Filename: "{app}\PaperStudio.exe"; AppUserModelID: PaperStudio.Reader
Name: "{autodesktop}\PaperStudio"; Filename: "{app}\PaperStudio.exe"; AppUserModelID: PaperStudio.Reader
[Run]
Filename: "{app}\PaperStudio.exe"; Parameters: "--import-data ""{code:PreviousData}"""; Flags: waituntilterminated; Check: CanMigrate
[Code]
function PreviousData(Param: string): string;
begin
  Result := ExpandFileName(ExpandConstant('{src}\..\..\..\.paper_studio'));
end;
function CanMigrate(): Boolean;
begin
  Result := FileExists(PreviousData('') + '\settings.json') and not DirExists(ExpandConstant('{localappdata}\PaperStudio'));
end;
