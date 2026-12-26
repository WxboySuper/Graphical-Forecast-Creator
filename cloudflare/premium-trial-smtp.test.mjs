import test from 'node:test';
import assert from 'node:assert/strict';
import { sendTrialEmail } from './premium-trial-smtp.mjs';

const message = {
  username: 'sender@example.com',
  password: 'test-only-password',
  from: 'sender@example.com',
  to: 'person@example.com',
  replyTo: 'contact@gfcweather.com',
  subject: 'Your GFC Premium trial has ended',
  body: 'Reminder\n.\n..second dot\rend',
};

function fakeSmtp(replies) {
  const writes = [];
  const encoder = new TextEncoder();
  let closed = false;
  function connect(address, options) {
    assert.deepEqual(address, { hostname: 'smtp.purelymail.com', port: 465 });
    assert.deepEqual(options, { secureTransport: 'on' });
    return {
      opened: Promise.resolve(),
      closed: Promise.resolve(),
      async close() { closed = true; },
      readable: new ReadableStream({
        start(controller) {
          for (const reply of replies) controller.enqueue(encoder.encode(reply));
          controller.close();
        },
      }),
      writable: new WritableStream({
        write(bytes) { writes.push(new TextDecoder().decode(bytes)); },
      }),
    };
  }
  return { connect, writes, isClosed: () => closed };
}

const acceptedReplies = [
  '220 Ready\r', '\n250-Hello\r\n250 AUTH LOGIN\r\n', '334 VXNlcm5hbWU6\r\n',
  '334 UGFzc3dvcmQ6\r\n', '235 Authenticated\r\n', '250 Sender OK\r\n',
  '250 Recipient OK\r\n', '354 Start mail\r\n', '250 Accepted\r\n',
];

test('SMTP uses implicit TLS, AUTH LOGIN, and dot-stuffed plain text', async () => {
  const smtp = fakeSmtp([...acceptedReplies, '221 Bye\r\n']);
  await sendTrialEmail(message, smtp.connect);
  assert.deepEqual(smtp.writes.slice(0, 7), [
    'EHLO gfcweather.com\r\n', 'AUTH LOGIN\r\n', 'c2VuZGVyQGV4YW1wbGUuY29t\r\n',
    'dGVzdC1vbmx5LXBhc3N3b3Jk\r\n', 'MAIL FROM:<sender@example.com>\r\n',
    'RCPT TO:<person@example.com>\r\n', 'DATA\r\n',
  ]);
  assert.match(smtp.writes[7], /^From: <sender@example\.com>\r\nTo: <person@example\.com>\r\nReply-To: <contact@gfcweather\.com>\r\nSubject: Your GFC Premium trial has ended\r\nDate: .+ GMT\r\nMessage-ID: <[\w-]+@gfcweather\.com>\r\nMIME-Version: 1\.0\r\nContent-Type: text\/plain; charset=utf-8\r\n/);
  assert.ok(smtp.writes[7].endsWith('\r\n\r\nReminder\r\n..\r\n...second dot\r\nend\r\n.\r\n'));
  assert.equal(smtp.writes[8], 'QUIT\r\n');
  assert.ok(smtp.isClosed());
});

test('SMTP stops on a rejected recipient and omits the server reply text', async () => {
  const smtp = fakeSmtp([...acceptedReplies.slice(0, 6), '550 Rejected person@example.com\r\n']);
  await assert.rejects(sendTrialEmail(message, smtp.connect), {
    message: 'SMTP failed during RCPT TO (Unexpected SMTP status 550)', accepted: false,
  });
  assert.equal(smtp.writes.length, 6);
  assert.ok(smtp.isClosed());
});

test('SMTP reports QUIT failure after the server has accepted the message', async () => {
  const smtp = fakeSmtp(acceptedReplies);
  await assert.rejects(sendTrialEmail(message, smtp.connect), {
    message: 'SMTP failed during QUIT', accepted: true,
  });
  assert.ok(smtp.isClosed());
});
