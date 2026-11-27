'use strict';

// Servidor WebSocket mínimo para este proyecto: evita instalar paquetes externos.
const crypto = require('node:crypto');
const EventEmitter = require('node:events');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeFrame(data, opcode = 1) {
  const payload = Buffer.isBuffer(data) ? data : Buffer.from(String(data));
  let header;
  if (payload.length < 126) {
    header = Buffer.alloc(2); header[1] = payload.length;
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4); header[1] = 126; header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10); header[1] = 127; header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, payload]);
}

class LocalWebSocket extends EventEmitter {
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  constructor(socket, maxPayload) {
    super();
    this.socket = socket;
    this.maxPayload = maxPayload;
    this.readyState = LocalWebSocket.OPEN;
    this.buffer = Buffer.alloc(0);
    this.fragmented = [];
    this.fragmentOpcode = 0;
    socket.setNoDelay(true);
    socket.on('data', chunk => this.consume(chunk));
    socket.on('error', error => { if (this.listenerCount('error')) this.emit('error', error); });
    socket.on('close', () => this.finish());
    socket.on('end', () => this.finish());
  }

  send(value) {
    if (this.readyState !== LocalWebSocket.OPEN) return;
    this.socket.write(encodeFrame(value, 1));
  }

  close() {
    if (this.readyState !== LocalWebSocket.OPEN) return;
    this.readyState = LocalWebSocket.CLOSING;
    try { this.socket.write(encodeFrame(Buffer.alloc(0), 8), () => this.socket.end()); }
    catch { this.socket.destroy(); }
  }

  finish() {
    if (this.readyState === LocalWebSocket.CLOSED) return;
    this.readyState = LocalWebSocket.CLOSED;
    this.emit('close');
  }

  protocolClose() {
    if (this.readyState === LocalWebSocket.OPEN) {
      this.readyState = LocalWebSocket.CLOSING;
      try { this.socket.write(encodeFrame(Buffer.alloc(0), 8), () => this.socket.end()); }
      catch { this.socket.destroy(); }
    }
  }

  consume(chunk) {
    if (this.readyState === LocalWebSocket.CLOSED) return;
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const first = this.buffer[0];
      const second = this.buffer[1];
      const fin = (first & 0x80) !== 0;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;
      if (!masked) return this.protocolClose(); // Los navegadores deben enmascarar sus tramas.
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2); offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        const bigLength = this.buffer.readBigUInt64BE(2);
        if (bigLength > BigInt(this.maxPayload)) return this.protocolClose();
        length = Number(bigLength); offset = 10;
      }
      if (length > this.maxPayload) return this.protocolClose();
      const maskOffset = offset;
      offset += 4;
      if (this.buffer.length < offset + length) return;
      const mask = this.buffer.subarray(maskOffset, maskOffset + 4);
      const payload = Buffer.from(this.buffer.subarray(offset, offset + length));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      this.buffer = this.buffer.subarray(offset + length);

      if (opcode === 8) { this.protocolClose(); return; }
      if (opcode === 9) { this.socket.write(encodeFrame(payload, 10)); continue; }
      if (opcode === 10) continue;
      if (opcode === 1 || opcode === 2) {
        if (!fin) { this.fragmentOpcode = opcode; this.fragmented = [payload]; continue; }
        this.emit('message', payload);
      } else if (opcode === 0 && this.fragmentOpcode) {
        this.fragmented.push(payload);
        if (fin) {
          const complete = Buffer.concat(this.fragmented);
          const finalOpcode = this.fragmentOpcode;
          this.fragmented = []; this.fragmentOpcode = 0;
          if (complete.length > this.maxPayload) return this.protocolClose();
          if (finalOpcode === 1) this.emit('message', complete);
        }
      } else {
        return this.protocolClose();
      }
    }
  }
}

class LocalWebSocketServer extends EventEmitter {
  static OPEN = LocalWebSocket.OPEN;

  constructor({ server, maxPayload = 8192 }) {
    super();
    this.maxPayload = maxPayload;
    server.on('upgrade', (request, socket) => {
      const key = request.headers['sec-websocket-key'];
      const upgrade = String(request.headers.upgrade || '').toLowerCase();
      if (!key || upgrade !== 'websocket') { socket.destroy(); return; }
      const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
      socket.write([
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '\r\n'
      ].join('\r\n'));
      const client = new LocalWebSocket(socket, this.maxPayload);
      this.emit('connection', client, request);
    });
  }
}

module.exports = { WebSocketServer: LocalWebSocketServer, WebSocket: LocalWebSocket };
