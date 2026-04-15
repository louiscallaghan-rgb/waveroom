const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// Room state
let roomState = {
  queue: [],
  currentVideo: null,
  currentStartTime: null,
  currentVideoStart: 0,
  chat: [],
  users: {}
};

function getVideoPosition() {
  if (!roomState.currentVideo || !roomState.currentStartTime) return 0;
  return (Date.now() - roomState.currentStartTime) / 1000 + roomState.currentVideoStart;
}

function advanceQueue() {
  if (roomState.queue.length === 0) {
    roomState.currentVideo = null;
    roomState.currentStartTime = null;
    roomState.currentVideoStart = 0;
    io.emit('video_ended');
    return;
  }
  const next = roomState.queue.shift();
  roomState.currentVideo = next;
  roomState.currentStartTime = Date.now();
  roomState.currentVideoStart = 0;
  io.emit('play_video', {
    video: roomState.currentVideo,
    position: 0,
    queue: roomState.queue
  });
}

io.on('connection', (socket) => {
  // User joins
  socket.on('join', ({ username, avatar }) => {
    roomState.users[socket.id] = { id: socket.id, username, avatar, joined: Date.now() };
    socket.emit('room_state', {
      users: Object.values(roomState.users),
      queue: roomState.queue,
      currentVideo: roomState.currentVideo,
      position: getVideoPosition(),
      chat: roomState.chat.slice(-50)
    });
    io.emit('users_update', Object.values(roomState.users));
    io.emit('chat_message', {
      type: 'system',
      text: `${username} joined the room`,
      timestamp: Date.now()
    });
  });

  // Chat message
  socket.on('chat', ({ text }) => {
    const user = roomState.users[socket.id];
    if (!user || !text.trim()) return;
    const msg = {
      type: 'user',
      username: user.username,
      avatar: user.avatar,
      text: text.trim().slice(0, 300),
      timestamp: Date.now()
    };
    roomState.chat.push(msg);
    if (roomState.chat.length > 200) roomState.chat.shift();
    io.emit('chat_message', msg);
  });

  // Add to queue
  socket.on('add_to_queue', ({ videoId, title, thumbnail, duration }) => {
    const user = roomState.users[socket.id];
    if (!user) return;
    const item = { videoId, title, thumbnail, duration, addedBy: user.username, id: Date.now() };
    roomState.queue.push(item);
    io.emit('queue_update', roomState.queue);
    io.emit('chat_message', {
      type: 'system',
      text: `${user.username} added "${title}" to the queue`,
      timestamp: Date.now()
    });
    if (!roomState.currentVideo) {
      advanceQueue();
    }
  });

  // Video ended (host signals)
  socket.on('video_ended', () => {
    if (!roomState.currentVideo) return;
    advanceQueue();
  });

  // Skip (any user)
  socket.on('skip', () => {
    const user = roomState.users[socket.id];
    if (!user) return;
    io.emit('chat_message', {
      type: 'system',
      text: `${user.username} skipped the video`,
      timestamp: Date.now()
    });
    advanceQueue();
  });

  // Remove from queue
  socket.on('remove_from_queue', ({ id }) => {
    roomState.queue = roomState.queue.filter(v => v.id !== id);
    io.emit('queue_update', roomState.queue);
  });

  // Disconnect
  socket.on('disconnect', () => {
    const user = roomState.users[socket.id];
    if (user) {
      delete roomState.users[socket.id];
      io.emit('users_update', Object.values(roomState.users));
      io.emit('chat_message', {
        type: 'system',
        text: `${user.username} left the room`,
        timestamp: Date.now()
      });
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`PlugDJ server running on http://localhost:${PORT}`);
});
