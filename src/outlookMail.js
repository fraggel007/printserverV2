const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const MAX_ATTACHMENTS = 20;

const OPEN_DRAFT_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  '$jsonPath = $args[0]',
  '$errorPath = $args[1]',
  'function Test-Transient([string]$message) {',
  "  return $message -match 'Dialogfeld|80010001|8001010A|Call was rejected|abgelehnt|RPC_E_CALL_REJECTED'",
  '}',
  'function Invoke-OutlookStep([scriptblock]$Action) {',
  '  $deadline = (Get-Date).AddSeconds(30)',
  '  while ($true) {',
  '    try { return (& $Action) } catch {',
  '      $message = $_.Exception.Message',
  '      if (-not (Test-Transient $message) -or (Get-Date) -ge $deadline) { throw }',
  '      Start-Sleep -Milliseconds 750',
  '    }',
  '  }',
  '}',
  'function Get-OutlookApp([string]$exePath) {',
  '  if (-not (Get-Process -Name OUTLOOK -ErrorAction SilentlyContinue)) {',
  "    if (-not $exePath -or -not (Test-Path -LiteralPath $exePath)) { throw 'OUTLOOK.EXE nicht gefunden.' }",
  '    Start-Process -FilePath $exePath | Out-Null',
  '  }',
  '  $deadline = (Get-Date).AddSeconds(60)',
  '  $lastError = $null',
  '  while ((Get-Date) -lt $deadline) {',
  '    if (Get-Process -Name OUTLOOK -ErrorAction SilentlyContinue) {',
  '      try { return New-Object -ComObject Outlook.Application } catch { $lastError = $_.Exception.Message }',
  '    }',
  '    Start-Sleep -Seconds 1',
  '  }',
  '  if ($lastError) { throw $lastError }',
  "  throw 'Outlook antwortet nicht. Falls ein Start-Dialog offen ist, diesen bestaetigen und den Aufruf erneut starten.'",
  '}',
  'try {',
  "  if (-not $jsonPath) { throw 'Payload-Pfad fehlt.' }",
  '  $json = [System.IO.File]::ReadAllText($jsonPath, [System.Text.UTF8Encoding]::new($false))',
  '  $payload = $json | ConvertFrom-Json',
  '  $outlook = Get-OutlookApp ([string]$payload.outlookPath)',
  '  $mail = Invoke-OutlookStep { $outlook.CreateItem(0) }',
  '  Invoke-OutlookStep {',
  '    if ($payload.to) { $mail.To = [string]$payload.to }',
  '    if ($payload.cc) { $mail.CC = [string]$payload.cc }',
  '    if ($payload.bcc) { $mail.BCC = [string]$payload.bcc }',
  '    if ($payload.subject) { $mail.Subject = [string]$payload.subject }',
  '    $html = [string]$payload.html',
  '    $body = [string]$payload.body',
  '    if ($html) {',
  '      $mail.BodyFormat = 2',
  '      $mail.HTMLBody = $html',
  '    } elseif ($body) {',
  '      $mail.BodyFormat = 1',
  '      $mail.Body = $body',
  '    }',
  '    if ($mail.Attachments.Count -eq 0) {',
  '      foreach ($file in @($payload.attachmentPaths)) {',
  '        if ($file) { $null = $mail.Attachments.Add([string]$file, 1) }',
  '      }',
  '    }',
  '    $mail.Display() | Out-Null',
  '    $true',
  '  } | Out-Null',
  '} catch {',
  '  $message = $_.Exception.Message',
  '  if ($errorPath) {',
  '    [System.IO.File]::WriteAllText($errorPath, $message, [System.Text.UTF8Encoding]::new($false))',
  '  }',
  '  exit 1',
  '}',
  ''
].join('\r\n');

let mailQueue = Promise.resolve();

function enqueueMail(task) {
  const run = mailQueue.then(task, task);
  mailQueue = run.then(
    () => {},
    () => {}
  );
  return run;
}

function pick(payload, keys) {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(payload, key) && payload[key] != null) {
      return payload[key];
    }
  }
  return undefined;
}

function asText(value) {
  if (value == null) {
    return '';
  }
  return String(value).trim();
}

function splitAddressList(value) {
  const text = String(value || '').trim();
  if (!text) {
    return [];
  }
  if (/[<>"]/.test(text)) {
    return text
      .split(/[;\r\n]+/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return text
    .split(/[;,\r\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function recipients(value) {
  if (value == null) {
    return '';
  }
  const source = Array.isArray(value) ? value : [value];
  return source.flatMap((item) => splitAddressList(item)).join('; ');
}

function sanitizeFilename(name) {
  const cleaned = String(name || 'anhang')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 80);
  return cleaned || 'anhang';
}

function decodeAttachment(item, index) {
  if (!item || typeof item !== 'object') {
    throw new Error(`Anhang ${index + 1} ist ungueltig.`);
  }

  const filename = sanitizeFilename(
    item.filename || item.fileName || item.name || item.dateiname || `anhang-${index + 1}`
  );
  const rawValue = item.contentBase64 || item.base64 || item.content || item.data || item.inhalt;
  if (typeof rawValue !== 'string' || !rawValue.trim()) {
    throw new Error(`Anhang "${filename}" enthaelt keine Daten.`);
  }

  const raw = rawValue.replace(/^data:[^;]+;base64,/i, '').trim();
  const buffer = Buffer.from(raw, 'base64');
  if (!buffer.length) {
    throw new Error(`Anhang "${filename}" ist leer.`);
  }

  return { filename, buffer };
}

function normalizeMailPayload(payload = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('JSON-Objekt erwartet.');
  }

  const to = recipients(pick(payload, ['to', 'an', 'AN', 'To', 'An']));
  const cc = recipients(pick(payload, ['cc', 'CC', 'Cc']));
  const bcc = recipients(pick(payload, ['bcc', 'BCC', 'Bcc']));
  const subject = asText(pick(payload, ['subject', 'betreff', 'Betreff', 'Subject']));
  const body = asText(pick(payload, ['body', 'text', 'bodyText', 'Body', 'Text']));
  const html = asText(pick(payload, ['html', 'htmlBody', 'bodyHtml', 'HTML', 'Html']));
  const attachmentInput = pick(payload, [
    'attachments',
    'anhaenge',
    'Anhaenge',
    'Anhänge',
    'anhänge',
    'dateianhaenge',
    'Dateianhaenge',
    'Dateianhänge',
    'dateianhänge'
  ]);

  let attachments = [];
  if (typeof attachmentInput !== 'undefined' && attachmentInput !== null) {
    if (!Array.isArray(attachmentInput)) {
      throw new Error('Anhaenge muessen eine Liste sein.');
    }
    if (attachmentInput.length > MAX_ATTACHMENTS) {
      throw new Error(`Hoechstens ${MAX_ATTACHMENTS} Anhaenge.`);
    }
    attachments = attachmentInput.map((item, index) => decodeAttachment(item, index));
  }

  if (!to && !cc && !bcc && !subject && !body && !html && attachments.length === 0) {
    throw new Error('E-Mail-Auftrag enthaelt keine Empfaenger, keinen Text und keine Anhaenge.');
  }

  return { to, cc, bcc, subject, body, html, attachments };
}

function compactPowershellError(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const useful = lines.find(
    (line) => !/^(At |In |\+|CategoryInfo|FullyQualifiedErrorId|~)/.test(line)
  );
  const message = useful || lines[0] || 'Outlook-Aufruf fehlgeschlagen.';
  if (/80040154|class not registered|Klasse nicht registriert|nicht registriert/i.test(message)) {
    return 'Outlook ist nicht installiert oder nicht registriert.';
  }
  return message.slice(0, 500);
}

function decodePowershell(buffer) {
  if (!buffer.length) {
    return '';
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.toString('utf16le').replace(/^\uFEFF/, '');
  }
  if (buffer.length >= 4 && buffer[1] === 0 && buffer[3] === 0) {
    return buffer.toString('utf16le');
  }
  return buffer.toString('utf8');
}

function resolvePowershellPath() {
  const root = process.env.SystemRoot || 'C:\\Windows';
  const candidate = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return fs.existsSync(candidate) ? candidate : 'powershell.exe';
}

function runPowershell(scriptPath, jsonPath, errorPath) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      resolvePowershellPath(),
      ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, jsonPath, errorPath],
      { windowsHide: true }
    );

    const stdoutChunks = [];
    const stderrChunks = [];
    let settled = false;
    let timer;
    const finish = (error) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (error) {
        reject(error);
        return;
      }
      resolve();
    };
    timer = setTimeout(() => {
      child.kill();
      finish(new Error('Outlook hat den Entwurf nicht rechtzeitig geoeffnet.'));
    }, 150000);

    child.stdout.on('data', (chunk) => {
      stdoutChunks.push(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderrChunks.push(chunk);
    });
    child.on('error', (error) => {
      finish(error);
    });
    child.on('exit', (code) => {
      if (code === 0) {
        finish();
        return;
      }
      let fileMessage = '';
      try {
        if (errorPath && fs.existsSync(errorPath)) {
          fileMessage = fs.readFileSync(errorPath, 'utf8').trim();
        }
      } catch {
        fileMessage = '';
      }
      const stdout = decodePowershell(Buffer.concat(stdoutChunks)).slice(-4000);
      const stderr = decodePowershell(Buffer.concat(stderrChunks)).slice(-4000);
      finish(
        new Error(
          fileMessage || compactPowershellError(stderr || stdout || `PowerShell beendet mit Code ${code}`)
        )
      );
    });
  });
}

async function removeDir(dir) {
  if (!dir) {
    return;
  }
  await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
}

async function openOutlookDraft(options) {
  return enqueueMail(() => openOutlookDraftNow(options));
}

async function openOutlookDraftNow(options = {}) {
  const outlookPath = options.outlookPath;
  if (!outlookPath || !fs.existsSync(outlookPath)) {
    throw new Error('OUTLOOK.EXE nicht gefunden. Bitte den Pfad in den Einstellungen waehlen.');
  }

  const draft = {
    outlookPath,
    to: options.to || '',
    cc: options.cc || '',
    bcc: options.bcc || '',
    subject: options.subject || '',
    body: options.body || '',
    html: options.html || '',
    attachmentPaths: []
  };

  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'printserver-mail-'));
  try {
    const attachments = Array.isArray(options.attachments) ? options.attachments : [];
    for (let index = 0; index < attachments.length; index += 1) {
      const item = attachments[index];
      const filename = sanitizeFilename(item.filename || `anhang-${index + 1}`);
      const filePath = path.join(dir, `${index + 1}-${filename}`);
      await fs.promises.writeFile(filePath, item.buffer);
      draft.attachmentPaths.push(filePath);
    }

    const jsonPath = path.join(dir, 'payload.json');
    const scriptPath = path.join(dir, 'open-draft.ps1');
    const errorPath = path.join(dir, 'error.txt');
    await fs.promises.writeFile(jsonPath, JSON.stringify(draft), 'utf8');
    await fs.promises.writeFile(scriptPath, OPEN_DRAFT_SCRIPT, 'utf8');
    await runPowershell(scriptPath, jsonPath, errorPath);
  } finally {
    await removeDir(dir);
  }
}

module.exports = {
  normalizeMailPayload,
  openOutlookDraft,
  OPEN_DRAFT_SCRIPT
};
