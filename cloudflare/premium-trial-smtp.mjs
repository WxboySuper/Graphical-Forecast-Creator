const encoder = new TextEncoder();

function base64(value) {
  return btoa(Array.from(encoder.encode(value), (byte) => String.fromCharCode(byte)).join(''));
}

function mailbox(address) {
  // Envelope and header values are bare ASCII mailbox addresses.
  if (!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+$/.test(address)) {
    throw new Error('Invalid SMTP mailbox');
  }
  return `<${address}>`;
}

function formatMessage({ from, to, replyTo, subject, body }) {
  if (!/^[ -~]+$/.test(subject)) throw new Error('Invalid SMTP subject');
  const text = body.replace(/\r\n|\r|\n/g, '\r\n');
  const useBase64 = /[^\t\r\n -~]|[^\r\n]{998}/.test(text);
  const content = useBase64 ? base64(text).match(/.{1,76}/g).join('\r\n') : text;
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Reply-To: ${replyTo}`,
    `Subject: ${subject}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@gfcweather.com>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    `Content-Transfer-Encoding: ${useBase64 ? 'base64' : '7bit'}`,
    '',
    content.replace(/^\./gm, '..'),
    '.',
    '',
  ].join('\r\n');
}

export async function sendTrialEmail(message, connectSocket) {
  let socket;
  let timer;
  let step = 'message validation';
  let accepted = false;
  try {
    const from = mailbox(message.from);
    const to = mailbox(message.to);
    const data = formatMessage({ ...message, from, to, replyTo: mailbox(message.replyTo) });

    step = 'connection';
    // Node tests inject a socket without loading the Worker-only module.
    const connect = connectSocket ?? (await import('cloudflare:sockets')).connect;
    socket = connect({ hostname: 'smtp.purelymail.com', port: 465 }, { secureTransport: 'on' });
    socket.closed.catch(() => {});
    timer = setTimeout(() => { socket.close().catch(() => {}); }, 10_000);
    await socket.opened;
    const reader = socket.readable.getReader();
    const writer = socket.writable.getWriter();
    const decoder = new TextDecoder();
    let pending = '';

    async function expect(...codes) {
      let end;
      let continuation;
      do {
        while ((end = pending.indexOf('\r\n')) === -1) {
          const { done, value } = await reader.read();
          if (done) throw new Error('Connection closed before SMTP reply');
          pending += decoder.decode(value, { stream: true });
          if (pending.length > 8192) throw new Error('SMTP reply too long');
        }
        const line = pending.slice(0, end);
        pending = pending.slice(end + 2);
        const match = /^(\d{3})([ -]|$)/.exec(line);
        if (!match) throw new Error('Malformed SMTP reply');
        const code = Number(match[1]);
        if (!codes.includes(code)) throw new Error(`Unexpected SMTP status ${code}`);
        continuation = match[2] === '-';
      } while (continuation);
    }

    async function command(label, line, ...codes) {
      step = label;
      await writer.write(encoder.encode(line));
      await expect(...codes);
    }

    step = 'greeting';
    await expect(220);
    await command('EHLO', 'EHLO gfcweather.com\r\n', 250);
    await command('AUTH LOGIN', 'AUTH LOGIN\r\n', 334);
    await command('AUTH username', `${base64(message.username)}\r\n`, 334);
    await command('AUTH password', `${base64(message.password)}\r\n`, 235);
    await command('MAIL FROM', `MAIL FROM:${from}\r\n`, 250);
    await command('RCPT TO', `RCPT TO:${to}\r\n`, 250, 251);
    await command('DATA', 'DATA\r\n', 354);
    await command('message acceptance', data, 250);
    accepted = true;
    await command('QUIT', 'QUIT\r\n', 221);
  } catch (error) {
    // Exclude server reply text and socket errors from scheduled failure reports.
    const status = /^Unexpected SMTP status \d{3}$/.test(error?.message) ? ` (${error.message})` : '';
    throw Object.assign(new Error(`SMTP failed during ${step}${status}`), { accepted });
  } finally {
    clearTimeout(timer);
    await socket?.close().catch(() => {});
  }
}
