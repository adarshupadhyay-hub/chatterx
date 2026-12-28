const test = require('node:test');
const assert = require('node:assert');
const { command, findTargets } = require('../chatbot.js');

test('opens pages in English and Hinglish', () => {
  for (const [said, page] of [['open discover', 'discover'], ['Open the Discover page.', 'discover'], ['can you open moments', 'moments'],
    ['go to my profile', 'profile'], ['show orbit please', 'orbit'], ['take me to time capsules', 'capsules'], ['chats', null],
    ['discover kholo', 'discover'], ['mera profile dikhao', 'profile'], ['open chats', 'chats']])
    assert.deepEqual(command(said), page && { do: 'page', page }, said);
});
test('opens app screens', () => {
  assert.equal(command('new group').do, 'new-group');
  assert.equal(command('create a new group').do, 'new-group');
  assert.equal(command('edit my profile').do, 'edit-profile');
  assert.equal(command('add a moment').do, 'new-moment');
  assert.equal(command('start a new chat').do, 'new-chat');
});
test('chats and calls by name', () => {
  assert.deepEqual(command('open chat with Riya'), { do: 'chat', name: 'riya' });
  assert.deepEqual(command("open Riya's chat"), { do: 'chat', name: 'riya' });
  assert.deepEqual(command('riya ki chat kholo'), { do: 'chat', name: 'riya' });
  assert.deepEqual(command('call Riya Sharma'), { do: 'call', name: 'riya sharma' });
  assert.deepEqual(command('video call kabir'), { do: 'video', name: 'kabir' });
  assert.deepEqual(command('riya ko video call karo'), { do: 'video', name: 'riya' });
});
test('ordinary questions still go to the AI', () => {
  for (const said of ['how do I open a bank account', 'show me a joke', 'what is discover', 'open the pod bay doors',
    'tell me about orbit', 'how to call an API in javascript', 'delete my chats', 'send hi to riya', ''])
    assert.equal(command(said), null, said);
});
test('finds friends by full or first name, and groups by name', () => {
  const list = [{ name: 'Riya Sharma', uid: 'r' }, { name: 'Riya Sen', uid: 's' }, { name: 'Kabir Rao', uid: 'k' }, { name: 'The good ones', id: 'g' }];
  assert.deepEqual(findTargets('riya sharma', list).map(x => x.uid), ['r']);
  assert.deepEqual(findTargets('riya', list).map(x => x.uid), ['r', 's']);
  assert.deepEqual(findTargets('the good ones', list).map(x => x.id), ['g']);
  assert.deepEqual(findTargets('ri', list), []);
});
