# PeerStudy

PeerStudy is a small decentralised study room. Two browsers connect using WebRTC and exchange chat messages, shared notes, and files through an `RTCDataChannel`. No application server or database receives the user data.

## How to use

1. Open the GitHub Pages link on two different devices using HTTPS.
2. Enter the same room code and different names.
3. On Device A click **Create connection**, copy the generated text, and send it to Device B through any out-of-band method.
4. Device B pastes it, clicks **Join connection**, and sends the answer back.
5. Device A pastes the answer and clicks **Apply pasted text**. Chat, notes, and files are now exchanged directly.

## Problems solved

- **Late joiners/history:** the connected peer sends its recent message history after the data channel opens.
- **Data lost on refresh:** recent messages and notes are kept in `localStorage` for the selected room.
- **Wrong order:** messages contain a sequence number and history is sorted before display.
- **Duplicate messages:** every message has a UUID and received IDs are ignored if already seen.
- **Large files:** files are transferred in small chunks instead of one large data-channel payload.
- **Malicious input:** received text is rendered with `textContent`, never inserted as HTML; fields and message sizes are capped.
- **Strangers in a room:** the connection text includes a room code and a peer can only join after receiving the private offer.

## Technologies

- HTML, CSS, and JavaScript
- WebRTC `RTCPeerConnection` and `RTCDataChannel`
- Public Google STUN servers only for connection discovery
- `localStorage` for local recovery

## Limitations

The connection offer/answer is copied manually because GitHub Pages cannot safely act as a signalling server. The actual study data travels directly between the two browsers after connection.

## Contributions

Add the real members, SAP IDs, and the exact feature each member implemented before submission. Each member must make their own genuine commits from their own GitHub account.
