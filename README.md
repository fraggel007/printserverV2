## PrintServerV2

Electron Tray App fuer Windows, die eingehende PDF-Dokumente ueber einen HTTP-Endpunkt annimmt und direkt auf einem konfigurierten Drucker via [PDFtoPrinter](https://www.columbia.edu/~em36/pdftoprinter.html) ausgibt.

### Features

- Tray-Anwendung mit schlankem Einstellungsfenster (Drucker, Port, PDFtoPrinter-Pfad).
- Mehrere Profile (z. B. "A4 Standard" & "Etiketten"), die **nur** den zugeordneten Drucker und die Etiketten-Dreheinstellung speichern.
- HTTP-Endpoint `POST /print` fuer Base64-PDFs plus `GET /health` zum Monitoring.
- Nutzt PDFtoPrinter.exe (leichtes CLI) fuer den Druck - Pfad kann manuell gesetzt werden.
- Electron Builder erzeugt eine installierbare EXE.
- Aktivitaetsmonitor zeigt die letzten Druckauftraege inklusive Erfolg/Fehler.
- Integrierter Auto-Updater fuer installierte Builds (Generic HTTP-Server).

---

## Projekt aufsetzen

Voraussetzungen: Node.js >= 18.

```powershell
git clone <repo-url> PrintServerV2
cd PrintServerV2
npm install
npm run dev
```

Zusatzschritt: Lade [PDFtoPrinter.exe](https://www.columbia.edu/~em36/pdftoprinter.html) herunter (manuelle Aktion wegen Captcha) und lege die Datei in `bin/` oder einen beliebigen Ordner. In der App kannst du den Pfad spaeter einstellen.

Die App legt Konfigurationsdaten im Benutzerprofil per Electron Store ab. Beim Start erscheint nur das Tray-Icon; ein Klick oeffnet das Fenster.

---

## Konfiguration & Bedienung

1. **Tray oeffnen:** Nach `npm run dev` oder nach Installation laeuft die App im Tray.
2. **Profile bearbeiten/anlegen:** Im Abschnitt "Profile & Drucker" waehlen Sie das Profil, dessen Einstellungen Sie aendern moechten (Standard: "A4 Standard" und "Etiketten"). Mit `+` lassen sich beliebig viele weitere Profile anlegen – Name und Drucker sind Pflicht; jedes Profil speichert ausschliesslich den Drucker und die 90°-Drehung. Die Profil-ID fuer REST-Aufrufe steht unter der Auswahl.
3. **Drucker & Drehung speichern:** Waehlen Sie den Drucker, setzen Sie – falls noetig – die Checkbox "PDF vor dem Druck um 90° drehen" und klicken Sie anschliessend auf **"Profil speichern"**. Dadurch werden nur die Profildaten gespeichert.
4. **Globale Einstellungen:** Port, CORS-Liste, Update-URL und PDFtoPrinter-Pfad gelten fuer alle Profile. Aenderungen wirken nach einem Klick auf **"Konfiguration speichern"** (der HTTP-Server wird nur bei Portwechsel neu gestartet).
5. **Aktivitaetsmonitor:** Zeigt laufende und abgeschlossene Jobs inklusive Fehlern.
6. **Auto-Update:** Update-Server-URL eintragen (siehe unten) und ueber "Nach Updates suchen" pruefen. Sobald ein Update geladen wurde, erscheint der Button "Update installieren".

Der Tray-Kontextmenuepunkt "HTTP Dienst neu starten" startet den lokalen Server manuell neu.

---

## HTTP-API

### Endpoints

- `POST http://<host>:<port>/print`
- `GET  http://<host>:<port>/health`

### Request-Body fuer `/print`

```json
{
  "profileId": "etiketten",
  "pdfBase64": "<BASE64>",
  "documentName": "optional.pdf",
  "copies": 1
}
```

- `profileId` (Pflicht): ID des zu verwendenden Profils (z. B. `a4-standard`, `etiketten` oder frei angelegte IDs).
- `pdfBase64` (Pflicht): Base64-kodierte PDF-Daten.
- `documentName` (optional): Nur fuer den temporaren Dateinamen/Log.
- `copies` (optional): Anzahl zwischen 1 und 10.

Antwort: `{ "status": "printed" }` oder `{ "error": "<Grund>" }`.

Health-Check liefert `{ "status": "ok" }`.

> Hinweis: Der HTTP-Client muss immer ein `profileId` mitsenden. Das Profil bestimmt sowohl den zu verwendenden Drucker als auch die 90°-Dreheinstellung (falls aktiviert). Ein fehlendes oder unbekanntes Profil fuehrt zu einem 400-Fehler.

---

## Beispiele

### PowerShell

```powershell
$pdfPath = "C:\temp\demo.pdf"
$pdfBytes = [IO.File]::ReadAllBytes($pdfPath)
$base64 = [Convert]::ToBase64String($pdfBytes)

$payload = @{
  profileId   = "etiketten"
  pdfBase64   = $base64
  documentName = "demo.pdf"
} | ConvertTo-Json

Invoke-RestMethod -Method Post `
  -Uri "http://localhost:4444/print" `
  -Body $payload `
  -ContentType "application/json"
```

### CMD / curl

```cmd
certutil -encode C:\temp\demo.pdf C:\temp\demo.b64
set /p DATA=<C:\temp\demo.b64
curl -X POST http://localhost:4444/print ^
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
- Installer: `dist\PrintServerV2 Setup 0.1.0.exe`

Hinweis: Electron Builder laedt `winCodeSign`, das beim Entpacken symbolische Links anlegt. Stellen Sie sicher, dass der Windows-Entwicklermodus aktiv ist oder die Shell mit Adminrechten laeuft, sonst bricht der Build ab.

### Auto-Update einrichten

Der integrierte Updater basiert auf `electron-updater` und funktioniert nur in installierten/portablen Builds (nicht in `npm run dev`). Voraussetzungen:

1. Fuehren Sie `npm run dist` aus. Im Ordner `dist` entstehen mindestens:
   - `PrintServerV2 Setup 0.1.0.exe`
   - `PrintServerV2 Setup 0.1.0.exe.blockmap`
   - `latest.yml`
2. Laden Sie **alle** Dateien aus `dist` (mindestens `latest.yml` + Installer-EXE) auf einen HTTP-Server hoch. Dieser Server muss die Dateien unveraendert und ohne Authentifizierung ausliefern (z. B. `https://example.com/printserver/`).
3. Tragen Sie diese Basis-URL im Feld "Update Server URL" ein (z. B. `https://example.com/printserver/`).
4. Klicken Sie auf "Speichern" und anschliessend auf "Nach Updates suchen".

Sobald `latest.yml` eine hoehere Version als die installierte enthaelt, wird das Update automatisch heruntergeladen. Nach Abschluss erscheint der Button "Update installieren" und fuehrt nach Bestaetigung einen Neustart mit Installation durch.

> Hinweis: Im `package.json` ist ein Platzhalter (`https://example.com/updates/`) fuer den `generic`-Publisher hinterlegt, damit `latest.yml` erzeugt wird. Dieser Wert muss nicht real existieren; wichtig ist nur die URL, die in der Anwendung gespeichert wird (siehe Schritt 3).

> Damit neue Versionen erkannt werden, muss fuer jede Veroeffentlichung eine neue `latest.yml` plus Installer auf den gleichen Server geladen werden. Die Dateinamen werden von `electron-builder` vergeben.

### Als Hintergrunddienst

Electron-Anwendungen benoetigen eine Benutzersitzung. Fuer den Dauerbetrieb:

1. Installer ausfuehren.
2. In der Aufgabenplanung einen Task anlegen, der `PrintServerV2.exe` beim Systemstart mit hoechsten Privilegien startet (oder Autostart-Ordner nutzen).
3. Firewall-Regeln fuer den HTTP-Port setzen, falls Netzwerkzugriff erwuenscht ist.

---

## Projektstruktur

```
printserverV2
|-- assets/              # Icons
|-- bin/                 # PDFtoPrinter.exe (manuell hinterlegen)
|-- src/
|   |-- main.js           # Electron Main/Tray
|   |-- pdfPrintServer.js # HTTP-Server + Druck-Workflow
|   |-- configStore.js
|   |-- preload.js
|   `-- renderer/         # UI (HTML/CSS/JS)
`-- README.md
```

---

## npm Scripts

- `npm run dev` - Startet die App im Entwicklungsmodus.
- `npm run dist` - Baut Installer + portable Version.

---

## Sicherheit & Betrieb

- PDFs werden nur temporaer abgelegt und nach dem Druck entfernt.
- maximale Auftragsgroesse liegt bei 25 MB.
- Der Server lauscht standardmaessig auf `0.0.0.0:<port>`. Verwenden Sie Firewalls/VPN, wenn der Port nicht oeffentlich erreichbar sein soll.

Mit dem Aktivitaetsmonitor lassen sich erfolglose Auftraege schnell erkennen und ggf. erneut anstoessen.
