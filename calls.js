/* ChatterX calls: one-to-one and group voice/video calls over WebRTC, signalled through Firestore. */
(() => {
  const $ = selector => document.querySelector(selector);
  const RING_MS = 45000;      // how long a call rings
  const LOST_MS = 15000;      // how long a dropped connection may take to come back
  const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
  const processedSignals = new Set();
  const seenCalls = new Set();
  let db = null;
  let options = {};
  let inboxStop = null;
  let activeCall = null;
  let pendingCall = null;
  let ringer = null, audio = null;

  const me = () => options.getUser?.();
  const myName = () => me()?.displayName || me()?.email?.split('@')[0] || 'You';
  const notify = text => options.notify?.(text);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nameOf = (uid, call = activeCall) => uid === me()?.uid ? 'You' : (call?.names?.[uid] || 'Someone');
  const callTitle = call => call.members.length > 1 ? (call.groupName || 'Group call') : nameOf(call.members[0], call);
  const stamp = () => firebase.firestore.FieldValue.serverTimestamp();

  /* ---------- sounds ---------- */
  function startRing(kind) {
    stopRing();
    const beep = () => {
      try {
        const Context = window.AudioContext || window.webkitAudioContext;
        audio = audio || new Context();
        const t = audio.currentTime;
        (kind === 'incoming' ? [[880, 0], [660, .25], [880, .6], [660, .85]] : [[425, 0]]).forEach(([freq, at]) => {
          const osc = audio.createOscillator(), gain = audio.createGain();
          osc.frequency.value = freq;
          gain.gain.setValueAtTime(kind === 'incoming' ? .09 : .04, t + at);
          gain.gain.exponentialRampToValueAtTime(.0001, t + at + (kind === 'incoming' ? .22 : .9));
          osc.connect(gain).connect(audio.destination);
          osc.start(t + at); osc.stop(t + at + 1);
        });
      } catch {}
      if (kind === 'incoming') try { navigator.vibrate?.([300, 150, 300]); } catch {}
    };
    beep();
    ringer = setInterval(beep, 2500);
  }
  function stopRing() {
    clearInterval(ringer);
    ringer = null;
    try { navigator.vibrate?.(0); } catch {}
  }

  /* ---------- screen ---------- */
  function setStatus(text) {
    const node = $('#callStatus');
    if (node) node.textContent = text;
  }
  function button(id, { show = true, on = false, label } = {}) {
    const node = $(id);
    if (!node) return;
    node.classList.toggle('hidden', !show);
    node.classList.toggle('on', on);
    node.setAttribute('aria-pressed', String(on));
    const text = node.querySelector('span');
    if (label && text) text.textContent = label;
  }
  function drawControls(incoming = false) {
    const call = activeCall;
    const live = !!call && !incoming;
    button('#callAccept', { show: incoming });
    button('#callMini', { show: live });
    button('#callMute', { show: live, on: !!call?.muted, label: call?.muted ? 'Unmute' : 'Mute' });
    button('#callCamera', { show: live, on: !!call?.camera, label: call?.camera ? 'Camera off' : 'Camera' });
    button('#callFlip', { show: live && !!call.camera && !call.screen && call.cameras > 1 });
    button('#callShare', { show: live && !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent || ''), on: !!call?.screen, label: call?.screen ? 'Stop sharing' : 'Share screen' });
    button('#callSpeaker', { show: live && call.outputs.length > 1 });
    button('#callHangup', { label: incoming ? 'Decline' : 'End' });
  }
  function openScreen(call, status, incoming = false) {
    const overlay = $('#callOverlay');
    overlay.classList.remove('hidden', 'mini');
    overlay.classList.toggle('incoming', incoming);
    $('#callKind').textContent = call.type === 'video' ? 'ChatterX video call' : 'ChatterX voice call';
    $('#callTitle').textContent = callTitle(call);
    setStatus(status);
    $('#callTiles').replaceChildren();
    [...call.members, me().uid].forEach(uid => addTile(uid, call));
    drawControls(incoming);
  }
  function addTile(uid, call) {
    const mine = uid === me().uid;
    const tile = document.createElement('article');
    tile.className = mine ? 'call-tile mine' : 'call-tile';
    tile.dataset.peer = uid;
    const face = document.createElement('div');
    face.className = 'call-face';
    const name = mine ? myName() : nameOf(uid, call);
    const photo = options.getPhoto?.(uid) || '';
    face.innerHTML = photo ? `<img src="${esc(photo)}" alt="">` : `<b>${esc(name.slice(0, 1).toUpperCase())}</b>`;
    const video = document.createElement('video');
    video.autoplay = true;
    video.playsInline = true;
    video.muted = mine;
    const label = document.createElement('span');
    label.className = 'call-tile-name';
    label.textContent = nameOf(uid, call);
    tile.append(face, video, label);
    $('#callTiles').append(tile);
  }
  const tileOf = uid => $(`#callTiles [data-peer="${CSS.escape(uid)}"]`);
  function drawTile(uid) {
    const call = activeCall, tile = call && tileOf(uid);
    if (!tile) return;
    const mine = uid === me().uid;
    const remote = mine ? null : call.remote.get(uid);
    const showVideo = mine ? !!(call.screen || call.camera) : !!remote?.stream && remote.video;
    const video = tile.querySelector('video');
    const stream = mine ? call.preview : remote?.stream;
    if (video && stream && video.srcObject !== stream) {
      video.srcObject = stream;
      video.play?.()?.catch?.(() => {});
    }
    tile.classList.toggle('has-video', showVideo);
    tile.classList.toggle('sharing', mine ? !!call.screen : !!remote?.sharing);
    tile.classList.toggle('mirrored', mine && !call.screen && call.facing === 'user');
    tile.querySelector('.call-tile-name').textContent = nameOf(uid) + ((mine ? call.muted : remote?.muted) ? ' · muted' : '');
  }
  const closeScreen = () => {
    $('#callOverlay')?.classList.add('hidden');
    $('#callTiles')?.replaceChildren();
  };
  function startClock() {
    const call = activeCall;
    if (!call || call.clock) return;
    stopRing();
    clearTimeout(call.ringTimer);
    const started = Date.now();
    const tick = () => {
      const s = Math.floor((Date.now() - started) / 1000);
      setStatus(`${s >= 3600 ? Math.floor(s / 3600) + ':' : ''}${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);
    };
    tick();
    call.clock = setInterval(tick, 1000);
  }

  /* ---------- connections ---------- */
  async function iceServers() {
    try {
      const token = await me().getIdToken();
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), 4000);
      const headers = { Authorization: 'Bearer ' + token };
      const check = window.chatterxAppCheckToken ? await window.chatterxAppCheckToken() : '';
      if (check) headers['X-Firebase-AppCheck'] = check;
      const reply = await fetch(window.CHATTERX_TURN_URL || '/api/turn', { method: 'POST', headers, signal: abort.signal });
      clearTimeout(timer);
      const servers = reply.ok && (await reply.json()).iceServers;
      if (servers) return [...STUN, ...[].concat(servers)];
    } catch {}
    return STUN; // no relay: calls still work on most home networks
  }
  const videoSlot = pc => pc.getTransceivers().find(t => t.receiver.track.kind === 'video');
  const outgoingVideo = () => activeCall.screen || activeCall.camera;

  function makePeer(uid, offering = false) {
    const call = activeCall;
    if (call.peers.has(uid)) return call.peers.get(uid);
    const pc = new RTCPeerConnection({ iceServers: call.ice });
    call.peers.set(uid, pc);
    if (!call.queues.has(uid)) call.queues.set(uid, []);
    call.stream.getAudioTracks().forEach(track => pc.addTrack(track, call.stream));
    // Every call reserves a video slot, so camera and screen share can start at any time.
    if (offering) pc.addTransceiver(outgoingVideo() || 'video', { direction: 'sendrecv' });
    pc.onicecandidate = event => {
      if (event.candidate) send(uid, 'candidate', event.candidate.toJSON()).catch(showError);
    };
    pc.ontrack = event => {
      const remote = remoteOf(uid);
      remote.stream = remote.stream || new MediaStream();
      remote.stream.addTrack(event.track);
      drawTile(uid);
    };
    pc.onconnectionstatechange = () => {
      if (activeCall !== call || call.peers.get(uid) !== pc) return;
      clearTimeout(call.lost.get(uid));
      if (pc.connectionState === 'connected') { startClock(); tuneVideo(); }
      if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
        setStatus(`Reconnecting to ${nameOf(uid)}…`);
        call.lost.set(uid, setTimeout(() => peerGone(uid, `Lost connection to ${nameOf(uid)}`), LOST_MS));
      }
    };
    return pc;
  }
  function remoteOf(uid) {
    if (!activeCall.remote.has(uid)) activeCall.remote.set(uid, { stream: null, video: activeCall.type === 'video', muted: false, sharing: false, seq: 0 });
    return activeCall.remote.get(uid);
  }

  const signalDoc = (ref, to, kind, payload) => ref.collection('signals').add({ from: me().uid, to, kind, payload, createdAt: stamp() });
  function send(to, kind, payload) {
    if (!activeCall) return Promise.reject(new Error('The call has ended.'));
    return signalDoc(activeCall.ref, to, kind, payload);
  }
  async function flushCandidates(uid, pc) {
    const waiting = activeCall?.queues.get(uid) || [];
    while (waiting.length && pc.remoteDescription) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(waiting.shift()));
      } catch (error) {
        console.warn('Could not add a call network candidate:', error);
      }
    }
  }
  async function offerTo(uid) {
    const pc = makePeer(uid, true);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await send(uid, 'offer', { type: offer.type, sdp: offer.sdp });
    await sendState(uid);
  }

  // Extra messages travel as "offer" signals with a flag, so the Firestore rules stay the same.
  const sayJoined = uid => send(uid, 'offer', { join: true });
  function sendState(uid) {
    const call = activeCall;
    if (!call) return Promise.resolve();
    call.seq = Math.max(Date.now(), call.seq + 1);
    return send(uid, 'offer', { state: true, seq: call.seq, muted: call.muted, video: !!outgoingVideo(), sharing: !!call.screen });
  }
  function broadcastState() {
    activeCall?.peers.forEach((_pc, uid) => sendState(uid).catch(() => {}));
  }
  // Only the member with the smaller uid makes the real offer, so two never cross.
  async function handleJoin(peer) {
    if (activeCall.peers.has(peer)) return;
    if (me().uid < peer) return offerTo(peer);
    if (!activeCall.pinged.has(peer)) {
      activeCall.pinged.add(peer);
      await sayJoined(peer);
    }
  }

  async function handleSignal(doc) {
    const signal = doc.data() || {};
    const call = activeCall;
    if (!call || signal.to !== me()?.uid || processedSignals.has(doc.id)) return;
    processedSignals.add(doc.id);
    const peer = signal.from;
    if (!peer || !call.members.includes(peer)) return;
    try {
      if (signal.kind === 'reject' || signal.kind === 'leave') {
        peerGone(peer, `${nameOf(peer)} ${signal.kind === 'reject' ? 'declined the call' : 'left the call'}`);
        return;
      }
      if (call.left.has(peer)) return;
      if (signal.kind !== 'candidate') call.joined.add(peer);
      if (signal.kind === 'offer' && signal.payload?.join) return await handleJoin(peer);
      if (signal.kind === 'offer' && signal.payload?.state) {
        const remote = remoteOf(peer);
        if (signal.payload.seq > remote.seq) Object.assign(remote, { seq: signal.payload.seq, muted: !!signal.payload.muted, video: !!signal.payload.video, sharing: !!signal.payload.sharing });
        drawTile(peer);
        return;
      }
      if (signal.kind === 'offer') {
        const pc = makePeer(peer);
        await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
        const slot = videoSlot(pc);
        if (slot) {
          slot.direction = 'sendrecv';
          await slot.sender.replaceTrack(outgoingVideo());
        }
        await flushCandidates(peer, pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await send(peer, 'answer', { type: answer.type, sdp: answer.sdp });
        await sendState(peer);
        return;
      }
      const pc = call.peers.get(peer);
      if (signal.kind === 'answer' && pc && !pc.currentRemoteDescription) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
        await flushCandidates(peer, pc);
      } else if (signal.kind === 'candidate') {
        if (pc?.remoteDescription) await pc.addIceCandidate(new RTCIceCandidate(signal.payload));
        else {
          if (!call.queues.has(peer)) call.queues.set(peer, []);
          call.queues.get(peer).push(signal.payload);
        }
      }
    } catch (error) {
      console.error('Call signaling error:', error);
      setStatus('Could not connect this call. Check your network and try again.');
    }
  }

  // Someone declined, left or dropped. Ends the call when there is nobody left to talk to.
  function peerGone(uid, message) {
    const call = activeCall;
    if (!call || call.left.has(uid)) return;
    call.left.add(uid);
    clearTimeout(call.lost.get(uid));
    call.peers.get(uid)?.close();
    call.peers.delete(uid);
    call.remote.delete(uid);
    tuneVideo(); // more room for those still here
    tileOf(uid)?.remove();
    const present = [...call.joined].some(id => !call.left.has(id));
    const ringing = call.members.some(id => !call.joined.has(id) && !call.left.has(id)) && Date.now() - call.startedAt < RING_MS;
    if (!present && !(call.members.length > 1 && ringing)) finish(message);
    else notify(message);
  }

  /* ---------- starting, answering, ending ---------- */
  // Ask for HD: left alone, many phones send a small picture that looks blurry full screen.
  const picture = facing => ({ facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } });
  // In a group each phone uploads once per person, so every copy has to be smaller.
  async function tuneVideo() {
    const call = activeCall;
    if (!call) return;
    const people = call.peers.size, sharing = !!call.screen;
    for (const pc of call.peers.values()) {
      const sender = videoSlot(pc)?.sender;
      if (!sender?.getParameters) continue;
      const settings = sender.getParameters();
      if (!settings.encodings?.length) continue; // not negotiated yet
      settings.encodings[0].maxBitrate = sharing ? (people > 1 ? 1200000 : 2500000) : people > 2 ? 600000 : people > 1 ? 1000000 : 2000000;
      settings.encodings[0].scaleResolutionDownBy = sharing ? 1 : people > 2 ? 2 : people > 1 ? 1.5 : 1;
      // On a slow network give up a little sharpness and smoothness together; keep shared text readable.
      settings.degradationPreference = sharing ? 'maintain-resolution' : 'balanced';
      await sender.setParameters(settings).catch(() => {});
    }
  }
  async function openMedia(type) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera and microphone access require HTTPS and a supported browser.');
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: type === 'video' ? picture('user') : false
    });
  }
  async function newCall(details, stream) {
    const camera = stream.getVideoTracks()[0] || null;
    const devices = (await navigator.mediaDevices.enumerateDevices?.().catch(() => [])) || [];
    const canPickOutput = !!window.HTMLMediaElement?.prototype.setSinkId;
    return {
      ...details, stream, camera, screen: null, facing: 'user', muted: false,
      preview: camera ? new MediaStream([camera]) : null,
      cameras: devices.filter(d => d.kind === 'videoinput').length,
      outputs: canPickOutput ? devices.filter(d => d.kind === 'audiooutput') : [], output: 0,
      peers: new Map(), queues: new Map(), remote: new Map(), lost: new Map(),
      left: new Set(), pinged: new Set(), joined: new Set(),
      seq: 0, startedAt: Date.now(), signalStop: null, callStop: null, clock: null, ringTimer: null
    };
  }
  function listen() {
    const call = activeCall;
    call.signalStop = call.ref.collection('signals').where('to', '==', me().uid).onSnapshot(snapshot => {
      snapshot.docChanges().forEach(change => {
        if (change.type === 'added') handleSignal(change.doc);
      });
    }, showError);
    call.callStop = call.ref.onSnapshot(snapshot => {
      if (activeCall === call && (!snapshot.exists || snapshot.data()?.status === 'ended')) finish('Call ended', { remote: true });
    }, showError);
  }
  function showError(error) {
    console.error('Calling error:', error);
    notify(error?.code === 'permission-denied' ? 'Calls are blocked by Firestore rules. Publish the updated calling rules.'
      : error?.name === 'NotAllowedError' ? 'Allow microphone and camera access to make calls.'
      : error?.message || 'Could not complete the call.');
  }
  let starting = false;
  async function start(type, meta = {}) {
    if (!db || !me()) return notify('Sign in before starting a call.');
    if (activeCall || pendingCall || starting) return notify('You are already in a call.');
    const chat = options.getChat();
    if (!chat?.cloud || !chat.firestoreId) return notify('Calls are available for Firestore conversations.');
    const members = [...new Set((chat.members || []).filter(uid => uid && uid !== me().uid))];
    if (!members.length) return notify('This conversation has no other signed-in members to call.');
    starting = true;
    try {
      const [stream, ice] = await Promise.all([openMedia(type), iceServers()]);
      const uid = me().uid;
      const names = { ...(chat.memberNames || {}), [uid]: myName() };
      members.forEach(id => { if (!names[id] && !chat.group) names[id] = options.getName?.(id) || chat.name; });
      const ref = db.collection('calls').doc();
      activeCall = await newCall({ ref, type, members, names, ice, isCaller: true, fromBot: !!meta.fromBot, chatId: chat.firestoreId, groupName: chat.groupName || chat.name }, stream);
      const call = activeCall;
      processedSignals.clear();
      openScreen(call, 'Calling…');
      drawTile(uid);
      startRing('outgoing');
      await ref.set({ callerId: uid, callerName: names[uid], members: [uid, ...members], names, chatId: chat.firestoreId, type, status: 'ringing', createdAt: stamp() });
      call.placed = true;
      if (activeCall !== call) return;
      setStatus('Ringing…');
      listen();
      call.ringTimer = setTimeout(() => {
        if (activeCall === call && ![...call.joined].some(id => !call.left.has(id))) finish('No answer');
      }, RING_MS);
      for (const id of members) if (activeCall === call && !call.left.has(id)) await offerTo(id);
    } catch (error) {
      if (activeCall) finish('Call failed');
      showError(error);
    } finally {
      starting = false;
    }
  }

  async function accept() {
    const invitation = pendingCall;
    if (!invitation || activeCall) return;
    dismissIncoming();
    starting = true;
    try {
      const [stream, ice] = await Promise.all([openMedia(invitation.type), iceServers()]);
      activeCall = await newCall({ ...invitation, ice, isCaller: false }, stream);
      const call = activeCall;
      openScreen(call, 'Connecting…');
      drawTile(me().uid);
      listen();
      await call.ref.update({ status: 'active' });
      for (const uid of call.members) if (uid !== call.callerId && activeCall === call) await sayJoined(uid);
    } catch (error) {
      showError(error);
      signalDoc(invitation.ref, invitation.callerId, 'reject', {}).catch(() => {});
      if (activeCall) finish('Call failed', { remote: true });
      else closeScreen();
    } finally {
      starting = false;
    }
  }

  function release(call) {
    stopRing();
    clearTimeout(call.ringTimer);
    clearInterval(call.clock);
    call.lost.forEach(clearTimeout);
    call.signalStop?.();
    call.callStop?.();
    call.peers.forEach(pc => pc.close());
    [...call.stream.getTracks(), call.camera, call.screen].forEach(track => track?.stop());
  }

  // Leave the current call. A group call carries on while others are still in it.
  async function finish(message, { remote = false, silent = false } = {}) {
    const call = activeCall;
    if (!call) return;
    activeCall = null;
    release(call);
    closeScreen();
    if (!silent && call.fromBot) window.ChatterBot?.callEnded?.(!message || message === 'Call ended' ? 'Call ended.' : `Call ended: ${message}.`);
    if (message) notify(message);
    if (call.placed && !call.joined.size) options.logCall?.(call.chatId, `📞 Missed ${call.type === 'video' ? 'video' : 'voice'} call`);
    if (remote) return;
    const present = [...call.joined].filter(id => !call.left.has(id));
    try {
      if (call.members.length > 1 && present.length) {
        for (const id of call.members) await signalDoc(call.ref, id, 'leave', {}).catch(() => {});
      } else await call.ref.update({ status: 'ended', endedAt: stamp() });
    } catch (error) {
      console.warn('Could not update call state:', error);
    }
  }

  function dismissIncoming() {
    const invitation = pendingCall;
    if (!invitation) return;
    pendingCall = null;
    clearTimeout(invitation.timer);
    invitation.stop?.();
    stopRing();
    closeScreen();
  }
  async function hangup() {
    if (activeCall) return finish();
    const invitation = pendingCall;
    if (!invitation) return;
    dismissIncoming();
    await signalDoc(invitation.ref, invitation.callerId, 'reject', {}).catch(showError);
  }

  /* ---------- in-call buttons ---------- */
  function toggleMute() {
    const call = activeCall;
    if (!call) return;
    call.muted = !call.muted;
    call.stream.getAudioTracks().forEach(track => { track.enabled = !call.muted; });
    drawControls(); drawTile(me().uid); broadcastState();
  }
  // Sends the camera or shared screen to everyone, without restarting the call.
  async function updateVideo() {
    const call = activeCall, track = outgoingVideo();
    call.preview = track ? new MediaStream([track]) : null;
    for (const pc of call.peers.values()) await videoSlot(pc)?.sender.replaceTrack(track);
    await tuneVideo();
    if (activeCall !== call) return;
    drawControls(); drawTile(me().uid); broadcastState();
  }
  async function cameraTrack(facing) {
    const stream = await navigator.mediaDevices.getUserMedia({ video: picture(facing) });
    return stream.getVideoTracks()[0];
  }
  async function toggleCamera() {
    const call = activeCall;
    if (!call || call.busy) return;
    call.busy = true;
    try {
      if (call.camera) {
        call.camera.stop();
        call.camera = null;
      } else {
        const track = await cameraTrack(call.facing);
        if (activeCall !== call) return track.stop();
        call.camera = track;
      }
      await updateVideo();
    } catch (error) { showError(error); }
    finally { call.busy = false; }
  }
  async function flipCamera() {
    const call = activeCall;
    if (!call?.camera || call.busy) return;
    call.busy = true;
    const facing = call.facing === 'user' ? 'environment' : 'user';
    try {
      call.camera.stop(); // many phones can only open one camera at a time
      const track = await cameraTrack(facing);
      if (activeCall !== call) return track.stop();
      call.camera = track;
      call.facing = facing;
    } catch (error) {
      call.camera = null;
      showError(error);
    }
    if (activeCall === call) await updateVideo();
    call.busy = false;
  }
  async function toggleShare() {
    const call = activeCall;
    if (!call || call.busy) return;
    call.busy = true;
    try {
      if (call.screen) {
        call.screen.stop();
        call.screen = null;
      } else {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const track = stream.getVideoTracks()[0];
        if (activeCall !== call) return track.stop();
        call.screen = track;
        track.onended = () => { // the browser's own "Stop sharing" bar
          if (activeCall === call && call.screen === track) { call.screen = null; updateVideo(); }
        };
      }
      await updateVideo();
    } catch (error) {
      if (error?.name !== 'NotAllowedError') showError(error);
    } finally { call.busy = false; }
  }
  async function switchSpeaker() {
    const call = activeCall;
    if (!call || call.outputs.length < 2) return;
    call.output = (call.output + 1) % call.outputs.length;
    const device = call.outputs[call.output];
    try {
      for (const uid of call.peers.keys()) await tileOf(uid)?.querySelector('video')?.setSinkId(device.deviceId);
      notify(`Sound: ${device.label || 'output ' + (call.output + 1)}`);
    } catch (error) { showError(error); }
  }

  /* ---------- incoming ---------- */
  function ringFor(doc, data) {
    const uid = me().uid;
    const members = (data.members || []).filter(id => id !== uid);
    const invitation = {
      ref: doc.ref, callerId: data.callerId, members, names: data.names || {}, chatId: data.chatId,
      groupName: options.getGroupName?.(data.chatId) || '', type: data.type === 'video' ? 'video' : 'audio'
    };
    pendingCall = invitation;
    openScreen(invitation, `${nameOf(data.callerId, invitation)} is calling…`, true);
    invitation.stop = doc.ref.onSnapshot(snapshot => {
      if (pendingCall === invitation && (!snapshot.exists || snapshot.data()?.status === 'ended')) {
        dismissIncoming();
        notify(`Missed call from ${nameOf(data.callerId, invitation)}`);
      }
    }, () => {});
    invitation.timer = setTimeout(() => { if (pendingCall === invitation) dismissIncoming(); }, RING_MS);
    if (!options.isCallMuted?.()) {
      startRing('incoming');
      options.notifyIncomingCall?.({ id: doc.id, title: `${nameOf(data.callerId, invitation)} is calling`, type: invitation.type });
    }
  }

  function init(next) {
    inboxStop?.();
    if (activeCall) finish('', { silent: true });
    dismissIncoming();
    options = next;
    db = next.database;
    seenCalls.clear();
    const uid = me()?.uid;
    if (!db || !uid) return;
    inboxStop = db.collection('calls').where('members', 'array-contains', uid).onSnapshot(snapshot => {
      snapshot.docChanges().forEach(change => {
        const data = change.doc.data() || {};
        if (change.type === 'removed' || data.callerId === uid || data.status !== 'ringing') return;
        if (activeCall || pendingCall || starting || seenCalls.has(change.doc.id)) return;
        if (options.isHidden?.(data.callerId)) return;
        const created = data.createdAt?.toMillis?.();
        if (created && Date.now() - created > RING_MS + 15000) return; // an old call nobody closed
        seenCalls.add(change.doc.id);
        ringFor(change.doc, data);
      });
    }, showError);
  }

  const actions = {
    accept, hangup, mute: toggleMute, camera: toggleCamera, flip: flipCamera, share: toggleShare, speaker: switchSpeaker,
    mini: () => $('#callOverlay').classList.add('mini'),
    expand: () => $('#callOverlay').classList.remove('mini')
  };
  document.addEventListener('click', event => {
    const node = event.target.closest('[data-call-action]');
    if (node) return actions[node.dataset.callAction]?.();
    if (activeCall && event.target.closest('#callOverlay.mini')) actions.expand();
  });
  window.addEventListener?.('pagehide', () => { if (activeCall) finish(); });
  window.ChatterCalls = {
    init,
    start,
    stop: () => {
      inboxStop?.();
      inboxStop = null;
      dismissIncoming();
      if (activeCall) finish('', { silent: true });
    }
  };
})();
