(() => {
  const $ = selector => document.querySelector(selector);
  const processedSignals = new Set();
  let db = null;
  let getUser = () => null;
  let getChat = () => null;
  let notify = () => {};
  let inboxStop = null;
  let activeCall = null;
  let pendingCall = null;
  let notifyIncomingCall = () => {};
  let isCallMuted = () => false;
  const notifiedIncomingCalls = new Set();
  const rtcConfig = {
    iceServers: [{
      urls: 'stun:stun.l.google.com:19302'
    }, {
      urls: 'stun:stun1.l.google.com:19302'
    }]
  };

  function displayName(uid, call = activeCall) {
    if (uid === getUser()?.uid) return getUser()?.displayName || getUser()?.email?.split('@')[0] || 'You';
    const chat = getChat();
    return call?.names?.[uid] || chat?.memberNames?.[uid] || chat?.name || 'Someone';
  }

  function callUi({
    title,
    status,
    type,
    names = {},
    members = [],
    incoming = false
  }) {
    const overlay = $('#callOverlay');
    overlay.classList.remove('hidden');
    $('#callTitle').textContent = title;
    $('#callStatus').textContent = status;
    $('#callTiles').innerHTML = '';
    const ids = [...new Set([getUser()?.uid, ...members])].filter(Boolean);
    ids.forEach(uid => {
      const tile = document.createElement('article');
      tile.className = 'call-tile';
      tile.dataset.peer = uid;
      const video = document.createElement('video');
      video.autoplay = true;
      video.playsInline = true;
      if (uid === getUser()?.uid) video.muted = true;
      const label = document.createElement('span');
      label.className = 'call-tile-name';
      label.textContent = uid === getUser()?.uid ? 'You' : (names[uid] || displayName(uid));
      tile.append(video, label);
      $('#callTiles').append(tile);
    });
    $('#callAccept').classList.toggle('hidden', !incoming);
    $('#callMute').classList.toggle('hidden', incoming);
    $('#callCamera').classList.toggle('hidden', incoming || type !== 'video');
    $('#callHangup').textContent = incoming ? 'Decline' : 'End call';
    $('#callMute').dataset.muted = 'false';
    $('#callCamera').dataset.enabled = 'true';
  }

  function setStatus(text) {
    if ($('#callStatus')) $('#callStatus').textContent = text;
  }

  function attachStream(uid, stream) {
    const video = $(`#callTiles [data-peer="${CSS.escape(uid)}"] video`);
    if (video) video.srcObject = stream;
  }

  function makePeer(uid) {
    if (activeCall.peers.has(uid)) return activeCall.peers.get(uid);
    const pc = new RTCPeerConnection(rtcConfig);
    activeCall.peers.set(uid, pc);
    if (!activeCall.queues.has(uid)) activeCall.queues.set(uid, []);
    activeCall.stream.getTracks().forEach(track => pc.addTrack(track, activeCall.stream));
    pc.onicecandidate = event => {
      if (event.candidate) addSignal(uid, 'candidate', event.candidate.toJSON()).catch(showError);
    };
    pc.ontrack = event => {
      const stream = event.streams?.[0] || new MediaStream([event.track]);
      attachStream(uid, stream);
      setStatus(activeCall?.type === 'video' ? 'Connected · video call' : 'Connected · voice call');
      const video = $(`#callTiles [data-peer="${CSS.escape(uid)}"] video`);
      if (video) video.classList.add('has-video');
    };
    pc.onconnectionstatechange = () => {
      if (!activeCall) return;
      if (pc.connectionState === 'connected') setStatus(activeCall.type === 'video' ? 'Connected · video call' : 'Connected · voice call');
      if (pc.connectionState === 'failed') setStatus('Connection failed. Check your network and try again.');
    };
    return pc;
  }

  function addSignal(to, kind, payload) {
    if (!activeCall) return Promise.reject(new Error('The call has ended.'));
    return activeCall.ref.collection('signals').add({
      from: getUser().uid,
      to,
      kind,
      payload,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
  }

  async function flushCandidates(uid, pc) {
    const waiting = activeCall?.queues.get(uid) || [];
    while (waiting.length && pc.remoteDescription) {
      const candidate = waiting.shift();
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (error) {
        console.warn('Could not add a call network candidate:', error);
      }
    }
  }

  async function offerTo(uid) {
    const pc = makePeer(uid);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await addSignal(uid, 'offer', {
      type: offer.type,
      sdp: offer.sdp
    });
  }

  // A "join" is sent as an offer with a flag, so the Firestore rules stay the same.
  function sayJoined(uid) {
    return addSignal(uid, 'offer', { join: true });
  }

  // Only the member with the smaller uid makes the real offer, so two never cross.
  async function handleJoin(peer) {
    if (activeCall.peers.has(peer)) return;
    if (getUser().uid < peer) return offerTo(peer);
    if (!activeCall.pinged.has(peer)) {
      activeCall.pinged.add(peer);
      await sayJoined(peer);
    }
  }

  async function handleSignal(doc) {
    const signal = doc.data() || {};
    if (!activeCall || signal.to !== getUser()?.uid || processedSignals.has(doc.id)) return;
    processedSignals.add(doc.id);
    const peer = signal.from;
    if (!peer || !activeCall.members.includes(peer)) return;
    try {
      if (signal.kind === 'reject' || signal.kind === 'leave') {
        activeCall.left.add(peer);
        activeCall.peers.get(peer)?.close();
        activeCall.peers.delete(peer);
        setStatus(`${displayName(peer)} ${signal.kind === 'reject' ? 'declined the call' : 'left the call'}`);
        if (activeCall.isCaller && activeCall.peers.size === 0 && activeCall.members.length === 1) await activeCall.ref.update({
          status: 'ended'
        });
        return;
      }
      if (signal.kind === 'offer' && signal.payload?.join) {
        if (!activeCall.left.has(peer)) await handleJoin(peer);
        return;
      }
      if (signal.kind === 'offer') {
        const pc = makePeer(peer);
        await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
        await flushCandidates(peer, pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await addSignal(peer, 'answer', {
          type: answer.type,
          sdp: answer.sdp
        });
        return;
      }
      const pc = activeCall.peers.get(peer);
      if (signal.kind === 'answer' && pc && !pc.currentRemoteDescription) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
        await flushCandidates(peer, pc);
      } else if (signal.kind === 'candidate') {
        if (pc?.remoteDescription) await pc.addIceCandidate(new RTCIceCandidate(signal.payload));
        else {
          if (!activeCall.queues.has(peer)) activeCall.queues.set(peer, []);
          activeCall.queues.get(peer).push(signal.payload);
        }
      }
    } catch (error) {
      console.error('Call signaling error:', error);
      setStatus('Could not connect this call. Check your network and try again.');
    }
  }

  function listenForSignals() {
    if (!activeCall || activeCall.signalStop) return;
    activeCall.signalStop = activeCall.ref.collection('signals').where('to', '==', getUser().uid).onSnapshot(snapshot => {
      snapshot.docChanges().forEach(change => {
        if (change.type === 'added') handleSignal(change.doc);
      });
    }, showError);
  }

  function listenForEnd() {
    if (!activeCall || activeCall.callStop) return;
    activeCall.callStop = activeCall.ref.onSnapshot(snapshot => {
      if (!snapshot.exists || snapshot.data()?.status === 'ended') {
        setStatus('Call ended');
        teardown();
      }
    }, showError);
  }

  function showError(error) {
    console.error('Calling error:', error);
    notify(error?.code === 'permission-denied' ?
      'Calls are blocked by Firestore rules. Publish the updated calling rules.' :
      error?.message || 'Could not complete the call. Check your camera and microphone permissions.');
  }

  async function openMedia(type) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera and microphone access require HTTPS and a supported browser.');
    return navigator.mediaDevices.getUserMedia({
      audio: true,
      video: type === 'video'
    });
  }

  function namesFor(chat, members) {
    const names = {
      ...(chat?.memberNames || {})
    };
    members.forEach(uid => {
      if (!names[uid] && chat && !chat.group && chat.members?.includes(uid)) names[uid] = chat.name;
    });
    names[getUser().uid] = getUser().displayName || getUser().email?.split('@')[0] || 'You';
    return names;
  }

  async function start(type) {
    if (!db || !getUser()) return notify('Sign in before starting a call.');
    if (activeCall) return notify('You are already in a call.');
    const chat = getChat();
    if (!chat?.cloud || !chat.firestoreId) return notify('Calls are available for Firestore conversations.');
    const members = [...new Set((chat.members || []).filter(uid => uid && uid !== getUser().uid))];
    if (!members.length) return notify('This conversation has no other signed-in members to call.');
    try {
      const stream = await openMedia(type);
      const me = getUser();
      const names = namesFor(chat, [me.uid, ...members]);
      const ref = db.collection('calls').doc();
      activeCall = {
        id: ref.id,
        ref,
        stream,
        type,
        members,
        names,
        peers: new Map(),
        queues: new Map(),
        left: new Set(),
        pinged: new Set(),
        isCaller: true,
        signalStop: null,
        callStop: null
      };
      processedSignals.clear();
      callUi({
        title: chat.group ? chat.name : `Calling ${chat.name}`,
        status: `Calling ${members.length} ${members.length === 1 ? 'person' : 'people'}…`,
        type,
        names,
        members
      });
      attachStream(me.uid, stream);
      await ref.set({
        callerId: me.uid,
        callerName: names[me.uid],
        members: [me.uid, ...members],
        names,
        chatId: chat.firestoreId,
        type,
        status: 'ringing',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      listenForSignals();
      listenForEnd();
      for (const uid of members) await offerTo(uid);
    } catch (error) {
      if (activeCall) teardown();
      showError(error);
    }
  }

  async function accept() {
    const invitation = pendingCall;
    if (!invitation || activeCall) return;
    pendingCall = null;
    try {
      const stream = await openMedia(invitation.type);
      activeCall = {
        ...invitation,
        stream,
        peers: new Map(),
        queues: new Map(),
        left: new Set(),
        pinged: new Set(),
        isCaller: false,
        signalStop: null,
        callStop: null
      };
      callUi({
        title: invitation.title,
        status: 'Joining call…',
        type: invitation.type,
        names: invitation.names,
        members: invitation.members
      });
      attachStream(getUser().uid, stream);
      listenForSignals();
      listenForEnd();
      await invitation.ref.update({
        status: 'active'
      });
      for (const uid of invitation.members) {
        if (uid !== invitation.callerId) await sayJoined(uid);
      }
    } catch (error) {
      showError(error);
      if (invitation?.ref) addSignalTo(invitation.ref, invitation.callerId, 'reject').catch(() => {});
      teardown();
    }
  }

  function addSignalTo(ref, to, kind) {
    return ref.collection('signals').add({
      from: getUser().uid,
      to,
      kind,
      payload: {},
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
  }

  function teardown() {
    const ending = activeCall;
    activeCall = null;
    if (ending) {
      ending.signalStop?.();
      ending.callStop?.();
      ending.peers.forEach(pc => pc.close());
      ending.stream?.getTracks().forEach(track => track.stop());
    }
    $('#callOverlay')?.classList.add('hidden');
    $('#callTiles')?.replaceChildren();
  }

  async function hangup() {
    if (!activeCall) {
      if (pendingCall) {
        const invitation = pendingCall;
        pendingCall = null;
        $('#callOverlay').classList.add('hidden');
        await addSignalTo(invitation.ref, invitation.callerId, 'reject').catch(showError);
      }
      return;
    }
    const ending = activeCall;
    try {
      if (ending.isCaller) await ending.ref.update({
        status: 'ended',
        endedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      else
        for (const uid of ending.members.filter(id => id !== getUser().uid)) await addSignalTo(ending.ref, uid, 'leave').catch(() => {});
    } catch (error) {
      console.warn('Could not update call state:', error);
    }
    teardown();
  }

  function toggleMute() {
    if (!activeCall) return;
    const tracks = activeCall.stream.getAudioTracks();
    const enabled = tracks.some(track => track.enabled);
    tracks.forEach(track => {
      track.enabled = !enabled;
    });
    $('#callMute').dataset.muted = String(enabled);
    $('#callMute').textContent = enabled ? 'Unmute mic' : 'Mute mic';
  }

  function toggleCamera() {
    if (!activeCall) return;
    const tracks = activeCall.stream.getVideoTracks();
    const enabled = tracks.some(track => track.enabled);
    tracks.forEach(track => {
      track.enabled = !enabled;
    });
    $('#callCamera').dataset.enabled = String(!enabled);
    $('#callCamera').textContent = enabled ? 'Turn camera on' : 'Turn camera off';
  }

  function init(options) {
    inboxStop?.();
    if (activeCall) teardown();
    db = options.database;
    getUser = options.getUser;
    getChat = options.getChat;
    notify = options.notify;
    notifyIncomingCall = options.notifyIncomingCall || (() => {});
    isCallMuted = options.isCallMuted || (() => false);
    notifiedIncomingCalls.clear();
    const uid = getUser()?.uid;
    if (!db || !uid) return;
    let initialCallSnapshot = true;
    inboxStop = db.collection('calls').where('members', 'array-contains', uid).onSnapshot(snapshot => {
      snapshot.docChanges().forEach(change => {
        const data = change.doc.data() || {};
        if (change.type !== 'removed' && data.callerId !== uid && data.status === 'ringing' && !activeCall) {
          if (!initialCallSnapshot && !notifiedIncomingCalls.has(change.doc.id) && !isCallMuted()) {
            notifiedIncomingCalls.add(change.doc.id);
            notifyIncomingCall({ id: change.doc.id, title: `${data.names?.[data.callerId] || data.callerName || 'Someone'} is calling`, type: data.type === 'video' ? 'video' : 'audio' });
          }
          const members = (data.members || []).filter(id => id !== uid);
          const names = data.names || {};
          pendingCall = {
            id: change.doc.id,
            ref: change.doc.ref,
            callerId: data.callerId,
            members: (data.members || []).filter(id => id !== uid),
            names,
            type: data.type === 'video' ? 'video' : 'audio',
            title: `${names[data.callerId] || data.callerName || 'Someone'} is calling${members.length > 1 ? ` · ${members.length} people` : ''}`
          };
          callUi({
            title: pendingCall.title,
            status: pendingCall.type === 'video' ? 'Incoming video call' : 'Incoming voice call',
            type: pendingCall.type,
            names,
            members: pendingCall.members,
            incoming: true
          });
        }
      });
      initialCallSnapshot = false;
    }, showError);
  }

  document.addEventListener('click', event => {
    const action = event.target.closest('[data-call-action]')?.dataset.callAction;
    if (action === 'accept') accept();
    if (action === 'hangup') hangup();
    if (action === 'mute') toggleMute();
    if (action === 'camera') toggleCamera();
  });
  window.ChatterCalls = {
    init,
    start,
    stop: () => {
      inboxStop?.();
      inboxStop = null;
      if (activeCall) hangup();
    }
  };
})();
