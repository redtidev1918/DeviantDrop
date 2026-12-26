import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { handleUpdate } from '../src/index.js';

// Telegram Bot API MessageEntity example (/start@jobs_bot) and UTF-16 offsets:
// https://core.telegram.org/bots/api#messageentity, checked 2026-12-27.
// The DownZeroBot command text comes from the reported group conversation.
function update(text, { caption = false, privateChat = false } = {}) {
  const entity = { type: 'bot_command', offset: 0, length: text.split(/\s/, 1)[0].length };
  return { message: {
    message_id: 14,
    from: { id: 42 },
    chat: { id: privateChat ? 42 : -100123, type: privateChat ? 'private' : 'supergroup' },
    ...(caption ? { caption: text, caption_entities: [entity] } : { text, entities: [entity] }),
  } };
}

function telegramMock(t) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    assert.equal(url.hostname, 'api.telegram.org');
    const method = url.pathname.split('/').at(-1);
    calls.push(method);
    if (method === 'getMe') {
      const username = url.pathname.includes('bot222:') ? 'OtherInstallBot' : 'DeviantDropBot';
      return Response.json({ ok: true, result: { id: 111, is_bot: true, username } });
    }
    assert.equal(method, 'sendMessage');
    return Response.json({ ok: true, result: { message_id: 25 } });
  });
  return calls;
}

test('foreign commands never send a reply, even with a link or a denied sender', async (t) => {
  const calls = telegramMock(t);
  const env = { BOT_TOKEN: '111:fake' };
  await handleUpdate(update('/start@DownZeroBot'), env);
  await handleUpdate(update('/status@DownZeroBot'), { ...env, ADMIN_IDS: '42' });
  await handleUpdate(update('/unknown@DownZeroBot https://www.deviantart.com/alice/art/title-123', { caption: true }), env);
  await handleUpdate(update('/start@DownZeroBot', { privateChat: true }), { ...env, ALLOWED_USER_IDS: '99' });
  assert.ok(calls.every(method => method === 'getMe'), calls.join(', '));
});

test('bare commands and commands addressed to this bot still work, and token changes refresh identity', async (t) => {
  const calls = telegramMock(t);
  const env = { BOT_TOKEN: '111:fake' };
  await handleUpdate(update('/start payload'), env);
  await handleUpdate(update('/help@dEvIaNtDrOpBoT'), env);
  await handleUpdate(update('/about@DeviantDropBot', { caption: true }), env);
  env.BOT_TOKEN = '222:fake';
  await handleUpdate(update('/start@DeviantDropBot'), env);
  await handleUpdate(update('/start@OtherInstallBot'), env);
  assert.deepEqual(calls, ['sendMessage', 'getMe', 'sendMessage', 'sendMessage', 'getMe', 'sendMessage']);
});

test('a foreign webhook command is acknowledged without answering the chat', async (t) => {
  const calls = telegramMock(t);
  const env = { BOT_TOKEN: '111:fake', WEBHOOK_SECRET: 'fake', MODE: 'webhook' };
  const request = new Request('https://bot.example.test/webhook', {
    method: 'POST',
    headers: { 'X-Telegram-Bot-Api-Secret-Token': 'fake' },
    body: JSON.stringify(update('/start@DownZeroBot')),
  });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 200);
  assert.ok(calls.every(method => method === 'getMe'), calls.join(', '));
});

test('unverified identity does not claim an addressed command and can recover on a later update', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input) => {
    const method = new URL(input).pathname.split('/').at(-1);
    calls.push(method);
    if (calls.length === 1) return Response.json({ ok: false, description: 'Unauthorized' }, { status: 401 });
    return method === 'getMe'
      ? Response.json({ ok: true, result: { username: 'DeviantDropBot' } })
      : Response.json({ ok: true, result: { message_id: 25 } });
  });
  const env = { BOT_TOKEN: '111:fake' };
  await handleUpdate(update('/help@DeviantDropBot'), env);
  assert.deepEqual(calls, ['getMe']);
  await handleUpdate(update('/help@DeviantDropBot'), env);
  assert.deepEqual(calls, ['getMe', 'getMe', 'sendMessage']);
});

test('uses the validated runtime identity without querying Telegram on group commands', async (t) => {
  const { rememberBotUsername } = await import('../src/telegram/api.js');
  const calls = telegramMock(t);
  const env = { BOT_TOKEN: '111:fake' };
  rememberBotUsername(env, 'DeviantDropBot');
  await handleUpdate(update('/start@DownZeroBot'), env);
  assert.deepEqual(calls, []);
  await handleUpdate(update('/help@DeviantDropBot'), env);
  assert.deepEqual(calls, ['sendMessage']);
});
