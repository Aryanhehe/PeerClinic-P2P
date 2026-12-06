const $ = (id) => document.getElementById(id);

const state = {
  pc: null,
  channel: null,
  initiator: false,
  seq: 0,
  seen: new Set(),
  seenMessages: [],
  file: null,
};

const ICE = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

const MAX_FILE_SIZE = 10 * 1024 * 1024;

function identity() {
  return ($("name").value.trim() || "Anonymous").slice(0, 30);
}

function room() {
  return ($("room").value.trim() || "open-room").slice(0, 24);
}

function setStatus(text, online = false) {
  $("status").textContent = text;
  $("status").classList.toggle("online", online);
}

function storageKey() {
  return `peerstudy:${room()}`;
}

function save() {
  localStorage.setItem(
    storageKey(),
    JSON.stringify({
      messages: state.seenMessages,
      notes: $("notes").value,
    }),
  );
}

function addMessage(item) {
  if (!item || !item.id || state.seen.has(item.id)) {
    return;
  }

  state.seen.add(item.id);
  state.seenMessages = [...state.seenMessages, item].slice(-200);

  const element = document.createElement("div");
  element.className =
    "message" + (item.sender === identity() ? " mine" : "");

  const sender = document.createElement("strong");
  sender.textContent = `${item.sender} `;

  const time = document.createElement("small");
  time.textContent = new Date(item.time).toLocaleTimeString();

  const body = document.createElement("div");
  body.textContent = item.text;

  element.append(sender, time, body);

  $("messages").append(element);
  $("messages").scrollTop = $("messages").scrollHeight;

  save();
}

function send(payload) {
  if (state.channel?.readyState !== "open") {
    return false;
  }

  state.channel.send(JSON.stringify(payload));
  return true;
}

function sendChatMessage(text) {
  const item = {
    type: "chat",
    id: crypto.randomUUID(),
    sender: identity(),
    text: text.trim(),
    time: Date.now(),
    seq: ++state.seq,
  };

  addMessage(item);
  send(item);
}

function setupChannel(channel) {
  state.channel = channel;

  channel.onopen = () => {
    setStatus("Connected", true);

    send({
      type: "hello",
      sender: identity(),
      room: room(),
    });

    send({
      type: "history",
      items: state.seenMessages,
    });

    send({
      type: "notes",
      text: $("notes").value,
    });
  };

  channel.onclose = () => {
    setStatus("Disconnected");
  };

  channel.onerror = () => {
    setStatus("Connection error");
  };

  channel.onmessage = receiveMessage;
}

function makePeerConnection() {
  state.pc = new RTCPeerConnection(ICE);

  state.pc.onicecandidate = () => {};

  state.pc.onconnectionstatechange = () => {
    const connectionState = state.pc.connectionState;

    if (["failed", "disconnected"].includes(connectionState)) {
      setStatus("Connection lost");
    }
  };

  state.pc.ondatachannel = (event) => {
    setupChannel(event.channel);
  };

  return state.pc;
}

function waitForIceCandidates(peerConnection) {
  return new Promise((resolve) => {
    if (peerConnection.iceGatheringState === "complete") {
      resolve();
      return;
    }

    const checkIceState = () => {
      if (peerConnection.iceGatheringState === "complete") {
        peerConnection.removeEventListener(
          "icegatheringstatechange",
          checkIceState,
        );

        resolve();
      }
    };

    peerConnection.addEventListener(
      "icegatheringstatechange",
      checkIceState,
    );

    setTimeout(resolve, 4000);
  });
}

function createSignal(data) {
  $("outgoing").value = btoa(
    unescape(encodeURIComponent(JSON.stringify(data))),
  );
}

function parseSignal() {
  try {
    return JSON.parse(
      decodeURIComponent(escape(atob($("incoming").value.trim()))),
    );
  } catch {
    throw new Error("Connection text is invalid or incomplete.");
  }
}

async function createConnection() {
  makePeerConnection();

  state.initiator = true;

  const dataChannel = state.pc.createDataChannel("peerstudy");
  setupChannel(dataChannel);

  const offer = await state.pc.createOffer();

  await state.pc.setLocalDescription(offer);
  await waitForIceCandidates(state.pc);

  createSignal({
    kind: "offer",
    room: room(),
    description: state.pc.localDescription,
  });

  $("hint").textContent =
    "Send this connection text to the other device. Then paste its answer below and click Apply pasted text.";
}

async function joinConnection() {
  const signal = parseSignal();

  if (signal.kind !== "offer") {
    throw new Error("Join requires an offer.");
  }

  makePeerConnection();

  state.initiator = false;

  await state.pc.setRemoteDescription(signal.description);

  const answer = await state.pc.createAnswer();

  await state.pc.setLocalDescription(answer);
  await waitForIceCandidates(state.pc);

  createSignal({
    kind: "answer",
    room: room(),
    description: state.pc.localDescription,
  });

  $("hint").textContent =
    "Send this answer back to Device A. Device A must paste it and click Apply pasted text.";
}

async function applySignal() {
  const signal = parseSignal();

  if (signal.room !== room()) {
    throw new Error("The room code does not match.");
  }

  if (signal.kind === "answer" && state.initiator) {
    await state.pc.setRemoteDescription(signal.description);
    setStatus("Connecting...");
    return;
  }

  if (signal.kind === "offer") {
    await joinConnection();
    return;
  }

  throw new Error("Unexpected connection text.");
}

function receiveMessage(event) {
  let payload;

  try {
    payload = JSON.parse(event.data);
  } catch {
    return;
  }

  if (payload.type === "chat") {
    addMessage(payload);
  }

  if (payload.type === "history") {
    payload.items
      .sort((a, b) => (a.seq || 0) - (b.seq || 0))
      .forEach(addMessage);
  }

  if (payload.type === "notes") {
    $("notes").value = payload.text || "";
    $("note-state").textContent = "Received from peer";
    save();
  }

  if (payload.type === "file-start") {
    if (!payload.size || payload.size > MAX_FILE_SIZE) {
      alert("Received file is too large. Maximum allowed size is 10 MB.");
      state.file = null;
      return;
    }

    state.file = {
      name: payload.name || "shared-file",
      size: payload.size,
      type: payload.mime || "application/octet-stream",
      parts: [],
      received: 0,
    };

    $("progress").value = 0;
  }

  if (payload.type === "file-chunk" && state.file) {
    const bytes = new Uint8Array(payload.data);

    state.file.parts.push(bytes);
    state.file.received += bytes.byteLength;

    $("progress").value = Math.round(
      (state.file.received / state.file.size) * 100,
    );

    if (state.file.received >= state.file.size) {
      const file = state.file;
      const link = document.createElement("a");

      link.href = URL.createObjectURL(
        new Blob(file.parts, { type: file.type }),
      );

      link.download = file.name;
      link.textContent = `Download ${file.name}`;

      $("downloads").prepend(link);

      state.file = null;
    }
  }
}

async function sendFile(file) {
  if (!file || state.channel?.readyState !== "open") {
    alert("Connect to a peer first.");
    return;
  }

  if (file.size > MAX_FILE_SIZE) {
    alert("File is too large. Maximum allowed size is 10 MB.");
    return;
  }

  const safeFileName =
    file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100) ||
    "shared-file";

  const chunkSize = 12000;

  send({
    type: "file-start",
    name: safeFileName,
    size: file.size,
    mime: file.type || "application/octet-stream",
  });

  $("progress").value = 0;

  for (let index = 0; index < file.size; index += chunkSize) {
    const chunk = await file
      .slice(index, index + chunkSize)
      .arrayBuffer();

    send({
      type: "file-chunk",
      data: Array.from(new Uint8Array(chunk)),
    });

    $("progress").value = Math.round(
      (Math.min(file.size, index + chunkSize) / file.size) * 100,
    );

    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function loadSavedData() {
  try {
    const savedData = JSON.parse(
      localStorage.getItem(storageKey()) || "{}",
    );

    $("notes").value = savedData.notes || "";

    (savedData.messages || []).forEach(addMessage);
  } catch {
    // Ignore invalid local data.
  }
}

$("create").onclick = () => {
  createConnection().catch((error) => alert(error.message));
};

$("join").onclick = () => {
  joinConnection().catch((error) => alert(error.message));
};

$("apply").onclick = () => {
  applySignal().catch((error) => alert(error.message));
};

$("copy").onclick = () => {
  navigator.clipboard.writeText($("outgoing").value);
};

$("chat-form").onsubmit = (event) => {
  event.preventDefault();

  if ($("message").value.trim()) {
    sendChatMessage($("message").value);
    $("message").value = "";
  }
};

$("send-notes").onclick = () => {
  save();

  send({
    type: "notes",
    text: $("notes").value,
  });

  $("note-state").textContent = "Shared with peer";
};

$("notes").oninput = save;

$("file").onchange = (event) => {
  sendFile(event.target.files[0]);
};

$("clear").onclick = () => {
  state.seen.clear();
  state.seenMessages = [];

  $("messages").replaceChildren();

  save();
};

$("room").onchange = loadSavedData;

loadSavedData();