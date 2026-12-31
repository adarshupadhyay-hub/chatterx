// Runs calls.js for several members against a fake Firestore and fake WebRTC.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const fs = require('node:fs');
const code = fs.readFileSync(require.resolve('../calls.js'), 'utf8');
const RULE_KINDS = ['offer', 'answer', 'candidate', 'reject', 'leave']; // firestore.rules

const settle = async () => { for (let i = 0; i < 60; i++) await new Promise(setImmediate); };

function world(uids, seed, media = {}) {
  const signals = [], listeners = [], calls = {};
  let n = seed, id = 0;
  const random = () => (n = (n * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 5; i++) random(); n = (n * 48271) % 2147483647; random(); random();
  const change = doc => ({ type: 'added', doc });
  const signalDoc = d => ({ id: d.id, data: () => d });
  const callRef = key => ({
    id: key,
    set: async data => { if (calls.blocked) throw new Error('blocked'); calls[key] = data; listeners.filter(l => l.inbox && data.members.includes(l.uid)).forEach(l => l.fn({ docChanges: () => [change({ id: key, ref: callRef(key), data: () => calls[key] })] })); },
    update: async data => { Object.assign(calls[key], data); listeners.filter(l => l.call === key).forEach(l => l.fn({ exists: true, data: () => calls[key] })); },
    onSnapshot: fn => { const l = { call: key, fn }; listeners.push(l); return () => { l.call = null; }; },
    collection: () => ({
      add: async s => {
        assert.ok(RULE_KINDS.includes(s.kind), 'security rules reject kind ' + s.kind);
        const d = { ...s, id: 's' + ++id }; signals.push(d);
        listeners.filter(l => l.signals === d.to && !l.stopped).forEach(l => setImmediate(() => l.fn({ docChanges: () => [change(signalDoc(d))] })));
      },
      where: (_f, _o, uid) => ({ onSnapshot: fn => {
        const l = { signals: uid, fn }; listeners.push(l);
        // Firestore gives stored documents in random-id order, not send order
        const old = signals.filter(s => s.to === uid).map(s => [random(), s]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
        setImmediate(() => fn({ docChanges: () => old.map(s => change(signalDoc(s))) }));
        return () => { l.stopped = true; };
      } })
    })
  });
  const db = { collection: () => ({
    doc: () => callRef('call1'),
    where: (_f, _o, uid) => ({ onSnapshot: fn => { listeners.push({ inbox: true, uid, fn }); fn({ docChanges: () => [] }); return () => {}; } })
  }) };

  const clients = {};
  for (const uid of uids) {
    const peers = [];
    class PC {
      constructor() { this.candidates = 0; peers.push(this); }
      addTrack() {}
      addTransceiver() { this.video = true; }
      getTransceivers() { return [{ receiver: { track: { kind: 'video' } }, sender: media.sender || { replaceTrack: async () => {} }, direction: 'sendrecv' }]; }
      async createOffer() { return { type: 'offer', sdp: uid }; }
      async createAnswer() { return { type: 'answer', sdp: uid }; }
      async setLocalDescription(d) { this.localDescription = d; setImmediate(() => this.onicecandidate({ candidate: { toJSON: () => ({ from: uid }) } })); }
      async setRemoteDescription(d) {
        assert.ok(!(d.type === 'offer' && this.localDescription), 'both sides offered');
        this.remoteDescription = this.currentRemoteDescription = d; this.other = d.sdp;
      }
      async addIceCandidate() { this.candidates++; }
      close() { this.closed = true; }
    }
    let click;
    const timers = new Map(); let timerId = 0;
    const notes = [], logged = [], botEnded = [];
    const element = () => ({ classList: { add() {}, remove() {}, toggle() {} }, dataset: {}, style: {}, append() {}, replaceChildren() {}, remove() {}, setAttribute() {}, querySelector: () => ({}) });
    const window = { ChatterBot: { callEnded: text => botEnded.push(text) } };
    const context = {
      window, console: { warn() {}, error() {} }, CSS: { escape: s => s },
      document: { querySelector: element, createElement: element, addEventListener: (_t, fn) => { click = fn; } },
      navigator: { mediaDevices: { getUserMedia: media.getUserMedia || (async () => ({ getTracks: () => [], getAudioTracks: () => [], getVideoTracks: () => [] })), getDisplayMedia: async () => ({}) } },
      firebase: { firestore: { FieldValue: { serverTimestamp: () => 0 } } },
      setTimeout: (fn, ms) => { timers.set(++timerId, { fn, ms }); return timerId; }, clearTimeout: key => timers.delete(key),
      setInterval: () => 0, clearInterval() {}, AbortController,
      MediaStream: class { constructor() { this.tracks = []; } addTrack(t) { this.tracks.push(t); } },
      RTCPeerConnection: PC, RTCSessionDescription: function (d) { return d; }, RTCIceCandidate: function (d) { return d; }
    };
    vm.runInNewContext(code, context);
    window.ChatterCalls.init({ database: db, getUser: () => ({ uid, displayName: uid }), notify: m => notes.push(m), logCall: (_chat, text) => logged.push(text),
      getChat: () => ({ cloud: true, firestoreId: 'chat', group: true, name: 'G', members: uids }) });
    const press = action => click({ target: { closest: () => ({ dataset: { callAction: action } }) } });
    clients[uid] = { start: (type, meta) => window.ChatterCalls.start(type || 'audio', meta), press,
      botEnded,
      connect: () => peers.forEach(p => { p.connectionState = 'connected'; p.onconnectionstatechange?.(); }),
      notes, logged, fire: ms => [...timers].filter(([, t]) => t.ms === ms).forEach(([key, t]) => { timers.delete(key); t.fn(); }),
      linked: () => peers.filter(p => !p.closed && p.remoteDescription && p.candidates).map(p => p.other).sort() };
  }
  clients.calls = calls;
  clients.signals = signals;
  return clients;
}
const orders = list => list.length < 2 ? [list] : list.flatMap((x, i) => orders(list.filter((_, j) => j !== i)).map(r => [x, ...r]));

async function run(uids, caller, order, seed) {
  const clients = world(uids, seed);
  await clients[caller].start(); await settle();
  for (const uid of order) { clients[uid].press('accept'); await settle(); }
  return clients;
}

test('one-to-one calls connect', async () => {
  for (let seed = 1; seed < 20; seed++) {
    const c = await run(['a', 'b'], 'a', ['b'], seed);
    assert.deepEqual([c.a.linked(), c.b.linked()], [['b'], ['a']], 'seed ' + seed);
  }
});
test('every member of a group call connects to every other, in any join order', async () => {
  const uids = ['a', 'b', 'c', 'd'];
  for (const caller of ['a', 'c']) for (const order of orders(uids.filter(u => u !== caller))) for (const seed of [3, 11]) {
    const c = await run(uids, caller, order, seed);
    for (const u of uids) assert.deepEqual(c[u].linked(), uids.filter(x => x !== u), `caller ${caller}, order ${order}, ${u}`);
  }
});
test('members who join at the same moment connect', async () => {
  const c = world(['a', 'b', 'c'], 5);
  await c.a.start(); await settle();
  c.b.press('accept'); c.c.press('accept'); await settle();
  assert.deepEqual([c.b.linked(), c.c.linked()], [['a', 'c'], ['a', 'b']]);
});
test('someone who left is not connected to a late joiner', async () => {
  for (let seed = 1; seed < 20; seed++) {
    const c = await run(['a', 'b', 'c'], 'a', ['b'], seed);
    c.b.press('hangup'); await settle();
    c.c.press('accept'); await settle();
    assert.deepEqual([c.a.linked(), c.c.linked()], [['c'], ['a']], 'seed ' + seed);
  }
});

test('hanging up before an answer ends the call and leaves a missed-call note', async () => {
  const c = world(['a', 'b'], 1);
  await c.a.start(); await settle();
  c.a.press('hangup'); await settle();
  assert.equal(c.calls.call1.status, 'ended');
  assert.deepEqual(c.a.logged, ['📞 Missed voice call']);
  assert.deepEqual(c.b.notes, ['Missed call from a']);
  c.b.press('accept'); await settle();
  assert.deepEqual(c.b.linked(), [], 'the ringing screen is gone');
});

test('an unanswered call gives up after 45 seconds', async () => {
  const c = world(['a', 'b'], 1);
  await c.a.start(); await settle();
  c.a.fire(45000); await settle();
  assert.equal(c.calls.call1.status, 'ended');
  assert.ok(c.a.notes.includes('No answer'));
  assert.equal(c.a.logged.length, 1);
});

test('declining a one-to-one call ends it for the caller', async () => {
  const c = world(['a', 'b'], 1);
  await c.a.start(); await settle();
  c.b.press('hangup'); await settle();
  assert.equal(c.calls.call1.status, 'ended');
  assert.ok(c.a.notes.some(n => n.includes('declined')));
});

test('leaving an answered group call keeps it going for the others', async () => {
  const c = await run(['a', 'b', 'c'], 'a', ['b', 'c'], 7);
  c.a.press('hangup'); await settle();
  assert.equal(c.calls.call1.status, 'active');
  assert.deepEqual([c.b.linked(), c.c.linked()], [['c'], ['b']]);
  assert.deepEqual(c.a.logged, [], 'an answered call is not a missed call');
});

test('a call started by Chatterbot gives a bot message when it ends', async () => {
  const c = world(['a', 'b'], 1);
  await c.a.start('audio', { fromBot: true }); await settle();
  c.b.press('accept'); await settle();
  c.b.press('hangup'); await settle();
  assert.deepEqual(c.a.botEnded, ['Call ended.']);
  assert.deepEqual(c.b.botEnded, [], 'the friend did not start it with Chatterbot');
});

test('a normal call does not open Chatterbot when it ends', async () => {
  const c = world(['a', 'b'], 1);
  await c.a.start(); await settle();
  c.a.press('hangup'); await settle();
  assert.deepEqual(c.a.botEnded, []);
});

test('a call that could not be placed leaves no missed-call note', async () => {
  const c = world(['a', 'b'], 1);
  c.calls.blocked = true;
  await c.a.start(); await settle();
  assert.deepEqual(c.a.logged, []);
});

test('video calls ask the camera for HD and tell the sender how to cope with slow networks', async () => {
  const asked = [], set = [];
  const camera = { kind: 'video', stop() {} };
  const c = world(['a', 'b'], 1, {
    getUserMedia: async wanted => { asked.push(wanted); return { getTracks: () => [], getAudioTracks: () => [], getVideoTracks: () => [camera] }; },
    sender: { track: camera, replaceTrack: async () => {}, getParameters: () => ({ encodings: [{}] }), setParameters: async p => set.push(p) }
  });
  await c.a.start('video'); await settle(); c.b.press('accept'); await settle();
  c.a.connect(); c.b.connect(); await settle();
  assert.equal(asked[0].video.width.ideal, 1280);
  assert.equal(asked[0].video.height.ideal, 720);
  assert.ok(set.length >= 2);
  assert.equal(set.at(-1).degradationPreference, 'balanced');
  assert.equal(set.at(-1).encodings[0].maxBitrate, 2000000);
  assert.equal(set.at(-1).encodings[0].scaleResolutionDownBy, 1);
});
