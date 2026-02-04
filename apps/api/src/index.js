require('dotenv').config();

const express = require('express');
const cors = require('cors');
const http = require('http');

const { Server } = require('socket.io');
const messagesRouter = require('./routes/messages');
const { registerSocketHandlers } = require('./realtime/socket');

const app = express();

app.use(cors({
  origin: process.env.CORS_ORIGIN || '*'
}));
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({ ok: true });
});

app.use('/api', messagesRouter);

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: process.env.CORS_ORIGIN || '*',
    methods: ['GET', 'POST']
  }
});

registerSocketHandlers(io);

const PORT = process.env.PORT || 3003;
server.listen(PORT, () => {
  console.log(`API running on port ${PORT}`);
});
