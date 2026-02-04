const express = require('express');
const { pool } = require('../db/pool');

const router = express.Router();

// GET /api/rooms/:id/messages?limit=50
router.get('/rooms/:id/messages', async (req, res) => {
  const roomId = req.params.id;
  const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);

  try {
    const result = await pool.query(
      `
      SELECT id, room_id, username, content, created_at
      FROM messages
      WHERE room_id = $1
      ORDER BY created_at DESC
      LIMIT $2
      `,
      [roomId, limit]
    );

    // return oldest -> newest for UI
    res.json(result.rows.reverse());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch messages' });
  }
});

// POST /api/messages  { roomId, username, content }
router.post('/messages', async (req, res) => {
  const { roomId, username, content } = req.body;

  if (!roomId || !username || !content) {
    return res.status(400).json({ error: 'roomId, username, content are required' });
  }

  try {
    // ensure room exists
    await pool.query(
      `INSERT INTO rooms (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`,
      [roomId]
    );

    const inserted = await pool.query(
      `
      INSERT INTO messages (room_id, username, content)
      VALUES ($1, $2, $3)
      RETURNING id, room_id, username, content, created_at
      `,
      [roomId, username, content]
    );

    res.status(201).json(inserted.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to save message' });
  }
});

module.exports = router;
