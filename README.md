## PrintServerV2

Electron Tray App fuer Windows. Sie nimmt PDF-Dokumente ueber HTTP an und druckt sie mit [PDFtoPrinter](https://www.columbia.edu/~em36/pdftoprinter.html). Ausserdem oeffnet sie auf Wunsch einen Outlook-Entwurf mit Empfaengern, Text und Dateianhaengen.

Version: 2.1.0

### Features

- Tray-Anwendung mit Einstellungsfenster in drei Tabs: **Status**, **Druck** und **Mail**.
- Mehrere Profile (z. B. "A4 Standard" und "Etiketten"), die nur den zugeordneten Drucker und die Etiketten-Dreheinstellung speichern.
- HTTP-Endpunkte `POST /print`, `POST /mail` und `GET /health`, nur auf diesem Rechner erreichbar.
- Druck ueber PDFtoPrinter.exe. Der Pfad kann in der App gesetzt werden.
- Mail oeffnet einen Outlook-Entwurf. Gesendet wird erst in Outlook.
- Aktivitaetsmonitor fuer Druck- und Mail-Auftraege.
- Electron Builder erzeugt einen installierbaren Build.
- Auto-Updater fuer installierte Builds (Generic HTTP-Server).

---

## Projekt aufsetzen

Voraussetzungen: Node.js >= 18 und Outlook (klassisch).

```powershell
git clone <repo-url> PrintServerV2
cd PrintServerV2
npm install
npm run dev
```

Es kann nur eine Instanz laufen. Wenn die installierte App noch im Tray liegt, beendet sich `npm run dev` sofort und holt das alte Fenster nach vorn. Vor dem Entwicklerstart im Tray **Beenden** waehlen, nicht nur das Fenster schliessen.

Zusaetzlich [PDFtoPrinter.exe](https://www.columbia.edu/~em36/pdftoprinter.html) herunterladen (manuell, wegen Captcha) und nach `bin/` oder einen anderen Ordner legen. Den Pfad stellt die App im Tab **Druck** ein. Outlook wird automatisch gesucht; der Pfad zu `OUTLOOK.EXE` steht im Tab **Mail**.

Die Konfiguration liegt im Benutzerprofil (Electron Store). Beim Start erscheint nur das Tray-Icon; ein Klick oeffnet das Fenster.

---

## Konfiguration & Bedienung

1. **Tray oeffnen:** Nach `npm run dev` oder nach der Installation laeuft die App im Tray.
2. **Status:** Aktivitaetsmonitor, HTTP-Port, CORS-Liste und Updates. Port und CORS gelten fuer Druck und Mail. Der Dienst hoert nur auf `localhost`.
3. **Druck:** Profil waehlen oder mit `+` anlegen (Name und Drucker sind Pflicht). Jedes Profil speichert nur den Drucker und die 90°-Drehung. Die Profil-ID fuer REST-Aufrufe steht unter der Auswahl. Drucker und Drehung mit **"Profil speichern"** sichern. Darunter liegt der Pfad zu `PDFtoPrinter.exe`.
4. **Mail:** E-Mail-Programm Outlook und der Pfad zu `OUTLOOK.EXE`. **Aufruf testen** oeffnet einen Entwurf mit Testdaten. Diesen Entwurf nicht senden.
5. **Globale Einstellungen speichern:** Port, CORS, PDFtoPrinter-Pfad und Outlook-Pfad gelten fuer die ganze App. **"Konfiguration speichern"** steht auf jedem Tab und sichert diese Werte. Der HTTP-Server startet nur bei einem Portwechsel neu.
6. **Auto-Update:** Im Tab **Status** auf **Nach Updates suchen** klicken. Die App fragt GitHub (`fraggel007/printserverV2`) und bietet **Update installieren** an, sobald ein Release geladen wurde.

Der Tray-Menuepunkt **HTTP Dienst neu starten** startet den lokalen Server neu.

---

## HTTP-API

### Endpoints

- `POST http://127.0.0.1:<port>/print` oder `http://localhost:<port>/print`
- `POST http://127.0.0.1:<port>/mail` oder `http://localhost:<port>/mail`
- `GET  http://127.0.0.1:<port>/health` oder `http://localhost:<port>/health`

Der Dienst bindet nur `127.0.0.1` und `::1`. Aufrufe von anderen Rechnern oder ueber die LAN-Adresse dieses PCs kommen nicht an. Ein API-Token ist nicht noetig.

`GET /health` liefert `{ "status": "ok" }`.

### `POST /print`

```json
{
  "profileId": "etiketten",
  "pdfBase64": "<BASE64>",
  "documentName": "optional.pdf",
  "copies": 1
}
```

- `profileId` (Pflicht): ID des Profils (`a4-standard`, `etiketten` oder eine eigene ID). Das Profil bestimmt Drucker und Drehung.
- `pdfBase64` (Pflicht): Base64-kodiertes PDF.
- `documentName` (optional): Nur fuer den temporaeren Dateinamen und das Log.
- `copies` (optional): Anzahl von 1 bis 10.

Antwort: `{ "status": "printed" }` oder `{ "error": "<Grund>" }`.

Ein fehlendes oder unbekanntes Profil liefert HTTP 400.

### `POST /mail`

Oeffnet einen Outlook-Entwurf. Die Nachricht wird nicht gesendet.

```json
{
  "to": "a@example.com",
  "cc": "b@example.com",
  "bcc": "c@example.com",
  "subject": "Betreff",
  "body": "Klartext",
  "html": "<p>HTML</p>",
  "attachments": [
    { "filename": "rechnung.pdf", "contentBase64": "<BASE64>" }
  ]
}
```

- `to`, `cc`, `bcc`: eine Adresse, mehrere durch `;` oder `,`, oder ein Array. Deutsche Aliase `an` werden ebenfalls gelesen.
- `subject`: Betreff. Alias `betreff`.
- `body`: Klartext. Ist `html` gesetzt, zeigt Outlook den HTML-Text.
- `html`: optionaler HTML-Body.
- `attachments`: Liste mit `filename` und `contentBase64`. Alias `Anhaenge`. Hoechstens 20 Dateien.

Antwort: `{ "status": "opened" }` oder `{ "error": "<Grund>" }`.

Outlook muss installiert sein. Ist es nicht gestartet, startet die App `OUTLOOK.EXE` und verbindet sich erst, wenn der Prozess da ist. Waehrend Outlook startet oder ein Dialog kurz offen ist (Kennwort, Erinnerung), wird der Entwurf erneut versucht. Bleibt der Dialog offen, schlaegt der Aufruf fehl, bis er geschlossen ist.

---

## Beispiele

### Druck, PowerShell

```powershell
$pdfPath = "C:\temp\demo.pdf"
$pdfBytes = [IO.File]::ReadAllBytes($pdfPath)
$base64 = [Convert]::ToBase64String($pdfBytes)

$payload = @{
  profileId    = "etiketten"
  pdfBase64    = $base64
  documentName = "demo.pdf"
} | ConvertTo-Json

Invoke-RestMethod -Method Post `
  -Uri "http://127.0.0.1:4444/print" `
  -Body $payload `
  -ContentType "application/json"
```

### Mail, PowerShell

```powershell
$payload = @{
  to          = "test@example.com"
  cc          = "cc@example.com"
  bcc         = "bcc@example.com"
  subject     = "PrintServerV2 Test"
  body        = "Klartext aus dem HTTP-Test."
  html        = "<p>Das ist der <b>HTTP-Test</b>.</p>"
  attachments = @(
    @{
      filename      = "hinweis.txt"
      contentBase64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("Anhang aus dem HTTP-Test"))
    }
  )
} | ConvertTo-Json -Depth 5

Invoke-RestMethod -Method Post `
  -Uri "http://127.0.0.1:4444/mail" `
  -Body $payload `
  -ContentType "application/json; charset=utf-8"
```

### CMD / curl

```cmd
certutil -encode C:\temp\demo.pdf C:\temp\demo.b64
set /p DATA=<C:\temp\demo.b64
curl -X POST http://127.0.0.1:4444/print ^
  -H "Content-Type: application/json" ^
  -d "{\"profileId\":\"etiketten\",\"pdfBase64\":\"%DATA%\",\"documentName\":\"demo.pdf\"}"
```

---

## Build & Installation

```powershell
npm run dist
```

Ergebnis:

- Portable: `dist\win-unpacked\PrintServerV2.exe`
- Installer: `dist\PrintServerV2 Setup 2.1.0.exe`

Hinweis: Electron Builder laedt `winCodeSign`, das beim Entpacken symbolische Links anlegt. Windows-Entwicklermodus oder eine Shell mit Adminrechten ist noetig, sonst bricht der Build ab.

### Auto-Update

Der Updater nutzt `electron-updater` und die GitHub-Releases von [fraggel007/printserverV2](https://github.com/fraggel007/printserverV2). Das funktioniert nur in installierten Builds, nicht unter `npm run dev`. Eine Update-URL in der App gibt es nicht.

1. Version in `package.json` erhoehen.
2. Mit einem GitHub-Token veroeffentlichen:

```powershell
$env:GH_TOKEN = "<token mit Recht repo>"
npx electron-builder --win --publish always
```

Das legt ein veroeffentlichtes Release an und haengt mindestens diese Dateien an:

- `PrintServerV2 Setup <version>.exe`
- `PrintServerV2 Setup <version>.exe.blockmap`
- `latest.yml`

`package.json` setzt `releaseType: "release"`, das Release ist also sofort veroeffentlicht. Entwuerfe erkennt der Updater nicht. Die Version im Release muss hoeher sein als die installierte. Danach findet **Nach Updates suchen** das Release, laedt es und **Update installieren** startet neu.

### Als Hintergrunddienst

Electron braucht eine Benutzersitzung.

1. Installer ausfuehren.
2. In der Aufgabenplanung einen Task anlegen, der `PrintServerV2.exe` beim Anmelden startet, oder den Autostart-Ordner nutzen.
3. Der HTTP-Port ist nur lokal erreichbar. Eine Firewall-Freigabe fuer andere Rechner bringt keinen Zugriff.

---

## Projektstruktur

```
printserverV2
|-- assets/                 # Icons
|-- bin/                    # PDFtoPrinter.exe (manuell hinterlegen)
|-- src/
|   |-- main.js             # Electron Main/Tray
|   |-- pdfPrintServer.js   # HTTP-Server, Druck und Mail-Route
|   |-- outlookMail.js      # Outlook-Entwurf
|   |-- outlookLocator.js   # Suche nach OUTLOOK.EXE
|   |-- configStore.js
|   |-- printToolLocator.js
|   |-- preload.js
|   `-- renderer/           # UI (HTML/CSS/JS)
`-- README.md
```

---

## npm Scripts

- `npm run dev` startet die App im Entwicklungsmodus.
- `npm run dist` baut den Installer.

---

## Sicherheit & Betrieb

- PDFs und Mail-Anhaenge liegen nur temporaer auf der Platte und werden nach dem Aufruf entfernt.
- Die maximale Auftragsgroesse liegt bei 25 MB.
- Der Server lauscht nur auf `127.0.0.1` und `::1`. Andere Rechner erreichen den Dienst nicht.
- CORS begrenzt weiterhin nur Browser auf diesem Rechner. Programme auf demselben PC rufen `http://127.0.0.1:<port>` ohne Token auf.

Im Aktivitaetsmonitor sieht man fehlgeschlagene Auftraege und kann sie erneut anstossen.
