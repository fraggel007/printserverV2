const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');
const { spawn } = require('child_process');
const { PDFDocument, degrees } = require('pdf-lib');
const { normalizeMailPayload, openOutlookDraft } = require('./outlookMail');

const MAX_BODY_SIZE = 25 * 1024 * 1024; // 25MB PDFs
const LOCAL_HOSTS = ['127.0.0.1', '::1'];

class PdfPrintServer {
  constructor({ port, getProfile, getPdfToolPath, getCorsOrigins, onStatus, onActivity, getOutlookPath }) {
    this.port = port;
    this.servers = [];
    this.getProfile = getProfile;
    this.getPdfToolPath = getPdfToolPath;
    this.getCorsOrigins = getCorsOrigins;
    this.onStatus = onStatus;
    this.onActivity = onActivity;
    this.getOutlookPath = getOutlookPath;
  }

  setStatus(status) {
    if (this.onStatus) {
      this.onStatus(status);
    }
  }

  recordActivity(message, level = 'info', meta = {}) {
    if (this.onActivity) {
      this.onActivity({
        timestamp: new Date().toISOString(),
        level,
        message,
        meta
      });
    }
  }

  resolveCorsOrigin(requestOrigin) {
    const allowed = this.getCorsOrigins ? this.getCorsOrigins() : [];
    if (!requestOrigin) {
      return null;
    }

    if (!Array.isArray(allowed) || allowed.length === 0) {
      return null;
    }

    if (allowed.includes('*')) {
      return requestOrigin;
    }

    return allowed.find((origin) => origin && origin.trim() === requestOrigin) || null;
  }

  applyCorsHeaders(req, res) {
    const origin = this.resolveCorsOrigin(req.headers.origin);
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }

    res.setHeader(
      'Access-Control-Allow-Headers',
      req.headers['access-control-request-headers'] || 'Content-Type'
    );
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  }

  createRequestHandler() {
    return (req, res) => {
      this.applyCorsHeaders(req, res);

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === 'GET' && req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
        return;
      }

      if (req.method === 'POST' && req.url === '/print') {
        this.handlePrintRequest(req, res);
        return;
      }

      if (req.method === 'POST' && req.url === '/mail') {
        this.handleMailRequest(req, res);
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
    };
  }

  listenOn(host, handler) {
    return new Promise((resolve, reject) => {
      const server = http.createServer(handler);
      const onError = (error) => {
        server.removeListener('listening', onListening);
        reject(error);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        this.servers.push(server);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(this.port, host);
    });
  }

  async start() {
    if (this.servers.length) {
      await this.stop();
    }

    const handler = this.createRequestHandler();
    const listening = [];
    for (const host of LOCAL_HOSTS) {
      try {
        await this.listenOn(host, handler);
        listening.push(host);
      } catch (error) {
        const optionalIpv6 = host === '::1' && ['EADDRNOTAVAIL', 'EAFNOSUPPORT', 'EINVAL'].includes(error.code);
        if (!optionalIpv6) {
          await this.stop();
          throw error;
        }
      }
    }

    if (!listening.length) {
      throw new Error('HTTP-Server konnte nicht auf localhost starten.');
    }

    this.setStatus(`HTTP listening on localhost:${this.port}`);
    this.recordActivity(`Server bereit auf localhost:${this.port}`, 'info', {
      port: this.port,
      hosts: listening
    });
  }

  async stop() {
    const servers = this.servers.splice(0);
    await Promise.all(
      servers.map(
        (server) =>
          new Promise((resolve) => {
            server.close(() => resolve());
          })
      )
    );
  }

  handlePrintRequest(req, res) {
    const buffers = [];
    let size = 0;
    const clientAddress = req.socket?.remoteAddress || 'unbekannt';

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_SIZE) {
        this.recordActivity(
          `Auftrag abgelehnt: PDF zu gross (Client ${clientAddress})`,
          'error',
          { clientAddress }
        );
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'PDF too large (25MB limit)' }));
        req.socket.destroy();
      } else {
        buffers.push(chunk);
      }
    });

    req.on('end', async () => {
      let profileId;
      try {
        const json = JSON.parse(Buffer.concat(buffers).toString('utf8'));
        const jobName = json?.documentName || 'Unbenannter Auftrag';
        const copies = Number.isInteger(json?.copies) ? json.copies : 1;
        profileId = json?.profileId;
        this.recordActivity(
          `Auftrag gestartet: ${jobName} (${copies}x) von ${clientAddress}`,
          'info',
          { clientAddress, jobName, copies, profileId }
        );
        this.setStatus('Druckauftrag empfangen');
        await this.printPayload(json);
        this.setStatus('Druckauftrag abgeschlossen');
        this.recordActivity(
          `Auftrag fertig: ${jobName} (${copies}x)`,
          'success',
          { clientAddress, jobName, copies, profileId }
        );
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'printed' }));
      } catch (error) {
        console.error('Print request failed', error);
        this.setStatus(`Fehler: ${error.message}`);
        this.recordActivity(`Auftrag fehlgeschlagen: ${error.message}`, 'error', {
          clientAddress,
          profileId
        });
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: error.message || 'Invalid request' }));
      }
    });

    req.on('error', (error) => {
      console.error('HTTP request error', error);
    });
  }

  sanitizeFilename(name = 'document.pdf') {
    return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 60) || 'document.pdf';
  }

  resolveProfile(profileId) {
    const requestedId = typeof profileId === 'string' ? profileId.trim() : '';
    if (!requestedId) {
      const error = new Error('profileId ist erforderlich.');
      error.code = 'PROFILE_REQUIRED';
      throw error;
    }

    if (typeof this.getProfile !== 'function') {
      const error = new Error('Profilverwaltung ist nicht konfiguriert.');
      error.code = 'PROFILE_HANDLER_MISSING';
      throw error;
    }

    const profile = this.getProfile(requestedId);
    if (!profile) {
      const error = new Error(`Profil "${requestedId}" wurde nicht gefunden.`);
      error.code = 'PROFILE_NOT_FOUND';
      throw error;
    }

    const printerName = profile.settings?.printerName || profile.printerName || '';
    const pdfRotation = Boolean(
      typeof profile.settings?.pdfRotation !== 'undefined'
        ? profile.settings.pdfRotation
        : profile.pdfRotation
    );

    return {
      id: profile.id || requestedId,
      name: profile.name || requestedId,
      printerName,
      pdfRotation
    };
  }

  async printPayload(payload) {
    const base64 =
      payload?.pdfBase64 || payload?.base64 || payload?.data || payload?.content;
    if (!base64) {
      throw new Error('pdfBase64 is required.');
    }

    const profile = this.resolveProfile(payload?.profileId);
    const printerName = profile.printerName;
    if (!printerName) {
      throw new Error(`Profil "${profile.id}" hat keinen Drucker konfiguriert.`);
    }

    const copies = Number.isInteger(payload?.copies) ? payload.copies : 1;
    const buffer = Buffer.from(base64, 'base64');
    if (!buffer.length) {
      throw new Error('Provided pdfBase64 is empty.');
    }
    const rotationEnabled = Boolean(profile.pdfRotation);
    const finalBuffer = rotationEnabled ? await this.rotatePdf(buffer) : buffer;

    const tmpName = `${this.sanitizeFilename(payload?.documentName || 'remote')}-${randomUUID()}.pdf`;
    const tmpPath = path.join(os.tmpdir(), tmpName);
    await fs.promises.writeFile(tmpPath, finalBuffer);

    try {
      await this.printWithPdfTool(tmpPath, printerName, copies);
    } finally {
      fs.promises.unlink(tmpPath).catch(() => {});
    }
  }

  async rotatePdf(buffer) {
    const pdfDoc = await PDFDocument.load(buffer);
    pdfDoc.getPages().forEach((page) => {
      const existing = page.getRotation()?.angle || 0;
      page.setRotation(degrees((existing + 270) % 360));
    });
    const result = await pdfDoc.save();
    return Buffer.from(result);
  }

  async printWithPdfTool(filePath, printerName, copies = 1) {
    const pdfToolPath = this.getPdfToolPath();
    if (!pdfToolPath) {
      throw new Error('PDFtoPrinter.exe not found. Download es von der Projektseite und hinterlege den Pfad in den Einstellungen.');
    }

    const normalizedCopies = Math.max(1, Math.min(10, copies));

    const runJob = () =>
      new Promise((resolve, reject) => {
        const args = [filePath, printerName];

        const child = spawn(pdfToolPath, args, {
          windowsHide: true
        });

        child.on('error', (error) => reject(error));
        child.on('exit', (code) => {
          if (code === 0) {
            resolve();
          } else {
            reject(new Error(`PDFtoPrinter exited with code ${code}`));
          }
        });
      });

    for (let i = 0; i < normalizedCopies; i += 1) {
      await runJob();
    }
  }

  handleMailRequest(req, res) {
    const buffers = [];
    let size = 0;
    let rejected = false;
    const clientAddress = req.socket?.remoteAddress || 'unbekannt';

    req.on('data', (chunk) => {
      if (rejected) {
        return;
      }
      size += chunk.length;
      if (size > MAX_BODY_SIZE) {
        rejected = true;
        this.recordActivity(
          `E-Mail abgelehnt: Auftrag zu gross (Client ${clientAddress})`,
          'error',
          { clientAddress }
        );
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'E-Mail too large (25MB limit)' }));
        req.socket.destroy();
        return;
      }
      buffers.push(chunk);
    });

    req.on('end', async () => {
      if (rejected || res.writableEnded) {
        return;
      }

      let subject = '';
      try {
        const json = JSON.parse(Buffer.concat(buffers).toString('utf8'));
        const mail = normalizeMailPayload(json);
        subject = mail.subject;
        this.recordActivity(
          `E-Mail gestartet: ${subject || 'ohne Betreff'} von ${clientAddress}`,
          'info',
          { clientAddress, subject, to: mail.to }
        );
        this.setStatus('E-Mail-Entwurf wird geoeffnet');
        const outlookPath = this.getOutlookPath ? this.getOutlookPath() : '';
        await openOutlookDraft({ outlookPath, ...mail });
        this.setStatus('E-Mail-Entwurf geoeffnet');
        this.recordActivity(
          `E-Mail-Entwurf geoeffnet: ${subject || 'ohne Betreff'}`,
          'success',
          { clientAddress, subject, to: mail.to }
        );
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'opened' }));
      } catch (error) {
        console.error('Mail request failed', error);
        this.setStatus(`Fehler: ${error.message}`);
        this.recordActivity(`E-Mail fehlgeschlagen: ${error.message}`, 'error', {
          clientAddress,
          subject
        });
        if (!res.writableEnded) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: error.message || 'Invalid request' }));
        }
      }
    });

    req.on('error', (error) => {
      console.error('HTTP mail request error', error);
    });
  }
}

module.exports = PdfPrintServer;
