const express = require('express');
const db = require('../db');
const router = express.Router();

// GET /tasks?status=pending
router.get('/', async (req, res) => {
  const { status } = req.query;
  const where = ['deleted_at IS NULL'];
  const params = [];
  if (status) {
    where.push('status = $' + (params.length + 1));
    params.push(status);
  }
  const query = `SELECT * FROM tasks WHERE ${where.join(' AND ')}`;
  try {
    const { rows } = await db.query(query, params);
    res.json(rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /tasks
router.post('/', async (req, res) => {
  const { title, user_id, status } = req.body;
  if (!title || !user_id) {
    return res.status(400).json({ error: 'title and user_id required' });
  }
  try {
    const query = `INSERT INTO tasks (title, user_id, status) VALUES ($1, $2, $3) RETURNING *`;
    const values = [title, user_id, status || 'pending'];
    const { rows } = await db.query(query, values);
    res.status(201).json(rows[0]);
  } catch (e) {
    if (e.code === '23505') {
      return res.status(409).json({ error: 'Task already exists' });
    }
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

// PATCH /tasks/:id
router.patch('/:id', async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  if (!status) return res.status(400).json({ error: 'status required' });
  const query = `UPDATE tasks SET status = $1 WHERE id = $2 AND deleted_at IS NULL RETURNING *`;
  try {
    const { rows } = await db.query(query, [status, id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Task not found' });
    res.json(rows[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

// DELETE /tasks/:id (soft delete)
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  const query = `UPDATE tasks SET deleted_at = CURRENT_TIMESTAMP WHERE id = $1 AND deleted_at IS NULL RETURNING *`;
  try {
    const { rows } = await db.query(query, [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Task not found or already deleted' });
    res.json({ message: 'Task soft-deleted' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

// BONUS: GET /tasks/:id/history (audit log placeholder)
router.get('/:id/history', async (req, res) => {
  // Placeholder implementation – returns empty array.
  res.json([]);
});

module.exports = router;
